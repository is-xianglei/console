<script setup lang="ts">
import { computed, onMounted, ref, useCssModule } from 'vue'
import * as editorApi from '@/http/ontology/editor'
import * as governanceApi from '@/http/ontology/governance'
import type { SettableAutonomyLevel } from '@/interfaces/ontology/api'
import type { AutonomyActionStat } from '@/interfaces/ontology/model'
import { useToast } from '@nuxt/ui/composables'
import type { GraphWorkspaceStore } from '../../store'
import {
  approvalRateTone,
  autonomyChangeTitle,
  autoRunsText,
  canPromote,
  closeButton,
  definitionLevel,
  formatPercent,
  LEVEL_META,
  promoteConditionText,
  recommendationTone,
  runtimeCapabilities,
  runtimeStage,
} from './runtime-model'

defineOptions({ name: 'OntologyAutonomyPanel' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const toast = useToast()
const open = ref(true)
const stats = ref<AutonomyActionStat[]>([])
const loading = ref(false)
const loadError = ref('')
const changing = ref<string | null>(null)
/** 等待确认的切换（参考 AutonomyPanel.tsx:61-64 先确认再切）。 */
const pendingChange = ref<{ stat: AutonomyActionStat; level: SettableAutonomyLevel } | null>(null)

/** 运行统计与晋升、降级只对当前发布开放；其余阶段只读看动作的审批配置（参考 AutonomyPanel.tsx:114-130）。 */
const runtimeAccessible = computed(() => runtimeCapabilities(runtimeStage(props.store.mode.value, props.store.isRuntime.value)).canManageAutonomy)
const definitionActions = computed(() => props.store.structure.value.actions)

async function load() {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId || !runtimeAccessible.value) {
    stats.value = []
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    stats.value = await governanceApi.getAutonomy(ontologyId)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())

async function setLevel(stat: AutonomyActionStat, level: SettableAutonomyLevel) {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId || !runtimeAccessible.value) return
  changing.value = stat.action_id
  try {
    await editorApi.setAutonomyLevel(ontologyId, stat.action_id, { level })
    props.store.syncActionApproval(stat.action_id, level === 'L1')
    toast.add({ title: `已切换为 ${LEVEL_META[level].label}`, color: 'success' })
    await load()
  } catch (error) {
    toast.add({ title: error instanceof Error ? error.message : '切换失败', color: 'error' })
  } finally {
    changing.value = null
  }
}

function confirmChange() {
  const target = pendingChange.value
  pendingChange.value = null
  if (target) void setLevel(target.stat, target.level)
}

const ratePercent = (rate: number | null) => Math.round((rate ?? 0) * 100)
</script>

<template>
  <USlideover
    v-model:open="open"
    title="自治等级"
    side="right"
    :close="closeButton('关闭自治等级')"
    :ui="{ content: 'sm:max-w-2xl' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #actions>
      <UTooltip text="刷新">
        <UButton icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" aria-label="刷新" :loading="loading" :disabled="!runtimeAccessible" @click="load" />
      </UTooltip>
    </template>
    <template #body>
      <template v-if="!runtimeAccessible">
        <p v-if="definitionActions.length === 0" :class="styles.empty">还没有动作</p>
        <div v-else :class="styles.form">
          <div v-for="action in definitionActions" :key="action.id" :class="styles.card">
            <div :class="styles.cardHead">
              <UBadge
                :label="LEVEL_META[definitionLevel(action.requires_approval)].label"
                :icon="LEVEL_META[definitionLevel(action.requires_approval)].icon"
                :color="LEVEL_META[definitionLevel(action.requires_approval)].tone"
                variant="subtle"
                size="xs"
              />
              <span :class="styles.cardTitle">{{ action.display_name || action.name }}</span>
              <span :class="styles.cardAside">只读定义</span>
            </div>
            <p v-if="action.description" :class="styles.hint">{{ action.description }}</p>
          </div>
        </div>
      </template>

      <template v-else>
        <p v-if="loadError" :class="styles.error">{{ loadError }}</p>
        <p v-else-if="!loading && stats.length === 0" :class="styles.empty">还没有动作</p>
        <div v-else :class="styles.form">
          <div v-for="stat in stats" :key="stat.action_id" :class="styles.card" :data-tone="recommendationTone(stat.recommendation) === 'neutral' ? undefined : recommendationTone(stat.recommendation)">
            <div :class="styles.cardHead">
              <UTooltip :text="LEVEL_META[stat.level].desc">
                <UBadge :label="LEVEL_META[stat.level].label" :icon="LEVEL_META[stat.level].icon" :color="LEVEL_META[stat.level].tone" variant="subtle" size="xs" />
              </UTooltip>
              <span :class="styles.cardTitle">{{ stat.action_name }}</span>
              <UBadge v-if="stat.pending > 0" :label="`${stat.pending} 待审批`" color="info" variant="subtle" size="xs" />
              <span :class="styles.cardAside">
                <UTooltip v-if="stat.level === 'L1'" :text="canPromote(stat) ? '批准率达标，晋升为自动执行' : promoteConditionText(stat)">
                  <span>
                    <UButton
                      label="晋升 L2"
                      icon="i-lucide-circle-arrow-up"
                      size="xs"
                      :color="canPromote(stat) ? 'success' : 'neutral'"
                      variant="outline"
                      :loading="changing === stat.action_id"
                      :disabled="!canPromote(stat) || changing === stat.action_id"
                      @click="pendingChange = { stat, level: 'L2' }"
                    />
                  </span>
                </UTooltip>
                <UTooltip v-else-if="stat.level === 'L2'" text="加回人工审批闸门（每次真实执行等人拍板）">
                  <UButton
                    label="降级 L1"
                    icon="i-lucide-circle-arrow-down"
                    size="xs"
                    color="info"
                    variant="outline"
                    :loading="changing === stat.action_id"
                    :disabled="changing === stat.action_id"
                    @click="pendingChange = { stat, level: 'L1' }"
                  />
                </UTooltip>
                <span v-else>由哨兵静默决定</span>
              </span>
            </div>

            <div :class="styles.rateRow">
              <span :class="styles.rateLabel">近期批准率</span>
              <UProgress
                :model-value="ratePercent(stat.decisions.recent_approval_rate)"
                :color="approvalRateTone(stat.decisions.recent_approval_rate, stat.thresholds.promote_rate)"
                size="xs"
                :class="styles.grow"
              />
              <span :class="styles.code">{{ formatPercent(stat.decisions.recent_approval_rate) }}</span>
              <span :class="styles.rateCount">({{ stat.decisions.recent_count }}/{{ stat.thresholds.promote_min_decisions }} 次)</span>
            </div>

            <div :class="styles.statLine">
              <span :class="styles.inline">
                累计决策 {{ stat.decisions.total }}（<UIcon name="i-lucide-thumbs-up" :class="styles.icon" /><span class="sr-only">赞成</span>{{ stat.decisions.approved }} /
                <UIcon name="i-lucide-thumbs-down" :class="styles.icon" /><span class="sr-only">反对</span>{{ stat.decisions.rejected }}）
              </span>
              <span>{{ autoRunsText(stat.auto_runs) }}</span>
              <span v-if="stat.sentinels.length" :class="styles.inline">
                哨兵：
                <UBadge
                  v-for="sentinel in stat.sentinels"
                  :key="sentinel.id"
                  :label="`${sentinel.name}${sentinel.muted ? ' ·影子' : ''}`"
                  :color="sentinel.muted ? 'neutral' : 'error'"
                  :title="sentinel.muted ? '静默（影子观察）' : '在线'"
                  variant="subtle"
                  size="xs"
                />
              </span>
            </div>

            <p v-if="stat.recommendation_reason" :class="styles.reason" :data-tone="recommendationTone(stat.recommendation)">
              <UIcon name="i-lucide-shield-check" :class="styles.icon" />
              <span>{{ stat.recommendation_reason }}</span>
            </p>
          </div>
        </div>
      </template>

      <UModal
        :open="pendingChange !== null"
        :title="pendingChange ? autonomyChangeTitle(pendingChange.stat.action_name, pendingChange.level) : ''"
        description="变更立即生效于后端权威配置。"
        @update:open="(value: boolean) => { if (!value) pendingChange = null }"
      >
        <template #footer>
          <UButton label="取消" color="neutral" variant="outline" @click="pendingChange = null" />
          <UButton label="确定" @click="confirmChange" />
        </template>
      </UModal>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
