<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { TableColumn, TableRow } from '@nuxt/ui'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import * as instancesApi from '@/http/ontology/instances'
import * as workspaceApi from '@/http/ontology/workspace'
import type { OntologyWorkspace } from '@/interfaces/ontology/model'
import type { OntologyTabProps } from '../../types'
import ChainPanorama from './components/chain-panorama/index.vue'
import DatasetPreviewModal from './components/dataset-preview-modal/index.vue'
import LineageModal from './components/lineage-modal/index.vue'
import {
  REVIEW_LABEL,
  REVIEW_REASON,
  STATUS_DETAIL,
  STATUS_LABEL,
  STATUS_TONE,
  buildDatasetBase,
  buildRows,
  filterRows,
  formatCount,
  formatSelection,
  isReviewIssue,
  parseSelection,
  readSessionFilter,
  readSessionSearch,
  readSessionView,
  referencedDatasetIds,
  summarize,
  toMappingColumns,
  toVersionRefs,
  worstReviewState,
  writeSessionFilter,
  writeSessionSearch,
  writeSessionView,
  type DatasetReviewState,
  type DatasetVersionRef,
  type MappingDataset,
  type MappingFilter,
  type MappingRow,
  type MappingSelection,
  type MappingViewMode,
} from './mapping-model'

defineOptions({ name: 'OntologyDataMappingTab' })

const props = defineProps<OntologyTabProps>()
const emit = defineEmits<{ openVersions: []; refresh: [] }>()

const route = useRoute()
const router = useRouter()
const styles = useCssModule()

const ontologyId = computed(() => props.ontology.id)

type Phase = 'loading' | 'ready' | 'error' | 'unpublished'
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
  if (!props.ontology.current_release_id) {
    resetData()
    phase.value = 'unpublished'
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

    const referenced = referencedDatasetIds(snapshot.mappings, snapshot.linkMappings)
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
    for (const type of catalog.objectTypes) objects.set(type.id, type.instanceCount)
    const links = new Map<string, number>()
    for (const type of catalog.linkTypes) links.set(type.id, type.instanceCount)

    workspace.value = snapshot
    datasets.value = base
    versionLists.value = versionMap
    objectCounts.value = objects
    linkCounts.value = links
    phase.value = 'ready'
  } catch (error) {
    if (token !== loadToken) return
    if (error instanceof ApiError && error.code === 'current_release_missing') {
      resetData()
      phase.value = 'unpublished'
      return
    }
    loadError.value = error instanceof Error && error.message ? error.message : '映射状态加载失败，请稍后重试'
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
    objectTypes: snapshot.objectTypes,
    linkTypes: snapshot.linkTypes,
    mappings: snapshot.mappings,
    linkMappings: snapshot.linkMappings,
    datasets: datasets.value,
    objectCounts: objectCounts.value,
    linkCounts: linkCounts.value,
  }).rows
})

const summary = computed(() => summarize(rows.value))
const objectRowCount = computed(() => rows.value.filter((row) => row.kind === 'object').length)
const relationRowCount = computed(() => rows.value.filter((row) => row.kind === 'relation').length)
const filteredRows = computed(() => filterRows(rows.value, filter.value, search.value))

const readinessHint = computed(() => {
  const value = summary.value
  if (value.allHealthy) return value.totalCount ? `对象与关系均已连接真实数据，共产出 ${formatCount(value.totalInstances)} 条实例` : ''
  const parts = value.issueCounts.map((item) => `${item.label} ${item.count}`)
  if (value.reviewIssueCount) parts.push(`审核异常 ${value.reviewIssueCount}`)
  return parts.join(' · ')
})

