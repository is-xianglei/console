<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { TableColumn, TableRow } from '@nuxt/ui'
import * as datasetsApi from '@/http/ontology/datasets'
import * as instancesApi from '@/http/ontology/instances'
import * as workspaceApi from '@/http/ontology/workspace'
import type { OntologyWorkspace } from '@/interfaces/ontology/model'
import type { OntologyTabProps } from '../../types'
import { isReleaseMissing } from '../../empty-release'
import ChainPanorama from './components/chain-panorama/index.vue'
import DatasetPreviewModal from './components/dataset-preview-modal/index.vue'
import LineageModal from './components/lineage-modal/index.vue'
import {
  REVIEW_COLOR,
  REVIEW_LABEL,
  REVIEW_REASON,
  STATUS_COLOR,
  STATUS_DETAIL,
  STATUS_LABEL,
  buildDatasetBase,
  buildRows,
  fieldPercent,
  filterRows,
  formatCount,
  formatSelection,
  instanceTypeParam,
  isReviewIssue,
  parseSelection,
  readSessionFilter,
  readSessionSearch,
  readSessionView,
  readinessView,
  reconcileSuccessMessage,
  referencedDatasetIds,
  summarize,
  toMappingColumns,
  toVersionRefs,
  worstReviewState,
  writeSessionFilter,
  writeSessionSearch,
  writeSessionView,
  type DatasetVersionRef,
  type MappingDataset,
  type MappingFilter,
  type MappingRow,
  type MappingSelection,
  type MappingViewMode,
  type ReconcileFeedback,
  type StatusColor,
} from './mapping-model'

defineOptions({ name: 'OntologyDataMappingTab' })

const props = defineProps<OntologyTabProps>()
defineEmits<{ openVersions: []; refresh: [] }>()

const route = useRoute()
const router = useRouter()
const styles = useCssModule()

const ontologyId = computed(() => props.ontology.id)

type Phase = 'loading' | 'ready' | 'error'
const phase = ref<Phase>('loading')
const loadError = ref('')

const workspace = ref<OntologyWorkspace | null>(null)
const datasets = ref<MappingDataset[]>([])
const versionLists = ref<Record<string, DatasetVersionRef[]>>({})
const objectCounts = ref<ReadonlyMap<string, number>>(new Map())
const linkCounts = ref<ReadonlyMap<string, number>>(new Map())

const viewMode = ref<MappingViewMode>(readSessionView(ontologyId.value))
const filter = ref<MappingFilter>(readSessionFilter(ontologyId.value))
const search = ref(readSessionSearch(ontologyId.value))
const previewDataset = ref<MappingDataset | null>(null)

watch(viewMode, (value) => writeSessionView(ontologyId.value, value))
watch(filter, (value) => writeSessionFilter(ontologyId.value, value))
watch(search, (value) => writeSessionSearch(ontologyId.value, value))

// 快速切本体或发布指针变化时，旧请求的结果直接丢弃
let loadToken = 0

function resetData() {
  workspace.value = null
  datasets.value = []
  versionLists.value = {}
  objectCounts.value = new Map()
  linkCounts.value = new Map()
}

