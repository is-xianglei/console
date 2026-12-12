<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { ApiError } from '@/http'
import * as instancesApi from '@/http/ontology/instances'
import * as governanceApi from '@/http/ontology/governance'
import type { ActionExecutionLog, InstanceFact } from '@/interfaces/ontology/model'
import { isWorkspaceManager } from '@/routes/settings/sections'
import { useAuthStore } from '@/stores/auth'
import type { OntologyTabProps } from '../../types'
import type { GovernanceChain } from './chain-model'
import { buildGovernanceChain } from './chain-model'
import {
  buildGovernanceKpis,
  decideFailureReason,
  formatClock,
  formatDecideFailureMessage,
  formatDecideSuccessMessage,
} from './format'
import { buildKpiSparkSeries } from './charts'
import {
  buildAutonomyTimeline,
  buildOperationsRows,
  releaseLogs,
  resolvePendingContext,
  type ActionDefLike,
  type TimelineDot,
} from './story-model'
import { blockState, isSettled, useAutoRefresh, type Query } from './query'
import { useGovernanceData } from './use-governance-data'
import ChainPanorama from './components/chain-panorama/index.vue'
import DecisionDialog from './components/decision-dialog/index.vue'
import FactStream from './components/fact-stream/index.vue'
import KpiOverview from './components/kpi-overview/index.vue'
import OperationsBoard from './components/operations-board/index.vue'
import PendingDialog from './components/pending-dialog/index.vue'

defineOptions({ name: 'OntologyGovernanceTab' })

const props = defineProps<OntologyTabProps>()
const emit = defineEmits<{ openVersions: []; refresh: []; pendingCount: [count: number] }>()

const toast = useToast()
const authStore = useAuthStore()
/** 只有工作区 owner / admin 能批准或拒绝；其他人仍可打开详情看前因后果（后端暂不校验角色）。 */
const canDecide = computed(() => isWorkspaceManager(authStore.currentWorkspace?.membership_role))
const ontologyId = computed(() => props.ontology.id)
const releaseId = computed(() => props.ontology.current_release_id)
const releaseVersion = computed(() => props.ontology.current_release_version ?? '—')

const data = useGovernanceData(props.ontology.id, () => releaseId.value)

// ===== 自动刷新：12 秒一轮、最多 10 轮，隐藏 / 加载中 / 有失败时暂停 =====
const active = ref(false)
const visible = ref(true)

const auto = useAutoRefresh({
  intervalMs: 12_000,
  maxCycles: 10,
  ready: () => active.value && visible.value && Boolean(releaseId.value) && !data.fetching.value && !data.failed.value,
  run: () => data.refreshPolled(),
})

function onVisibilityChange() {
  visible.value = document.visibilityState === 'visible'
}

/** 首次挂载与 KeepAlive 切回走同一段：恢复监听、重新计数、按需取数。 */
function activate() {
  active.value = true
  visible.value = document.visibilityState === 'visible'
  document.addEventListener('visibilitychange', onVisibilityChange)
  auto.restart()
  if (data.pending.fetching.value) return
  if (data.pending.data.value === null) void data.loadAll()
  else void data.refreshPolled()
}

onMounted(activate)
onActivated(activate)

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

