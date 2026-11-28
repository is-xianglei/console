<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { ApiError } from '@/http'
import * as instancesApi from '@/http/ontology/instances'
import * as governanceApi from '@/http/ontology/governance'
import type { ActionExecutionLog, InstanceFact } from '@/interfaces/ontology/model'
import type { OntologyTabProps } from '../../types'
import type { GovernanceChain } from './chain-model'
import { buildGovernanceChain } from './chain-model'
import { buildGovernanceKpis, errorText, formatClock } from './format'
import { buildKpiSparkSeries } from './charts'
import {
  buildAutonomyTimeline,
  buildOperationsRows,
  resolvePendingContext,
  type ActionDefLike,
  type TimelineDot,
} from './story-model'
import { blockState, useAutoRefresh, type Query } from './query'
import { useGovernanceData } from './use-governance-data'
import ChainPanorama from './components/chain-panorama/index.vue'
import FactStream from './components/fact-stream/index.vue'
import KpiOverview from './components/kpi-overview/index.vue'
import OperationsBoard from './components/operations-board/index.vue'
import PendingDialog from './components/pending-dialog/index.vue'

defineOptions({ name: 'OntologyGovernanceTab' })

const props = defineProps<OntologyTabProps>()
const emit = defineEmits<{ openVersions: []; refresh: [] }>()

const toast = useToast()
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
  if (!releaseId.value || data.pending.fetching.value) return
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

// 任一查询报「发布版已变化」：通知外壳重新拉本体，拿到新发布后由下面的 watch 重取
watch(data.releaseChanged, (changed) => {
  if (changed) emit('refresh')
})

// ===== 派生数据 =====
const kpis = computed(() => (data.pending.data.value && data.autonomy.data.value && data.sentinels.data.value
  ? buildGovernanceKpis({
    pending: data.pending.data.value,
    autonomy: data.autonomy.data.value,
    sentinels: data.sentinels.data.value,
  })
  : null))

const trendDays = computed(() => data.overview.data.value?.runtime.daily7d ?? null)

const sparks = computed(() => (trendDays.value && data.logs.data.value
  ? buildKpiSparkSeries({ daily7d: trendDays.value, logs: data.logs.data.value })
  : null))

const objectTypeName = computed(() => {
  const types = data.catalog.data.value?.objectTypes ?? []
  return (id: string) => types.find((item) => item.id === id)?.displayName || types.find((item) => item.id === id)?.name || id
})

const linkTypeName = computed(() => {
  const types = data.workspace.data.value?.linkTypes ?? []
  return (id: string) => types.find((item) => item.id === id)?.displayName || id
})

/** 事实里的内部键：decision:<动作> / link:<关系> 翻成「决策 · 动作名」，其余用属性的中文名。 */
const factPropertyName = computed(() => {
  const actions = data.workspace.data.value?.actions ?? []
  const linkTypes = data.workspace.data.value?.linkTypes ?? []
  const properties = (data.catalog.data.value?.objectTypes ?? []).flatMap((item) => item.properties.map((property) => ({
    name: property.name,
    label: property.displayName?.trim() || property.name,
  })))
  return (name: string) => {
    if (name === '__exists__') return '存在性'
    if (name === 'matches') return '匹配'
    const [prefix, ...rest] = name.split(':')
    const key = rest.join(':')
    if (key && prefix === 'decision') return `决策 · ${actions.find((item) => item.id === key)?.displayName ?? key}`
    if (key && prefix === 'link') return `关联 · ${linkTypes.find((item) => item.name === key)?.displayName ?? key}`
    return properties.find((property) => property.name === name && property.label !== name)?.label ?? name
  }
})

/** 属性名优先显示本体里的中文名，找不到时用原始字段名。 */
const propertyLabel = computed(() => {
  const properties = (data.catalog.data.value?.objectTypes ?? []).flatMap((item) => item.properties.map((property) => ({
    name: property.name,
    label: property.displayName?.trim() || property.name,
  })))
  return (name: string) => properties.find((property) => property.name === name && property.label !== name)?.label ?? name
})