async function load() {
  const id = ontologyId.value
  const token = ++loadToken
  // 还没有发布版本：按空的发布版本展示，清单与全景各自给出空态
  if (!props.ontology.current_release_id) {
    resetData()
    phase.value = 'ready'
    return
  }
  if (phase.value !== 'ready') phase.value = 'loading'
  loadError.value = ''
  try {
    const [snapshot, curated, overview, catalog] = await Promise.all([
      workspaceApi.getCurrentReleaseWorkspace(id),
      datasetsApi.listCurated(),
      datasetsApi.getDatasetsOverview(),
      instancesApi.getCatalog(id),
    ])
    if (token !== loadToken) return

    const referenced = referencedDatasetIds(snapshot.mappings, snapshot.link_mappings)
    const base = buildDatasetBase(curated, overview.items, referenced)
    const versionMap: Record<string, DatasetVersionRef[]> = {}

    // schema 与版本只对被映射引用的资产按需拉取；单个失败不阻塞整页
    await Promise.all([
      ...base.filter((dataset) => referenced.has(dataset.id)).map(async (dataset) => {
        try {
          dataset.columns = toMappingColumns((await datasetsApi.getDatasetSchema(dataset.id)).columns)
        } catch {
          dataset.columns = []
        }
      }),
      ...[...referenced].filter((datasetId) => base.some((dataset) => dataset.id === datasetId)).map(async (datasetId) => {
        try {
          versionMap[datasetId] = toVersionRefs(await datasetsApi.getDatasetVersions(datasetId))
        } catch {
          versionMap[datasetId] = []
        }
      }),
    ])
    if (token !== loadToken) return

    const objects = new Map<string, number>()
    for (const type of catalog.object_types) objects.set(type.id, type.instance_count)
    const links = new Map<string, number>()
    for (const type of catalog.link_types) links.set(type.id, type.instance_count)

    workspace.value = snapshot
    datasets.value = base
    versionLists.value = versionMap
    objectCounts.value = objects
    linkCounts.value = links
    phase.value = 'ready'
  } catch (error) {
    if (token !== loadToken) return
    if (isReleaseMissing(error)) {
      resetData()
      phase.value = 'ready'
      return
    }
    loadError.value = error instanceof Error ? error.message : ''
    phase.value = 'error'
  }
}

watch(
  () => [props.ontology.id, props.ontology.current_release_id] as const,
  () => { void load() },
  { immediate: true },
)

const rows = computed<MappingRow[]>(() => {
  const snapshot = workspace.value
  if (!snapshot) return []
  return buildRows({
    objectTypes: snapshot.object_types,
    linkTypes: snapshot.link_types,
    mappings: snapshot.mappings,
    linkMappings: snapshot.link_mappings,
    datasets: datasets.value,
    objectCounts: objectCounts.value,
    linkCounts: linkCounts.value,
  }).rows
})

const summary = computed(() => summarize(rows.value))
const objectRowCount = computed(() => rows.value.filter((row) => row.kind === 'object').length)
const relationRowCount = computed(() => rows.value.filter((row) => row.kind === 'relation').length)
const filteredRows = computed(() => filterRows(rows.value, filter.value, search.value))

const readiness = computed(() => readinessView(summary.value))

const viewItems: { label: string; icon: string; value: MappingViewMode }[] = [
  { label: '映射清单', icon: 'i-lucide-list', value: 'list' },
  { label: '全景画布', icon: 'i-lucide-waypoints', value: 'panorama' },
]

const filterItems = computed<{ label: string; value: MappingFilter }[]>(() => [
  { label: `全部 ${rows.value.length}`, value: 'all' },
  { label: `待处理 ${summary.value.issueRows.length}`, value: 'issue' },
  { label: `对象 ${objectRowCount.value}`, value: 'object' },
  { label: `关系 ${relationRowCount.value}`, value: 'relation' },
])

function setView(value: string | number) {
  viewMode.value = String(value) === 'panorama' ? 'panorama' : 'list'
}

function setFilter(value: string | number) {
  const next = String(value)
  filter.value = next === 'issue' || next === 'object' || next === 'relation' ? next : 'all'
}

function resetFilters() {
  filter.value = 'all'
  search.value = ''
}

// ---------- URL 驱动的血缘弹窗 ----------

const selected = computed(() => parseSelection(typeof route.query.element === 'string' ? route.query.element : null))

const dialogRow = computed(() => {
  const value = selected.value
  if (!value) return null
  return rows.value.find((row) => row.selection.kind === value.kind && row.selection.id === value.id) ?? null
})

/** 打开 / 关闭弹窗都只改 query，刷新或深链进来能直接恢复。 */
function selectElement(selection: MappingSelection | null) {
  const query: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(route.query)) {
    if (value == null || key === 'element') continue
    query[key] = Array.isArray(value) ? value.filter((item): item is string => item != null) : value
  }
  query.tab = 'data-mapping'
  if (selection) query.element = formatSelection(selection)
  void router.replace({ query })
}