/** KeepAlive 切走：停轮询与监听，避免后台标签一直打接口。 */
onDeactivated(() => {
  active.value = false
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

// ===== 派生数据 =====
const kpis = computed(() => (data.pending.data.value && data.autonomy.data.value && data.sentinels.data.value
  ? buildGovernanceKpis({
    pending: data.pending.data.value,
    autonomy: data.autonomy.data.value,
    sentinels: data.sentinels.data.value,
  })
  : null))

const trendDays = computed(() => data.overview.data.value?.runtime.daily_7d ?? null)

/** 执行日志接口不按发布过滤：只留当前发布的，KPI 迷你图和执行履历不混入旧发布的记录。 */
const currentLogs = computed(() => (data.logs.data.value ? releaseLogs(data.logs.data.value, releaseId.value) : null))

const sparks = computed(() => (trendDays.value && currentLogs.value
  ? buildKpiSparkSeries({ daily7d: trendDays.value, logs: currentLogs.value })
  : null))

const objectTypeName = computed(() => {
  const types = data.catalog.data.value?.object_types ?? []
  return (id: string) => types.find((item) => item.id === id)?.display_name || types.find((item) => item.id === id)?.name || id
})

const linkTypeName = computed(() => {
  const types = data.workspace.data.value?.link_types ?? []
  return (id: string) => types.find((item) => item.id === id)?.display_name || id
})

/** 事实里的内部键：decision:<动作> / link:<关系> 翻成「决策 · 动作名」，其余用属性的中文名。 */
const factPropertyName = computed(() => {
  const actions = data.workspace.data.value?.actions ?? []
  const linkTypes = data.workspace.data.value?.link_types ?? []
  const properties = (data.catalog.data.value?.object_types ?? []).flatMap((item) => item.properties.map((property) => ({
    name: property.name,
    label: property.display_name?.trim() || property.name,
  })))
  return (name: string) => {
    if (name === '__exists__') return '存在性'
    if (name === 'matches') return '匹配'
    const [prefix, ...rest] = name.split(':')
    const key = rest.join(':')
    if (key && prefix === 'decision') return `决策 · ${actions.find((item) => item.id === key)?.display_name ?? key}`
    if (key && prefix === 'link') return `关联 · ${linkTypes.find((item) => item.name === key)?.display_name ?? key}`
    return properties.find((property) => property.name === name && property.label !== name)?.label ?? name
  }
})

/** 属性名优先显示本体里的中文名，找不到时用原始字段名。 */
const propertyLabel = computed(() => {
  const properties = (data.catalog.data.value?.object_types ?? []).flatMap((item) => item.properties.map((property) => ({
    name: property.name,
    label: property.display_name?.trim() || property.name,
  })))
  return (name: string) => properties.find((property) => property.name === name && property.label !== name)?.label ?? name
})

/**
 * 链路的上游（发布快照、数据集、管道）和治理环路（待审批、自治、哨兵、触发）都有了结果就出图，
 * 不等实例目录和总览；其中失败的一项按空处理，不让整块报错（照参考 GovernanceTab 的 isChainLoading）。
 */
const chainQueries = [data.workspace, data.curated, data.datasetsOverview, data.pipelines, data.pending, data.autonomy, data.sentinels, data.firings]

const chain = computed<GovernanceChain | null>(() => {
  if (!chainQueries.every(isSettled)) return null
  const workspace = data.workspace.data.value
  const overview = data.overview.data.value

  const mappings = workspace?.mappings ?? []
  const linkMappings = workspace?.link_mappings ?? []
  const referenced = new Set<number>()
  for (const mapping of mappings) if (mapping.curated_dataset_id) referenced.add(mapping.curated_dataset_id)
  for (const linkMapping of linkMappings) {
    for (const id of [linkMapping.src_dataset_id, linkMapping.tgt_dataset_id, linkMapping.edge_dataset_id]) {
      if (id) referenced.add(id)
    }
  }

  const curated = (data.curated.data.value ?? [])
    .filter((item) => referenced.has(item.id))
    .map((item) => ({
      id: item.id,
      name: item.name,
      rowCount: item.row_count,
      qualityScore: item.quality_score,
      producerPipelineId: item.producer_pipeline_id,
      reviewStatus: item.status,
    }))
  const manual = (data.datasetsOverview.data.value?.items ?? [])
    .filter((item) => referenced.has(item.id))
    .map((item) => ({
      id: item.id,
      name: item.name,
      rowCount: item.rowcount,
      qualityScore: null,
      producerPipelineId: null,
      reviewStatus: null,
    }))
  const datasets = [...curated, ...manual]
  const datasetIds = new Set(curated.map((item) => item.producerPipelineId).filter((id): id is number => id !== null))
  const pipelines = (data.pipelines.data.value ?? []).filter((item) => datasetIds.has(item.id))

  return buildGovernanceChain({
    pending: data.pending.data.value ?? [],
    firings: data.firings.data.value ?? [],
    sentinels: data.sentinels.data.value ?? [],
    actions: workspace?.actions ?? [],
    autonomy: data.autonomy.data.value ?? [],
    mappings,
    linkMappings,
    datasets,
    pipelines,
    instanceTotal: overview ? overview.data.instances + overview.data.link_instances : null,
    targetLabel: (log) => {
      const label = log.object_instance_label?.trim()
      const type = log.object_type_name?.trim()
      if (label && type && !label.startsWith(`${type} · `)) return `${type} · ${label}`
      return label || type || log.action_id
    },
    objectTypeName: objectTypeName.value,
  })
})

const boardRows = computed(() => (data.autonomy.data.value && data.pending.data.value && data.firings.data.value
  ? buildOperationsRows({
    autonomy: data.autonomy.data.value,
    pending: data.pending.data.value,
    firings: data.firings.data.value,
  })
  : null))

const timelines = computed<Record<string, TimelineDot[]>>(() => {
  const statistics = data.autonomy.data.value ?? []
  const logs = currentLogs.value ?? []
  return Object.fromEntries(statistics.map((stat) => [stat.action_id, buildAutonomyTimeline(logs, stat.action_id)]))
})

const factSourceNames = computed(() => {
  const actions = data.workspace.data.value?.actions ?? []
  const functions = data.workspace.data.value?.functions ?? []
  const sentinels = data.sentinels.data.value ?? []
  return {
    action: (id: string) => actions.find((item) => item.id === id)?.display_name,
    fn: (id: string) => functions.find((item) => item.id === id)?.display_name,
    sentinel: (id: string) => sentinels.find((item) => item.id === id)?.display_name,
  }
})

// ===== 区块状态 =====
function block(queries: Array<Query<unknown>>) {
  const state = blockState(queries)
  return {
    state,
    error: queries.map((query) => query.error.value).find(Boolean) ?? null,
    retry: () => data.retry(queries),
  }
}

const kpiBlock = computed(() => block([data.pending, data.autonomy, data.sentinels]))
const trendBlock = computed(() => block([data.overview]))
const boardBlock = computed(() => block([data.autonomy, data.pending, data.firings, data.logs]))
const factBlock = computed(() => block([data.facts]))

// ===== 同步条（文案照参考 GovernanceTab）=====
const updatedText = computed(() => (data.lastUpdatedAt.value ? formatClock(data.lastUpdatedAt.value) : '尚未完成'))
/** 自动同步还有剩余轮次（参考的 backgroundRefreshActive）。 */
const autoSyncing = computed(() => active.value && auto.remaining.value > 0)
const syncState = computed(() => {
  if (autoSyncing.value) {
    if (!visible.value) return '自动同步已暂停 · 页面隐藏中'
    if (data.failed.value) return '自动同步已暂停 · 有查询失败'
    return '正在同步待审批与哨兵状态'
  }
  return data.fetching.value ? '正在刷新治理结果' : '同步完成 · 可手动刷新'
})
const syncCadence = computed(() => autoSyncing.value && visible.value && !data.failed.value)
/** 只在请求在途时转圈；两次轮询之间用静态图标，不做常驻动画。 */
const syncIcon = computed(() => {
  if (data.fetching.value) return 'i-lucide-loader-circle'
  return autoSyncing.value ? 'i-lucide-refresh-cw' : 'i-lucide-circle-check'
})

async function refreshNow() {
  auto.restart()
  await data.refreshPolled()
}

/**
 * 发布上下文失效（release_context_changed）后用户点「重新加载」：外壳重拉本体拿新的发布指针，
 * 自动同步重新计数，治理数据重取（照参考 reloadReleaseContext）。发布指针真的换了，由下面 watch(releaseId) 清空重取。
 */
async function reloadReleaseContext() {
  emit('refresh')
  auto.restart()
  await data.refreshPolled()
}

// ===== 待审批详情与裁决 =====
// 详情（三幕故事）和批准 / 拒绝确认是两个弹窗：点裁决按钮先关详情、再开确认，取消就全部关闭（照参考 GovernanceTab）。
const selectedLog = shallowRef<ActionExecutionLog | null>(null)
const selectedFacts = ref<InstanceFact[]>([])
const selectedValues = ref<Record<string, unknown> | null>(null)
const factsLoading = ref(false)
const decisionTarget = shallowRef<ActionExecutionLog | null>(null)
const decisionKind = ref<'approved' | 'rejected'>('approved')
const submitting = ref(false)
/** 确认弹窗里的失败原因（只放服务端原因，弹窗自己拼整句）。 */
const decideError = ref<string | null>(null)
/** 页头常驻的裁决失败提示；下一次裁决开始时清掉。 */
const decideFailure = ref<string | null>(null)
const alreadyDecided = ref(false)

const pendingById = computed(() => new Map((data.pending.data.value ?? []).map((log) => [log.id, log])))

const storyContext = computed(() => {
  const log = selectedLog.value
  if (!log) return { firing: null, sentinel: null, actionDef: null }
  return resolvePendingContext(
    log,
    data.firings.data.value ?? [],
    data.sentinels.data.value ?? [],
    (data.workspace.data.value?.actions ?? []) as ActionDefLike[],
  )
})

function openPending(log: ActionExecutionLog) {
  selectedLog.value = log
  alreadyDecided.value = false
  selectedFacts.value = []
  selectedValues.value = null
  void loadTargetDetails(log)
}

/** 目标实例的最近事实与当前属性值：事实用来说明「什么变了」，属性值用来填效果预览里的模板与旧值。 */
async function loadTargetDetails(log: ActionExecutionLog) {
  const instanceId = log.object_instance_id
  if (!instanceId) return
  factsLoading.value = true
  try {
    const [facts, page] = await Promise.all([
      instancesApi.getInstanceFacts(ontologyId.value, instanceId, { limit: 5 }),
      instancesApi.listObjects(ontologyId.value, { object_type_id: log.object_type_id, page_size: 200 }),
    ])
    const row = page.items.find((item) => item.id === instanceId)
    selectedFacts.value = facts
    selectedValues.value = row ? { ...row.properties, ...row.computed } : null
  } catch {
    // 佐证信息取不到不影响裁决
    selectedFacts.value = []
    selectedValues.value = null
  } finally {
    factsLoading.value = false
  }
}

function closePending() {
  selectedLog.value = null
  alreadyDecided.value = false
}

function openDecision(log: ActionExecutionLog, decision: 'approved' | 'rejected') {
  selectedLog.value = null
  decisionTarget.value = log
  decisionKind.value = decision
  decideError.value = null
  alreadyDecided.value = false
}

function closeDecision() {
  if (submitting.value) return
  decisionTarget.value = null
  decideError.value = null
  alreadyDecided.value = false
}

// 同参考：标签角标和治理页共用待审批查询，轮询到新列表就同步给外壳
watch(data.pending.data, (list) => {
  if (list) emit('pendingCount', list.length)
})

/** 刷新后若打开着的这条已不在待审批里（被别处处理了），弹窗转为「已被处理」。 */
watch(data.pending.data, (list) => {
  const log = decisionTarget.value ?? selectedLog.value
  if (!log || !list || alreadyDecided.value) return
  if (!list.some((item) => item.id === log.id)) alreadyDecided.value = true
})

async function decide(reason?: string) {
  const log = decisionTarget.value
  const decision = decisionKind.value
  if (!log || submitting.value || !canDecide.value) return
  submitting.value = true
  decideError.value = null
  decideFailure.value = null
  try {
    await governanceApi.decide(ontologyId.value, log.id, { decision, reason, release_id: releaseId.value })
    toast.add({ title: formatDecideSuccessMessage(decision), color: 'success', icon: 'i-lucide-check-circle' })
    decisionTarget.value = null
    auto.restart()
    emit('refresh')
    await data.refreshPolled()
  } catch (error) {
    if (error instanceof ApiError && error.code === 'decision_already_made') {
      alreadyDecided.value = true
      auto.restart()
      emit('refresh')
      await data.refreshPolled()
      return
    }
    // 照参考：toast 与页头用完整可行动句，确认弹窗只放服务端原因
    const message = formatDecideFailureMessage(error)
    toast.add({ title: message, color: 'error', icon: 'i-lucide-circle-alert' })
    decideFailure.value = message
    decideError.value = decideFailureReason(error)
    auto.restart()
    await data.refreshPolled()
  } finally {
    submitting.value = false
  }
}

// 发布指针换了（同事发布了新版本 / 外壳刷新拿到新发布）：清空旧发布的数据，按新发布重取。
// 等价于参考里查询 key 带 currentReleaseId、指针一变就按新 key 重新加载。
watch(releaseId, (next, previous) => {
  if (next === previous) return
  data.resetAll()
  selectedLog.value = null
  decisionTarget.value = null
  decideError.value = null
  alreadyDecided.value = false
  auto.restart()
  if (active.value) void data.loadAll()
})

// ===== 待审批 KPI 的直达路径 =====
const boardRef = ref<HTMLElement | null>(null)

function scrollToBoard() {
  boardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onPendingKpi() {
  const first = data.pending.data.value?.[0]
  if (first) {
    openPending(first)
    return
  }
  scrollToBoard()
}
</script>

<template>
  <div :class="$style.page">
    <div v-if="!releaseId" :class="$style.sync">
      <span :class="$style.syncText">还没有发布版本</span>
    </div>
    <div v-else :class="$style.sync">
      <span :class="$style.syncText">
        正在查看发布版 <b>{{ releaseVersion }}</b>
      </span>
      <span :class="$style.syncDivider" aria-hidden="true"></span>
      <span :class="$style.syncState" role="status" aria-live="polite" :aria-busy="data.fetching.value">
        <UIcon :name="syncIcon" :class="[$style.syncIcon, { 'animate-spin': data.fetching.value }]" aria-hidden="true" />
        {{ syncState }}
      </span>
      <span v-if="syncCadence" :class="$style.syncText">每 12 秒刷新，最多 2 分钟</span>
      <span :class="$style.syncText">最近刷新：{{ updatedText }}</span>
      <UButton
        label="立即刷新"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="ghost"
        size="sm"
        :loading="data.fetching.value"
        :class="$style.syncButton"
        @click="refreshNow"
      />
    </div>

    <UAlert
      v-if="data.releaseContextError.value"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="当前发布版治理数据加载失败"
      :description="data.releaseContextError.value"
      :actions="[{ label: '重新加载', icon: 'i-lucide-refresh-cw', color: 'error', variant: 'outline', size: 'sm', onClick: reloadReleaseContext }]"
    />

    <UAlert
      v-if="decideFailure"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      role="alert"
      :title="decideFailure"
    />

    <KpiOverview
      :kpis="kpis"
      :refreshing="data.fetching.value"
      :kpi-error="kpiBlock.state === 'error' ? kpiBlock.error : null"
      :sparks="sparks"
      :days="trendDays"
      :trend-error="trendBlock.state === 'error' ? trendBlock.error : null"
      @pending-click="onPendingKpi"
      @card-click="scrollToBoard"
      @retry-kpi="kpiBlock.retry"
      @retry-trend="trendBlock.retry"
    />

    <ChainPanorama
      :chain="chain"
      :refreshing="data.fetching.value"
      @open-pending="(logId: number) => { const log = pendingById.get(logId); if (log) openPending(log) }"
    />

    <div ref="boardRef">
      <OperationsBoard
        :rows="boardRows ?? []"
        :timelines="timelines"
        :pending-count="data.pending.data.value?.length ?? 0"
        :loading="boardBlock.state === 'loading'"
        :error="boardBlock.state === 'error' ? boardBlock.error : null"
        @open-pending="openPending"
        @open-versions="emit('openVersions')"
        @retry="boardBlock.retry"
      />
    </div>

    <FactStream
      :facts="data.facts.data.value ?? []"
      :kind="data.factKind.value"
      :loading="factBlock.state === 'loading'"
      :error="factBlock.state === 'error' ? factBlock.error : null"
      :source-names="factSourceNames"
      :property-label="factPropertyName"
      @change-kind="data.setFactKind"
      @retry="factBlock.retry"
    />

    <PendingDialog
      :log="selectedLog"
      :firing="storyContext.firing"
      :sentinel="storyContext.sentinel"
      :action-def="storyContext.actionDef"
      :facts="selectedFacts"
      :object-values="selectedValues"
      :facts-loading="factsLoading"
      :already-decided="alreadyDecided"
      :can-decide="canDecide"
      :object-type-name="objectTypeName"
      :link-type-name="linkTypeName"
      :property-label="propertyLabel"
      :fact-property-label="factPropertyName"
      @close="closePending"
      @approve="(log: ActionExecutionLog) => openDecision(log, 'approved')"
      @reject="(log: ActionExecutionLog) => openDecision(log, 'rejected')"
    />

    <DecisionDialog
      :log="decisionTarget"
      :decision="decisionKind"
      :submitting="submitting"
      :error="decideError"
      :already-decided="alreadyDecided"
      @close="closeDecision"
      @confirm="decide"
    />
  </div>
</template>

<style module src="./index.module.css"></style>
