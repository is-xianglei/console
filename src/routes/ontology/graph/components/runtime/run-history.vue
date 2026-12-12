<script setup lang="ts">
import { computed, onMounted, ref, useCssModule, watch } from 'vue'
import * as governanceApi from '@/http/ontology/governance'
import type { ActionExecutionLog, SentinelNotification } from '@/interfaces/ontology/model'
import { RelativeTime } from '@/components'
import { isWorkspaceManager } from '@/routes/settings/sections'
import { useAuthStore } from '@/stores/auth'
import { firingFromApi, firingKeyPreview, firingNoChangeExplanation, sentinelFiringStatusLabel, type SentinelFiringView } from '../../sentinel-firings'
import type { GraphWorkspaceStore } from '../../store'
import {
  actionLogErrors,
  approvedExecutionError,
  closeButton,
  decidedMessage,
  decidingMessage,
  decisionText,
  effectPreview,
  firingCountText,
  firingTone,
  logStatusIcon,
  notificationMeta,
  MISSING_RELEASE_MESSAGE,
  NO_DECIDE_PERMISSION,
  parametersText,
  pendingInitiator,
  trialCounters,
  type Decision,
  type Tone,
} from './runtime-model'

defineOptions({ name: 'OntologyRunHistory' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: [] }>()

type Tab = 'approvals' | 'actions' | 'firings' | 'notifications'

const styles = useCssModule()
const authStore = useAuthStore()
const open = ref(true)
const tab = ref<Tab>('actions')
const logs = ref<ActionExecutionLog[]>([])
const pending = ref<ActionExecutionLog[]>([])
const firings = ref<SentinelFiringView[]>([])
const notifications = ref<SentinelNotification[]>([])
const loading = ref(false)
const loadError = ref('')
const statusFilter = ref('all')
const deciding = ref<number | null>(null)
const feedback = ref<{ type: 'success' | 'info' | 'error'; message: string } | null>(null)
const rejectTarget = ref<ActionExecutionLog | null>(null)
const rejectReason = ref('')

/** 正式运行记录只在当前发布读取；试跑态只展示隔离试跑摘要。 */
const runtimeAccessible = computed(() => props.store.isRuntime.value)
const trialRun = computed(() => (!runtimeAccessible.value && props.store.mode.value === 'trial' ? props.store.workspace.value?.trial_run ?? null : null))
const counters = computed(() => trialCounters(trialRun.value))
/** 只有工作区 owner / admin 能批准和拒绝。 */
const canDecide = computed(() => isWorkspaceManager(authStore.currentWorkspace?.membership_role))

const FILTERS = [
  { label: '全部', value: 'all' },
  { label: '待审批', value: 'pending' },
  { label: '成功', value: 'success' },
  { label: '失败', value: 'failed' },
  { label: '已校验', value: 'validated' },
]

const STATUS_LABEL: Record<string, string> = {
  pending: '待审批',
  success: '成功',
  failed: '失败',
  validated: '已校验',
  approved: '已批准',
  rejected: '已拒绝',
  executing: '执行中',
  validating: '校验中',
  rolled_back: '已回滚',
}

const DOT_BY_TONE: Partial<Record<Tone, string>> = { success: 'dotSuccess', warning: 'dotWarning', error: 'dotError', neutral: 'dotIdle' }

const tabItems = computed(() => [
  { label: '待审批', value: 'approvals', icon: 'i-lucide-hand', badge: { label: String(pending.value.length), color: pending.value.length > 0 ? ('info' as const) : ('neutral' as const), variant: 'subtle' as const } },
  { label: 'Action 日志', value: 'actions', icon: 'i-lucide-zap', badge: { label: String(logs.value.length), color: 'neutral' as const, variant: 'subtle' as const } },
  { label: '哨兵触发', value: 'firings', icon: 'i-lucide-shield-alert', badge: { label: String(firings.value.length), color: 'neutral' as const, variant: 'subtle' as const } },
  { label: '通知', value: 'notifications', icon: 'i-lucide-bell', badge: { label: String(notifications.value.length), color: 'neutral' as const, variant: 'subtle' as const } },
])

const filteredLogs = computed(() => (statusFilter.value === 'all' ? logs.value : logs.value.filter((item) => item.status === statusFilter.value)))

async function refresh() {
  if (!runtimeAccessible.value) {
    logs.value = []
    pending.value = []
    firings.value = []
    notifications.value = []
    return
  }
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId) return
  const releaseId = props.store.workspace.value?.version_id
  loading.value = true
  loadError.value = ''
  try {
    const [nextLogs, nextPending, nextFirings, nextNotifications] = await Promise.all([
      governanceApi.listExecutionLogs(ontologyId),
      governanceApi.listPendingActions(ontologyId, releaseId),
      governanceApi.listSentinelFirings(ontologyId, releaseId),
      governanceApi.listNotifications(ontologyId, releaseId),
    ])
    logs.value = nextLogs
    pending.value = nextPending ?? []
    firings.value = (nextFirings ?? []).map(firingFromApi)
    notifications.value = nextNotifications ?? []
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => void refresh())

// 有待审批时默认落到审批页：决策等着人做，不藏在第二个 Tab 后面
watch(
  () => pending.value.length > 0,
  (hasPending) => {
    if (hasPending) tab.value = 'approvals'
  },
)

async function decide(log: ActionExecutionLog, decision: Decision, reason?: string) {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId || !runtimeAccessible.value || !canDecide.value) return
  deciding.value = log.id
  feedback.value = { type: 'info', message: decidingMessage(decision) }
  try {
    if (!log.ontology_release_id) throw new Error(MISSING_RELEASE_MESSAGE)
    const result = await governanceApi.decide(ontologyId, log.id, { decision, reason, release_id: log.ontology_release_id })
    // 批准可能已记下人工决策但技术执行失败：先刷新，把过期的待审批卡片拿掉，再报错
    await refresh()
    if (decision === 'approved') {
      const failure = approvedExecutionError(result)
      if (failure) throw new Error(failure)
    }
    feedback.value = { type: 'success', message: decidedMessage(decision) }
  } catch (error) {
    feedback.value = { type: 'error', message: error instanceof Error ? error.message : '决策失败' }
  } finally {
    deciding.value = null
  }
}