function openPreview(dataset: MappingDataset) {
  previewDataset.value = dataset
}

/** 跳实例数据 / 本体结构：链接 + push，能新开标签，也能后退回映射标签。 */
function instancesLink(row: MappingRow) {
  return { query: { tab: 'data', type: instanceTypeParam(row.selection) } }
}

const designLink = { query: { tab: 'design' } }

// ---------- 重新灌入（照参考放在标签层：确认后弹窗内显示进行中与结果） ----------

const reconcilingMappingId = ref<string | null>(null)
const reconcileFeedback = ref<ReconcileFeedback | null>(null)

function reconcileError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '重新灌入失败，请稍后重试'
}

async function reconcile(row: MappingRow) {
  const mappingId = row.mappingId
  if (!mappingId || reconcilingMappingId.value) return
  reconcilingMappingId.value = mappingId
  reconcileFeedback.value = null
  try {
    const result = await datasetsApi.applyMappingFromDataset(ontologyId.value, mappingId)
    await load()
    reconcileFeedback.value = { mappingId, tone: 'success', message: reconcileSuccessMessage(result) }
  } catch (error) {
    reconcileFeedback.value = { mappingId, tone: 'error', message: reconcileError(error) }
  } finally {
    reconcilingMappingId.value = null
  }
}

/** 打开映射工作台，不定位到具体某一项。 */
function openMappingWorkspace() {
  void router.push({ name: 'ontology-mapping', params: { id: ontologyId.value } })
}

function onRowSelect(_event: Event, row: TableRow<MappingRow>) {
  selectElement(row.original.selection)
}

// ---------- 表格 ----------

function columnClass(name: string) {
  return { class: { th: styles[name], td: styles[name] } }
}

const columns: TableColumn<MappingRow>[] = [
  { id: 'element', header: '本体元素', meta: columnClass('col-element') },
  { id: 'source', header: '真实数据来源', meta: columnClass('col-source') },
  { id: 'fields', header: '字段连接', meta: columnClass('col-fields') },
  { id: 'instances', header: '实例产出', meta: columnClass('col-instances') },
  { id: 'status', header: '当前状态', meta: columnClass('col-status') },
  { id: 'arrow', header: '', meta: columnClass('col-arrow') },
]

const tableMeta = computed(() => ({
  class: {
    tr: (row: TableRow<MappingRow>) => (row.original.key === dialogRow.value?.key ? styles['row-active'] : ''),
  },
}))

/** 一行里最严重的审核异常徽标；正常时不显示。 */
function reviewBadge(row: MappingRow): { label: string; color: StatusColor; reason: string } | null {
  const state = worstReviewState(row.datasets)
  return isReviewIssue(state) ? { label: REVIEW_LABEL[state], color: REVIEW_COLOR[state], reason: REVIEW_REASON[state] } : null
}

/** 数据来源列第二行：一个数据集写来源类型，多个写「另有 N 个」，没有时写原因。 */
function sourceLabelText(row: MappingRow): string {
  if (!row.datasets.length) return row.mappingExists ? '引用资产不可见' : '尚未选择数据集'
  const [first] = row.datasets
  return row.datasets.length > 1 ? `另有 ${row.datasets.length - 1} 个数据集` : first.sourceLabel
}
</script>