const chain = computed<GovernanceChain | null>(() => {
  const workspace = data.workspace.data.value
  const catalog = data.catalog.data.value
  const pending = data.pending.data.value
  const sentinels = data.sentinels.data.value
  const firings = data.firings.data.value
  const autonomy = data.autonomy.data.value
  const overview = data.overview.data.value
  if (!workspace || !catalog || !pending || !sentinels || !firings || !autonomy || !overview) return null

  const mappings = workspace.mappings
  const linkMappings = workspace.linkMappings
  const referenced = new Set<string>()
  for (const mapping of mappings) if (mapping.curatedDatasetId) referenced.add(mapping.curatedDatasetId)
  for (const linkMapping of linkMappings) {
    for (const id of [linkMapping.srcDatasetId, linkMapping.tgtDatasetId, linkMapping.edgeDatasetId]) {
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
  const datasetIds = new Set(curated.map((item) => item.producerPipelineId).filter(Boolean) as string[])
  const pipelines = (data.pipelines.data.value ?? []).filter((item) => datasetIds.has(item.id))

  return buildGovernanceChain({
    pending,
    firings,
    sentinels,
    actions: workspace.actions,
    autonomy,
    mappings,
    linkMappings,
    datasets,
    pipelines,
    instanceTotal: overview.data.instances + overview.data.linkInstances,
    targetLabel: (log) => {
      const label = log.objectInstanceLabel?.trim()
      const type = log.objectTypeName?.trim()
      if (label && type && !label.startsWith(`${type} · `)) return `${type} · ${label}`
      return label || type || log.actionId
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
  const logs = data.logs.data.value ?? []
  return Object.fromEntries(statistics.map((stat) => [stat.actionId, buildAutonomyTimeline(logs, stat.actionId)]))
})

const factSourceNames = computed(() => {
  const actions = data.workspace.data.value?.actions ?? []
  const functions = data.workspace.data.value?.functions ?? []
  const sentinels = data.sentinels.data.value ?? []
  return {
    action: (id: string) => actions.find((item) => item.id === id)?.displayName,
    fn: (id: string) => functions.find((item) => item.id === id)?.displayName,
    sentinel: (id: string) => sentinels.find((item) => item.id === id)?.displayName,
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
const chainBlock = computed(() => block([data.workspace, data.catalog, data.pending, data.sentinels, data.firings, data.autonomy, data.overview, data.curated, data.datasetsOverview, data.pipelines]))
const boardBlock = computed(() => block([data.autonomy, data.pending, data.firings, data.logs]))
const factBlock = computed(() => block([data.facts]))

// ===== 同步条 =====
const updatedText = computed(() => (data.lastUpdatedAt.value ? formatClock(data.lastUpdatedAt.value) : '尚未完成'))
const syncState = computed(() => {
  if (data.fetching.value) return '正在刷新'
  if (!visible.value) return '自动同步已暂停 · 页面隐藏'
  if (data.failed.value) return '自动同步已暂停 · 有查询失败'
  if (auto.remaining.value <= 0) return '自动同步已结束'
  if (!active.value) return '自动同步已暂停'
  return '每 12 秒刷新'
})

async function refreshNow() {
  auto.restart()
  await data.refreshPolled()
}

// ===== 待审批弹窗 =====
const selectedLog = shallowRef<ActionExecutionLog | null>(null)
const selectedFacts = ref<InstanceFact[]>([])
const selectedValues = ref<Record<string, unknown> | null>(null)
const factsLoading = ref(false)
const submitting = ref(false)
const decideError = ref<string | null>(null)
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
  decideError.value = null
  alreadyDecided.value = false
  selectedFacts.value = []
  selectedValues.value = null
  void loadTargetDetails(log)
}

/** 目标实例的最近事实与当前属性值：事实用来说明「什么变了」，属性值用来填效果预览里的模板与旧值。 */
async function loadTargetDetails(log: ActionExecutionLog) {
  const instanceId = log.objectInstanceId
  if (!instanceId) return
  factsLoading.value = true
  try {
    const [facts, page] = await Promise.all([
      instancesApi.getInstanceFacts(ontologyId.value, instanceId, { limit: 5 }),
      instancesApi.listObjects(ontologyId.value, { object_type_id: log.objectTypeId, page_size: 200 }),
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

function closeDialog() {
  if (submitting.value) return
  selectedLog.value = null
  decideError.value = null
  alreadyDecided.value = false
}

/** 刷新后若这条已不在待审批里（被别处处理了），弹窗转为「已被处理」。 */
watch(data.pending.data, (list) => {
  const log = selectedLog.value
  if (!log || !list || alreadyDecided.value) return
  if (!list.some((item) => item.id === log.id)) alreadyDecided.value = true
})

async function decide(decision: 'approved' | 'rejected', reason?: string) {
  const log = selectedLog.value
  if (!log || submitting.value) return
  submitting.value = true
  decideError.value = null
  try {
    await governanceApi.decide(ontologyId.value, log.id, { decision, reason, releaseId: releaseId.value })
    toast.add({
      title: decision === 'approved' ? '已批准并执行' : '已拒绝',
      description: '决策与结果已写入事实流',
      color: 'success',
      icon: 'i-lucide-check-circle',
    })
    selectedLog.value = null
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
    decideError.value = errorText(error, '裁决提交失败，请刷新待办后重试')
    auto.restart()
    await data.refreshPolled()
  } finally {
    submitting.value = false
  }
}

// 发布指针换了（同事发布了新版本 / 外壳刷新拿到新发布）：清空旧发布的数据，按新发布重取。
// 放在弹窗状态声明之后，避免初始化时引用尚未声明的 ref。
watch(releaseId, (next, previous) => {
  if (next === previous) return
  data.resetAll()
  closeDialog()
  auto.restart()
  if (next && active.value) void data.loadAll()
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
    <UCard v-if="!releaseId" variant="outline">
      <UEmpty
        variant="naked"
        icon="i-lucide-git-branch"
        title="没有有效的发布版本"
        description="治理推演只展示发布版，草稿数据不会出现在这里。"
      >
        <template #actions>
          <UButton label="打开历史版本" icon="i-lucide-git-branch" variant="outline" color="neutral" @click="emit('openVersions')" />
        </template>
      </UEmpty>
    </UCard>

    <template v-else>
      <div :class="$style.sync">
        <span :class="$style.syncText">
          正在查看发布版 <b>{{ releaseVersion }}</b>
        </span>
        <span :class="$style.syncDivider" aria-hidden="true"></span>
        <span :class="$style.syncState" role="status" aria-live="polite" :aria-busy="data.fetching.value">
          {{ syncState }}
        </span>
        <span :class="$style.syncDivider" aria-hidden="true"></span>
        <span :class="$style.syncText">{{ updatedText }} 更新</span>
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

      <KpiOverview
        :kpis="kpis"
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
        :error="chainBlock.state === 'error' ? chainBlock.error : null"
        @open-pending="(logId: string) => { const log = pendingById.get(logId); if (log) openPending(log) }"
        @retry="chainBlock.retry"
      />

      <div ref="boardRef">
        <OperationsBoard
          :rows="boardRows ?? []"
          :timelines="timelines"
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
        :submitting="submitting"
        :error="decideError"
        :already-decided="alreadyDecided"
        :object-type-name="objectTypeName"
        :link-type-name="linkTypeName"
        :property-label="propertyLabel"
        :fact-property-label="factPropertyName"
        @close="closeDialog"
        @decide="decide"
      />
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