const viewItems: { label: string; value: MappingViewMode }[] = [
  { label: '清单', value: 'list' },
  { label: '全景', value: 'panorama' },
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

function openInstances(row: MappingRow) {
  void router.replace({ query: { tab: 'data', type: `${row.kind === 'object' ? 'object' : 'link'}:${row.selection.id}` } })
}

function openVersions() {
  emit('openVersions')
}

function goDesign() {
  void router.replace({ query: { tab: 'design' } })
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
]

const tableMeta = computed(() => ({
  class: {
    tr: (row: TableRow<MappingRow>) => (row.original.key === dialogRow.value?.key ? styles['row-active'] : ''),
  },
}))

function rowReview(row: MappingRow): DatasetReviewState {
  return worstReviewState(row.datasets)
}

function reviewLabel(row: MappingRow): string {
  const state = rowReview(row)
  return isReviewIssue(state) ? REVIEW_LABEL[state] : ''
}

function reviewHint(row: MappingRow): string {
  const state = rowReview(row)
  return isReviewIssue(state) ? REVIEW_REASON[state] : ''
}

function fieldPercent(row: MappingRow): number {
  return row.totalFields ? Math.min(100, Math.round((row.mappedFields / row.totalFields) * 100)) : 0
}

function progressColor(row: MappingRow): 'success' | 'warning' | 'neutral' {
  if (!row.totalFields || row.mappedFields === 0) return 'neutral'
  return row.mappedFields >= row.totalFields ? 'success' : 'warning'
}

function sourceLabelText(row: MappingRow): string {
  if (!row.datasets.length) return row.mappingExists ? '引用资产不可见' : ''
  const [first] = row.datasets
  return row.datasets.length > 1 ? `另有 ${row.datasets.length - 1} 个数据集` : first.sourceLabel
}
</script>

<template>
  <div :class="$style.page">
    <UAlert
      v-if="phase === 'unpublished'"
      color="warning"
      variant="subtle"
      icon="i-lucide-info"
      title="本体尚未发布"
      description="数据映射基于当前发布版本生成，发布后才能连接真实数据。"
      :actions="[{ label: '打开历史版本', color: 'neutral', variant: 'outline', onClick: openVersions }]"
    />

    <div v-else-if="phase === 'loading'" :class="$style.loading" aria-busy="true">
      <p :class="$style.loadingText"><UIcon name="i-lucide-loader-circle" :class="$style.spinner" />正在整理映射状态…</p>
      <USkeleton :class="$style.skeletonLine" />
      <USkeleton :class="$style.skeletonBlock" />
    </div>

    <UAlert
      v-else-if="phase === 'error'"
      color="error"
      variant="subtle"
      icon="i-lucide-cloud-off"
      :title="loadError"
      :actions="[{ label: '重新加载', color: 'neutral', variant: 'outline', onClick: load }]"
    />

    <UEmpty
      v-else-if="workspace && !workspace.objectTypes.length"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-box"
      title="还没有对象类型"
      description="先在结构标签里建好对象与关系，再回来连接真实数据。"
    >
      <template #actions>
        <UButton label="去结构" color="neutral" variant="outline" @click="goDesign" />
      </template>
    </UEmpty>

    <template v-else-if="phase === 'ready'">
      <header :class="$style.summary">
        <UTooltip :text="readinessHint">
          <span :class="$style.readiness" :data-tone="summary.allHealthy ? 'success' : 'warning'">
            <UIcon :name="summary.allHealthy ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'" :class="$style.readinessIcon" />
            <b>{{ summary.readyCount }}/{{ summary.totalCount }} 链路可用</b>
            <span class="sr-only">{{ readinessHint }}</span>
          </span>
        </UTooltip>

        <dl :class="$style.kpis">
          <div :class="$style.kpi">
            <dt>字段已连接</dt>
            <dd>{{ summary.fieldCoverage }}%</dd>
          </div>
          <div :class="$style.kpi">
            <dt>实例</dt>
            <dd>{{ formatCount(summary.totalInstances) }}</dd>
          </div>
          <div :class="$style.kpi">
            <dt>数据资产</dt>
            <dd>{{ summary.datasetCount }}</dd>
            <span v-if="summary.datasetCount" :class="$style.kpiSub">成品 {{ summary.curatedCount }} · 人工 {{ summary.manualCount }}</span>
          </div>
        </dl>

        <UTabs
          :model-value="viewMode"
          :items="viewItems"
          :content="false"
          variant="pill"
          size="sm"
          aria-label="切换视图"
          :class="$style.viewTabs"
          @update:model-value="setView"
        />
      </header>

      <template v-if="viewMode === 'list'">
        <div :class="$style.toolbar">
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

        <UCard :class="$style.tableCard" :ui="{ body: 'p-0 sm:p-0' }">
          <UTable
            :data="filteredRows"
            :columns="columns"
            :meta="tableMeta"
            :get-row-id="(row: MappingRow) => row.key"
            :ui="{ base: 'w-full min-w-[760px]' }"
            @select="onRowSelect"
          >
            <template #element-cell="{ row }">
              <span :class="$style.element">
                <UIcon
                  :name="row.original.kind === 'object' ? 'i-lucide-box' : 'i-lucide-git-branch'"
                  :class="$style.elementIcon"
                />
                <span :class="$style.elementName" :title="`${row.original.kind === 'object' ? '对象实体' : '实体关系'} · ${row.original.technicalName}`">
                  {{ row.original.name }}
                </span>
              </span>
            </template>

            <template #source-cell="{ row }">
              <span v-if="row.original.datasets.length" :class="$style.source">
                <span :class="$style.sourceName" :title="row.original.datasets[0].name">{{ row.original.datasets[0].name }}</span>
                <UTooltip v-if="isReviewIssue(rowReview(row.original))" :text="reviewHint(row.original)">
                  <span :class="$style.review">{{ reviewLabel(row.original) }}</span>
                </UTooltip>
                <span v-if="row.original.datasets.length > 1" :class="$style.muted">{{ sourceLabelText(row.original) }}</span>
              </span>
              <span v-else :class="$style.muted" :title="row.original.mappingExists ? '映射引用的数据资产当前不可见' : '尚未选择数据集'">—</span>
            </template>

            <template #fields-cell="{ row }">
              <div :class="$style.fields">
                <span :class="$style.fieldCount"><b>{{ row.original.mappedFields }}</b> / {{ row.original.totalFields }}</span>
                <UProgress
                  :model-value="fieldPercent(row.original)"
                  :color="progressColor(row.original)"
                  size="xs"
                  :aria-label="`字段连接 ${row.original.mappedFields} / ${row.original.totalFields}`"
                />
              </div>
            </template>

            <template #instances-cell="{ row }">
              <button
                v-if="row.original.mappingExists && row.original.instanceCount > 0"
                type="button"
                :class="$style.instanceLink"
                :title="`查看「${row.original.name}」的实例数据`"
                @click.stop="openInstances(row.original)"
              >{{ formatCount(row.original.instanceCount) }}</button>
              <span v-else-if="row.original.mappingExists" :class="$style.instance">{{ formatCount(row.original.instanceCount) }}</span>
              <span v-else :class="$style.muted" title="尚未建立映射，暂无实例">—</span>
            </template>

            <template #status-cell="{ row }">
              <UTooltip :text="STATUS_DETAIL[row.original.status]">
                <span :class="$style.status">
                  <i :class="$style.dot" :data-tone="STATUS_TONE[row.original.status]" aria-hidden="true"></i>
                  <span>{{ STATUS_LABEL[row.original.status] }}</span>
                </span>
              </UTooltip>
            </template>

            <template #empty>
              <UEmpty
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
          </UTable>
        </UCard>
      </template>

      <ChainPanorama
        v-else
        :rows="rows"
        :selected-key="dialogRow?.key ?? null"
        @select-element="(key: string) => { const target = rows.find((row) => row.key === key); if (target) selectElement(target.selection) }"
        @preview-dataset="(datasetId: string) => { const target = datasets.find((dataset) => dataset.id === datasetId); if (target) openPreview(target) }"
      />

      <LineageModal
        v-if="dialogRow"
        :key="dialogRow.key"
        :ontology-id="ontologyId"
        :row="dialogRow"
        :versions="versionLists"
        @close="selectElement(null)"
        @preview="openPreview"
        @refresh="load"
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