<template>
  <div :class="$style.page">
    <div v-if="phase === 'loading'" :class="$style.loading" aria-busy="true">
      <p :class="$style.loadingText"><UIcon name="i-lucide-loader-circle" :class="$style.spinner" />正在整理映射状态…</p>
      <USkeleton :class="$style.skeletonLine" />
      <USkeleton :class="$style.skeletonBlock" />
    </div>

    <UAlert
      v-else-if="phase === 'error'"
      color="error"
      variant="subtle"
      icon="i-lucide-cloud-off"
      title="映射状态加载失败，请稍后重试。"
      :description="loadError || undefined"
      :actions="[{ label: '重新加载', color: 'neutral', variant: 'outline', onClick: load }]"
    />

    <template v-else-if="phase === 'ready'">
      <header :class="$style.summary">
        <div :class="$style.readiness" :data-tone="summary.allHealthy ? 'success' : 'warning'">
          <span :class="$style.readinessIcon">
            <UIcon :name="summary.allHealthy ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'" />
          </span>
          <div :class="$style.readinessText">
            <b>{{ readiness.title }}</b>
            <small v-if="readiness.detail">{{ readiness.detail }}</small>
          </div>
        </div>

        <dl :class="$style.kpis" aria-label="映射关键指标">
          <div :class="$style.kpi">
            <dt>可用链路</dt>
            <dd :class="$style.kpiValue">{{ summary.readyCount }}<i> / {{ summary.totalCount }}</i></dd>
          </div>
          <div :class="$style.kpi">
            <dt>字段已连接</dt>
            <template v-if="summary.totalFields">
              <dd :class="$style.kpiValue">{{ summary.fieldCoverage }}<i>%</i></dd>
              <dd :class="$style.kpiSub">{{ summary.mappedFields }} / {{ summary.totalFields }} 个字段</dd>
            </template>
            <template v-else>
              <dd :class="$style.kpiValue">—</dd>
              <dd :class="$style.kpiSub">暂无可连接字段</dd>
            </template>
          </div>
          <div :class="$style.kpi">
            <dt>实例已产出</dt>
            <dd :class="$style.kpiValue">{{ formatCount(summary.totalInstances) }}</dd>
          </div>
          <div :class="$style.kpi">
            <dt>来源数据资产</dt>
            <dd :class="$style.kpiValue">{{ summary.datasetCount }}</dd>
            <dd :class="$style.kpiSub">{{ summary.datasetCount ? `成品 ${summary.curatedCount} · 人工 ${summary.manualCount}` : '尚未连接数据资产' }}</dd>
          </div>
        </dl>

        <div :class="$style.summaryActions">
          <UTabs
            :model-value="viewMode"
            :items="viewItems"
            :content="false"
            variant="pill"
            size="sm"
            aria-label="切换视图"
            @update:model-value="setView"
          />
          <UButton icon="i-lucide-workflow" label="查看字段级映射" color="primary" @click="openMappingWorkspace" />
        </div>
      </header>

      <UCard
        v-if="viewMode === 'list'"
        :class="$style.tableCard"
        :ui="{ root: 'flex flex-col', header: $style.registerHead, body: 'p-0 sm:p-0 flex flex-1 flex-col' }"
      >
        <template #header>
          <b :class="$style.registerTitle">映射结果清单</b>
          <div :class="$style.registerActions">
            <UTabs
              :model-value="filter"
              :items="filterItems"
              :content="false"
              variant="pill"
              size="sm"
              aria-label="筛选映射结果"
              @update:model-value="setFilter"
            />
            <UInput
              v-model="search"
              :class="$style.search"
              icon="i-lucide-search"
              placeholder="搜索本体元素或数据集"
              aria-label="搜索本体元素或数据集"
            >
              <template v-if="search" #trailing>
                <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清空搜索" @click="search = ''" />
              </template>
            </UInput>
          </div>
        </template>

        <UTable
          :data="filteredRows"
          :columns="columns"
          :meta="tableMeta"
          :get-row-id="(row: MappingRow) => row.key"
          :ui="{ base: $style.table, empty: 'hidden' }"
          @select="onRowSelect"
        >
          <template #element-cell="{ row }">
            <span :class="$style.element">
              <span :class="$style.elementIcon">
                <UIcon :name="row.original.kind === 'object' ? 'i-lucide-boxes' : 'i-lucide-git-branch'" />
              </span>
              <span :class="$style.cellText">
                <b :title="row.original.name">{{ row.original.name }}</b>
                <small :title="row.original.technicalName">{{ row.original.kind === 'object' ? '对象实体' : '实体关系' }} · {{ row.original.technicalName }}</small>
              </span>
            </span>
          </template>

          <template #source-cell="{ row }">
            <span :class="$style.cellText">
              <b v-if="row.original.datasets.length" :title="row.original.datasets[0].name">{{ row.original.datasets[0].name }}</b>
              <b v-else>—</b>
              <small :class="$style.sourceSub">
                <span>{{ sourceLabelText(row.original) }}</span>
                <UTooltip v-if="reviewBadge(row.original)" :text="reviewBadge(row.original)?.reason">
                  <UBadge :label="reviewBadge(row.original)?.label" :color="reviewBadge(row.original)?.color" variant="soft" size="xs" />
                </UTooltip>
              </small>
            </span>
          </template>

          <template #fields-cell="{ row }">
            <div :class="$style.fields">
              <span :class="$style.fieldCount">{{ row.original.mappedFields }} / {{ row.original.totalFields }}</span>
              <UProgress
                :model-value="fieldPercent(row.original)"
                color="primary"
                size="xs"
                :class="$style.fieldBar"
                :aria-label="`字段连接 ${row.original.mappedFields} / ${row.original.totalFields}`"
              />
            </div>
          </template>

          <template #instances-cell="{ row }">
            <span :class="$style.instances">
              <RouterLink
                v-if="row.original.mappingExists && row.original.instanceCount > 0"
                :to="instancesLink(row.original)"
                :class="$style.instanceLink"
                :title="`查看「${row.original.name}」的实例数据`"
              ><b>{{ formatCount(row.original.instanceCount) }}</b><small>条</small></RouterLink>
              <template v-else-if="row.original.mappingExists">
                <b>{{ formatCount(row.original.instanceCount) }}</b><small>条</small>
              </template>
              <b v-else :class="$style.empty" title="尚未建立映射，暂无实例">—</b>
            </span>
          </template>

          <template #status-cell="{ row }">
            <UTooltip :text="STATUS_DETAIL[row.original.status]">
              <UBadge
                :label="STATUS_LABEL[row.original.status]"
                :color="STATUS_COLOR[row.original.status]"
                :icon="row.original.status === 'ready' ? 'i-lucide-circle-check' : undefined"
                variant="soft"
                size="xs"
              />
            </UTooltip>
          </template>

          <template #arrow-cell>
            <UIcon name="i-lucide-arrow-right" :class="$style.rowArrow" />
          </template>
        </UTable>

        <!-- 空态放在表格外：表头保留，空态在卡片剩余高度里居中 -->
        <template v-if="!filteredRows.length">
          <UEmpty
            v-if="!rows.length"
            variant="naked"
            icon="i-lucide-boxes"
            title="该本体还没有对象实体或实体关系"
            description="请先在「本体结构」中完成建模，再回到这里连接真实数据。"
            :class="$style.tableEmpty"
          >
            <template #actions>
              <UButton :to="designLink" label="前往本体结构" color="neutral" variant="outline" />
            </template>
          </UEmpty>
          <UEmpty
            v-else
            variant="naked"
            icon="i-lucide-search-x"
            title="没有符合条件的映射"
            :description="search ? `没有匹配「${search}」的本体元素或数据集` : undefined"
            :class="$style.tableEmpty"
          >
            <template #actions>
              <UButton label="清除筛选" color="primary" variant="link" @click="resetFilters" />
            </template>
          </UEmpty>
        </template>
      </UCard>

      <ChainPanorama
        v-else
        :ontology-id="ontologyId"
        :rows="rows"
        :selected-key="dialogRow?.key ?? null"
        @select-element="(key: string) => { const target = rows.find((row) => row.key === key); if (target) selectElement(target.selection) }"
        @preview-dataset="(datasetId: number) => { const target = datasets.find((dataset) => dataset.id === datasetId); if (target) openPreview(target) }"
      />

      <LineageModal
        v-if="dialogRow"
        :key="dialogRow.key"
        :ontology-id="ontologyId"
        :row="dialogRow"
        :versions="versionLists"
        :reconciling-mapping-id="reconcilingMappingId"
        :reconcile-feedback="reconcileFeedback"
        @close="selectElement(null)"
        @preview="openPreview"
        @reconcile="reconcile"
      />

      <DatasetPreviewModal
        v-if="previewDataset"
        :key="previewDataset.id"
        :dataset="previewDataset"
        @close="previewDataset = null"
      />
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