function openReject(log: ActionExecutionLog) {
  rejectTarget.value = log
  rejectReason.value = ''
}

function confirmReject() {
  const log = rejectTarget.value
  if (!log) return
  rejectTarget.value = null
  void decide(log, 'rejected', rejectReason.value.trim() || undefined)
}

function targetOf(log: ActionExecutionLog): string {
  return log.object_instance_label || log.object_instance_id || log.object_type_name || ''
}

function triggerOf(log: ActionExecutionLog): string {
  if (log.trigger_source === 'manual') return '手动'
  if (log.trigger_source?.startsWith('sentinel')) return '哨兵'
  return log.trigger_source || ''
}
</script>

<template>
  <USlideover
    v-model:open="open"
    title="运行历史"
    side="right"
    :close="closeButton('关闭运行历史')"
    :ui="{ content: 'sm:max-w-2xl', body: 'p-0 sm:p-0 overflow-hidden flex flex-col' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #actions>
      <UTooltip text="刷新">
        <UButton
          icon="i-lucide-refresh-cw"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="刷新"
          :loading="loading"
          :disabled="!runtimeAccessible"
          @click="refresh"
        />
      </UTooltip>
    </template>
    <template #body>
      <div :class="styles.tabBar">
        <UTabs
          :model-value="tab"
          :items="tabItems"
          :content="false"
          size="sm"
          variant="link"
          :class="styles.grow"
          @update:model-value="(value) => (tab = value as Tab)"
        />
      </div>

      <div :class="styles.scroll">
        <UAlert
          v-if="feedback"
          :color="feedback.type"
          variant="subtle"
          :description="feedback.message"
          role="status"
        />
        <p v-if="loadError" :class="styles.error">{{ loadError }}</p>

        <div v-if="trialRun" :class="styles.card" data-tone="warning">
          <div :class="styles.cardHead">
            <span :class="[styles.cardTitle, styles.tone]" data-tone="warning">隔离试跑 · {{ trialRun.status }}</span>
            <span :class="[styles.cardAside, styles.code]">#{{ trialRun.id }}</span>
          </div>
          <div :class="styles.counters">
            <div v-for="item in counters" :key="item.key" :class="styles.counter">
              <b>{{ item.value }}</b>
              <span>{{ item.label }}</span>
            </div>
          </div>
          <p :class="[styles.hint, styles.tone]" data-tone="success">外部动作执行数：{{ trialRun.result?.actions_executed ?? 0 }} · 副作用已阻断</p>
        </div>

        <!-- 待审批 -->
        <template v-if="tab === 'approvals'">
          <p v-if="!canDecide && pending.length > 0" :class="styles.muted">{{ NO_DECIDE_PERMISSION }}</p>
          <div v-for="log in pending" :key="log.id" :class="styles.card" data-tone="info">
            <div :class="styles.cardHead">
              <UIcon name="i-lucide-hand" :class="[styles.icon, styles.tone]" data-tone="info" />
              <span :class="styles.cardTitle">{{ log.action_name || log.action_id }}</span>
              <span :class="styles.cardAside"><RelativeTime :value="log.executed_at" /></span>
            </div>
            <div :class="styles.cardBody">
              <span v-if="log.object_instance_id">目标实例：<code>{{ log.object_instance_label || log.object_instance_id }}</code></span>
              <span v-if="parametersText(log.parameters)">参数：{{ parametersText(log.parameters) }}</span>
              <span>发起：{{ pendingInitiator(log) }}</span>
            </div>
            <div :class="styles.cardFoot">
              <UTooltip :text="NO_DECIDE_PERMISSION" :disabled="canDecide">
                <span>
                  <UButton
                    :label="deciding === log.id ? '处理中…' : '批准并执行'"
                    icon="i-lucide-thumbs-up"
                    size="xs"
                    color="success"
                    variant="soft"
                    :disabled="!canDecide || deciding === log.id"
                    @click="decide(log, 'approved')"
                  />
                </span>
              </UTooltip>
              <UTooltip v-if="log.status === 'pending'" :text="NO_DECIDE_PERMISSION" :disabled="canDecide">
                <span>
                  <UButton
                    label="拒绝"
                    icon="i-lucide-thumbs-down"
                    size="xs"
                    color="error"
                    variant="soft"
                    :disabled="!canDecide || deciding === log.id"
                    @click="openReject(log)"
                  />
                </span>
              </UTooltip>
            </div>
          </div>
          <p v-if="runtimeAccessible && !loading && !loadError && pending.length === 0" :class="styles.empty">没有等待审批的动作</p>
        </template>

        <!-- Action 日志 -->
        <template v-if="tab === 'actions'">
          <div v-if="runtimeAccessible" :class="styles.toolbar">
            <USelect v-model="statusFilter" :items="FILTERS" size="sm" />
          </div>
          <div v-for="log in filteredLogs" :key="log.id" :class="styles.card">
            <div :class="styles.cardHead">
              <UIcon :name="logStatusIcon(log.status).icon" :class="[styles.icon, styles.tone]" :data-tone="logStatusIcon(log.status).tone" />
              <span :class="styles.cardTitle">{{ log.action_name || log.action_id }}</span>
              <UBadge :label="STATUS_LABEL[log.status] ?? log.status" color="neutral" variant="subtle" size="xs" />
              <UBadge v-if="log.dry_run" label="dry-run" color="neutral" variant="subtle" size="xs" />
              <span :class="styles.cardAside"><RelativeTime :value="log.executed_at" /></span>
            </div>
            <div :class="styles.cardBody">
              <span v-if="targetOf(log) || triggerOf(log)" :class="styles.truncate">{{ [targetOf(log), triggerOf(log)].filter(Boolean).join(' · ') }}</span>
              <span v-for="(effect, index) in effectPreview(log.effects).items" :key="index" :class="styles.truncate" :title="effect.description">· {{ effect.description }}</span>
              <span v-if="effectPreview(log.effects).more">… 共 {{ effectPreview(log.effects).total }} 项效果</span>
              <span v-if="decisionText(log)">{{ decisionText(log) }}</span>
              <span v-if="actionLogErrors(log).length" :class="[styles.truncate, styles.tone]" data-tone="error" :title="actionLogErrors(log)[0]">{{ actionLogErrors(log)[0] }}</span>
            </div>
          </div>
          <p v-if="runtimeAccessible && !loading && !loadError && filteredLogs.length === 0" :class="styles.empty">还没有 Action 执行记录</p>
        </template>

        <!-- 哨兵触发 -->
        <template v-if="tab === 'firings'">
          <div v-for="firing in firings" :key="firing.id" :class="styles.card">
            <div :class="styles.cardHead">
              <UIcon v-if="firing.status === 'error'" name="i-lucide-triangle-alert" :class="[styles.icon, styles.tone]" data-tone="error" />
              <span v-else :class="[styles.dot, styles[DOT_BY_TONE[firingTone(firing.status)] ?? 'dotIdle']]" />
              <span :class="styles.cardTitle">{{ firing.sentinelName }}</span>
              <UBadge :label="sentinelFiringStatusLabel(firing.status)" :color="firing.status === 'error' ? 'error' : 'neutral'" variant="subtle" size="xs" />
              <UBadge :label="firing.triggerSource" color="neutral" variant="subtle" size="xs" />
              <span :class="styles.cardAside"><RelativeTime :value="firing.createdAt" /></span>
            </div>
            <div :class="styles.cardBody">
              <span>
                {{ firingCountText(firing.matchCount, firing.actionResults.length) }}<span v-if="firing.error" :class="styles.tone" data-tone="error"> · {{ firing.error }}</span>
              </span>
              <div :class="styles.badges">
                <UBadge :label="`新进入 ${firing.entered.length}`" color="success" variant="outline" size="xs" />
                <UBadge :label="`已离开 ${firing.left.length}`" color="warning" variant="outline" size="xs" />
                <UBadge v-if="firing.entered.length === 0 && firing.left.length === 0" label="边沿无变化" color="neutral" variant="outline" size="xs" />
              </div>
              <span v-if="firing.entered.length > 0" :class="[styles.truncate, styles.tone]" data-tone="success" :title="firing.entered.join('、')">进入：{{ firingKeyPreview(firing.entered) }}</span>
              <span v-if="firing.left.length > 0" :class="[styles.truncate, styles.tone]" data-tone="warning" :title="firing.left.join('、')">离开：{{ firingKeyPreview(firing.left) }}</span>
              <span v-if="firingNoChangeExplanation(firing)">{{ firingNoChangeExplanation(firing) }}</span>
            </div>
          </div>
          <p v-if="runtimeAccessible && !loading && !loadError && firings.length === 0" :class="styles.empty">还没有哨兵触发记录</p>
        </template>

        <!-- 通知（照参考 RunHistoryPanel.tsx:400-423） -->
        <template v-if="tab === 'notifications'">
          <div v-for="notice in notifications" :key="notice.id" :class="styles.card">
            <div :class="styles.cardHead">
              <UIcon name="i-lucide-bell" :class="[styles.icon, styles.tone]" data-tone="warning" />
              <span :class="styles.cardTitle">{{ notice.subject || '(无主题)' }}</span>
              <UBadge :label="notice.channel" color="neutral" variant="subtle" size="xs" />
              <span :class="styles.cardAside"><RelativeTime :value="notice.created_at" /></span>
            </div>
            <div :class="styles.cardBody">
              <span v-if="notice.body" :class="styles.clamp2" :title="notice.body">{{ notice.body }}</span>
              <span :class="styles.truncate">{{ notificationMeta(notice) }}</span>
            </div>
          </div>
          <p v-if="runtimeAccessible && !loading && !loadError && notifications.length === 0" :class="styles.empty">还没有通知</p>
        </template>
      </div>

      <UModal
        :open="rejectTarget !== null"
        title="拒绝原因"
        @update:open="(value: boolean) => { if (!value) rejectTarget = null }"
      >
        <template #body>
          <UTextarea v-model="rejectReason" :rows="3" placeholder="会记录进决策事实，可留空" autofocus :class="styles.fullWidth" />
        </template>
        <template #footer>
          <UButton label="取消" color="neutral" variant="outline" @click="rejectTarget = null" />
          <UButton label="拒绝" color="error" @click="confirmReject" />
        </template>
      </UModal>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
