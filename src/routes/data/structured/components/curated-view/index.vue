<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables'
import { computed, onBeforeUnmount, ref, useCssModule, watch } from 'vue'
import { ResourcePagination, ResourceTable } from '@/components'
import { notifyDataAssetsChanged } from '@/hooks/useDataAssets'
import * as curatedApi from '@/http/data-integration/curated'
import * as datasetsApi from '@/http/data-integration/datasets'
import * as tasksApi from '@/http/data-integration/pipeline-tasks'
import type { CuratedStatusFilter } from '@/interfaces/data-integration/api'
import type { CuratedDataset, Pipeline, PipelineTask } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { errorText } from '../../field-contract'
import {
  buildCuratedRows,
  curatedRowFromDataset,
  curatedStatusBadge,
  formatRowCount,
  qualityTone,
  type CuratedRow,
} from '../../lake-model'
import CuratedDetailModal from '../curated-detail-modal/index.vue'
import MigrationTasksModal from '../migration-tasks-modal/index.vue'
import {
  CURATED_DEFAULT_PAGE_SIZE,
  CURATED_PAGE_SIZES,
  FILTER_ALL,
  STATUS_FILTER_ITEMS,
  alertClose,
  curatedEmptyTitle,
  deleteDescription,
  deleteFailureText,
  filterCuratedRows,
  hasActiveFilters,
  loadFailureText,
  migrateDescription,
  migrationNoticeText,
  pipelineFilterKey,
  pipelineLink,
  pipelineSelectValue,
  publishedPipelineItems,
  showCuratedPagination,
  statusFilterOf,
  taskFilterItems,
  taskFilterOf,
  taskPipelineId,
} from './curated-model'

/**
 * 成品数据集：服务端分页列表，按已发布流水线（?pipeline=）、数据任务与审核状态筛选，前端再按行归属过滤一遍；
 * 行操作有查看（审核详情）、迁移到人工数据集、删除。?dataset= 深链直接打开审核详情，不在当前页时按 ID 取，
 * 关闭后通知页面删掉参数（参考不删，之后每次刷新都会再弹出）。
 */
defineOptions({ name: 'LakeCuratedView' })

const props = defineProps<{
  focusDatasetId: number | null
  /** 地址里的 ?pipeline= 原值（流水线 ID 或名称）。 */
  pipelineFilter: string
}>()

const emit = defineEmits<{
  /** 深链打开的审核详情已关闭，页面从地址里删掉 dataset。 */
  'focus-closed': []
  /** 改流水线筛选，空串表示全部；由页面写进地址。 */
  'update:pipeline-filter': [value: string]
  /** 迁移任务里的「前往人工数据集」。 */
  'open-raw': []
}>()

const styles = useCssModule()
const toast = useToast()

const pipelines = ref<Pipeline[]>([])
const pipelineTasks = ref<PipelineTask[]>([])
const curated = ref<CuratedDataset[]>([])
const total = ref(0)
const loading = ref(true)
const loadError = ref('')
const curatedFailed = ref(false)
const actionError = ref('')
const statusFilter = ref<CuratedStatusFilter | ''>('')
/** 数据任务筛选，不写入地址。 */
const taskFilter = ref<number | null>(null)
const page = ref(1)
const pageSize = ref(CURATED_DEFAULT_PAGE_SIZE)
let requestId = 0

const panelRow = ref<CuratedRow | null>(null)
const deleteRow = ref<CuratedRow | null>(null)
const deleting = ref(false)
const migrateRow = ref<CuratedRow | null>(null)
const migrating = ref(false)
const migrationNotice = ref('')
const tasksOpen = ref(false)

const allRows = computed(() => buildCuratedRows(curated.value, pipelines.value))
const pipelineKey = computed(() => pipelineFilterKey(props.pipelineFilter, pipelines.value))
const filtered = computed(() => filterCuratedRows(allRows.value, {
  pipelineKey: pipelineKey.value,
  taskPipelineId: taskPipelineId(taskFilter.value, pipelineTasks.value),
  status: statusFilter.value,
}))
const pipelineItems = computed(() => publishedPipelineItems(pipelines.value))
const pipelineValue = computed(() => pipelineSelectValue(pipelineKey.value, pipelines.value))
const taskItems = computed(() => taskFilterItems(pipelineTasks.value))
const taskValue = computed(() => (taskFilter.value ? String(taskFilter.value) : FILTER_ALL))
const statusValue = computed(() => statusFilter.value || FILTER_ALL)
const statusItems = [...STATUS_FILTER_ITEMS]
const filtersActive = computed(() => hasActiveFilters(props.pipelineFilter, statusFilter.value, taskFilter.value))
const showFailureCard = computed(() => !loading.value && curatedFailed.value && !curated.value.length)
const showErrorBar = computed(() => Boolean(actionError.value) || (Boolean(loadError.value) && !showFailureCard.value))
const showPagination = computed(() => showCuratedPagination({ loading: loading.value, failed: curatedFailed.value, total: total.value, shown: filtered.value.length }))

const columns: TableColumn<CuratedRow>[] = [
  { accessorKey: 'name', header: '数据集', meta: { class: { th: styles.colName, td: styles.colName } } },
  { id: 'pipeline', header: '来源流水线', meta: { class: { th: styles.colPipeline, td: styles.colPipeline } } },
  { id: 'domain', header: '领域', meta: { class: { th: styles.colDomain, td: styles.colDomain } } },
  { id: 'rows', header: '行数', meta: { class: { th: styles.colRows, td: styles.colRows } } },
  { id: 'quality', header: '质量分', meta: { class: { th: styles.colQuality, td: styles.colQuality } } },
  { id: 'status', header: '审核状态', meta: { class: { th: `${styles['col-status']} ${styles.center}`, td: `${styles['col-status']} ${styles.center}` } } },
  { id: 'updated', header: '最近更新时间', meta: { class: { th: `${styles['col-time']} ${styles.center}`, td: `${styles['col-time']} ${styles.center}` } } },
  { id: 'actions', header: '操作', meta: { class: { th: styles.colActions, td: styles.colActions } } },
]

async function load() {
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  // 三个请求互不影响：流水线失败时成品照常显示（全是孤儿行），数据任务失败时只按后端 task_id 过滤，成品失败时保留上一次的数据
  const [pipelineResult, taskResult, curatedResult] = await Promise.allSettled([
    datasetsApi.listPipelines(),
    tasksApi.listPipelineTasks({ page: 1, page_size: 100 }),
    curatedApi.listCuratedPage({
      pipeline: props.pipelineFilter || undefined,
      task_id: taskFilter.value ?? undefined,
      status: statusFilter.value || undefined,
      page: page.value,
      page_size: pageSize.value,
    }),
  ])
  if (current !== requestId) return
  if (pipelineResult.status === 'fulfilled') pipelines.value = Array.isArray(pipelineResult.value) ? pipelineResult.value : []
  if (taskResult.status === 'fulfilled') pipelineTasks.value = Array.isArray(taskResult.value?.items) ? taskResult.value.items : []
  if (curatedResult.status === 'fulfilled') {
    const items = Array.isArray(curatedResult.value?.items) ? curatedResult.value.items : []
    curated.value = items
    total.value = curatedResult.value?.total || 0
    curatedFailed.value = false
    // 当前页被删空时退回上一页
    if (page.value > 1 && !items.length && total.value > 0) page.value -= 1
  } else {
    total.value = 0
    curatedFailed.value = true
  }
  loadError.value = loadFailureText([
    pipelineResult.status === 'rejected' ? { label: '流水线', error: pipelineResult.reason } : null,
    taskResult.status === 'rejected' ? { label: '数据任务', error: taskResult.reason } : null,
    curatedResult.status === 'rejected' ? { label: '成品数据集', error: curatedResult.reason } : null,
  ])
  loading.value = false
}

// 地址里的流水线筛选变了先回到第 1 页（回调里改 page 会再触发一次，那次才加载）；任务、状态筛选在下拉回调里已重置页码
watch([page, pageSize, () => props.pipelineFilter, statusFilter, taskFilter], (next, previous) => {
  if (previous && next[2] !== previous[2] && page.value !== 1) {
    page.value = 1
    return
  }
  void load()
}, { immediate: true })

function changePipeline(value: string) {
  emit('update:pipeline-filter', value === FILTER_ALL ? '' : value)
}

function changeTask(value: string) {
  taskFilter.value = taskFilterOf(value)
  page.value = 1
}

function changeStatus(value: string) {
  statusFilter.value = statusFilterOf(value)
  page.value = 1
}

function clearFilters() {
  emit('update:pipeline-filter', '')
  taskFilter.value = null
  statusFilter.value = ''
  page.value = 1
}

// ===== 深链：在当前页就直接打开，不在就按 ID 取；同一个 ID 只处理一次，关闭后由页面删掉参数 =====
let focusHandled: number | null = null
let focusRequest = 0

watch([() => props.focusDatasetId, loading, allRows], () => {
  const id = props.focusDatasetId
  if (id == null) {
    focusHandled = null
    return
  }
  if (loading.value || focusHandled === id) return
  focusHandled = id
  const known = allRows.value.find((row) => row.id === id)
  if (known) {
    panelRow.value = known
    return
  }
  const token = ++focusRequest
  curatedApi.getCurated(id)
    .then((dataset) => {
      if (token === focusRequest && props.focusDatasetId === id) panelRow.value = curatedRowFromDataset(dataset, pipelines.value)
    })
    .catch((caught: unknown) => {
      if (token === focusRequest) actionError.value = errorText(caught, '无法打开指定的成品数据集')
    })
}, { immediate: true })

function openPanel(row: CuratedRow) {
  panelRow.value = row
}

function closePanel() {
  const closedId = panelRow.value?.id
  panelRow.value = null
  if (closedId != null && closedId === props.focusDatasetId) emit('focus-closed')
}

function onStatusChange(id: number, status: 'approved' | 'rejected') {
  curated.value = curated.value.map((item) => (item.id === id ? { ...item, status } : item))
  if (panelRow.value?.id === id) panelRow.value = { ...panelRow.value, status }
  notifyDataAssetsChanged()
  void load()
}

function openTasks() {
  tasksOpen.value = true
}

// ===== 删除 =====
function cancelDelete() {
  if (!deleting.value) deleteRow.value = null
}

async function confirmDelete() {
  const target = deleteRow.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    await curatedApi.deleteCurated(target.id)
    curated.value = curated.value.filter((item) => item.id !== target.id)
    if (panelRow.value?.id === target.id) closePanel()
    deleteRow.value = null
    notifyDataAssetsChanged()
    void load()
  } catch (caught) {
    deleteRow.value = null
    toast.add({ title: deleteFailureText(caught), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    deleting.value = false
  }
}

// ===== 迁移到人工数据集 =====
function askMigrate(row: CuratedRow) {
  migrationNotice.value = ''
  migrateRow.value = row
}

function cancelMigrate() {
  if (!migrating.value) migrateRow.value = null
}

async function confirmMigrate() {
  const target = migrateRow.value
  if (!target || migrating.value) return
  migrating.value = true
  try {
    await datasetsApi.startMigration(target.id)
    migrationNotice.value = migrationNoticeText(target.name)
    migrateRow.value = null
  } catch (caught) {
    migrateRow.value = null
    toast.add({ title: errorText(caught, '迁移任务提交失败'), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    migrating.value = false
  }
}

onBeforeUnmount(() => {
  requestId += 1
  focusRequest += 1
})
</script>

<template>
  <UCard :ui="{ root: $style.card, header: $style.head, body: $style.body, footer: $style.footer }">
    <template #header>
      <div :class="$style.toolbar">
        <USelect
          :model-value="pipelineValue"
          :items="pipelineItems"
          placeholder="全部已发布流水线"
          aria-label="筛选已发布流水线"
          :class="$style.pipelineSelect"
          @update:model-value="changePipeline"
        />
        <USelect
          :model-value="taskValue"
          :items="taskItems"
          placeholder="全部数据任务"
          aria-label="筛选数据任务"
          :class="$style.taskSelect"
          @update:model-value="changeTask"
        />
        <USelect
          :model-value="statusValue"
          :items="statusItems"
          placeholder="全部审核状态"
          aria-label="筛选审核状态"
          :class="$style.statusSelect"
          @update:model-value="changeStatus"
        />
        <UButton v-if="filtersActive" label="清除筛选" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="clearFilters" />
        <div :class="$style.actions">
          <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" @click="load" />
          <UTooltip text="查看成品数据集迁移到人工数据集的异步任务进度">
            <UButton label="迁移任务" icon="i-lucide-list-checks" color="neutral" variant="ghost" @click="openTasks" />
          </UTooltip>
        </div>
      </div>

      <UAlert
        v-if="showErrorBar"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        orientation="horizontal"
        :title="actionError || `部分数据加载失败：${loadError}`"
        :actions="loadError ? [{ label: '重试', color: 'neutral', variant: 'outline', size: 'xs', onClick: load }] : undefined"
        :close="actionError ? alertClose('关闭错误提示') : false"
        @update:open="actionError = ''"
      />
      <UAlert
        v-if="migrationNotice"
        data-testid="migration-submitted-banner"
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        orientation="horizontal"
        :title="migrationNotice"
        :actions="[{ label: '查看迁移任务', color: 'success', variant: 'link', size: 'xs', onClick: openTasks }]"
        :close="alertClose('关闭成功提示')"
        @update:open="migrationNotice = ''"
      />
    </template>

    <UAlert
      v-if="showFailureCard"
      :class="$style.alert"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="成品数据集加载失败"
      :description="loadError"
      :actions="[{ label: '重新加载', color: 'neutral', variant: 'outline', onClick: load }]"
    />

    <ResourceTable
      v-else
      :columns="columns"
      :data="filtered"
      :loading="loading"
      :row-key="(row: CuratedRow) => String(row.id)"
      :table-class="$style.table"
    >
      <template #name-cell="{ row }">
        <span :class="$style.name" :title="row.original.name">{{ row.original.name }}</span>
      </template>
      <template #pipeline-cell="{ row }">
        <UTooltip v-if="row.original.pipelineId != null" :text="`打开数据流水线并筛选「${row.original.pipelineName}」`">
          <RouterLink :to="pipelineLink(row.original.pipelineId)" :class="[$style.pipeline, $style.pipelineLink]">
            <UIcon name="i-lucide-workflow" :class="$style.pipelineIcon" />
            <span :class="$style.ellipsis">{{ row.original.pipelineName }}</span>
          </RouterLink>
        </UTooltip>
        <span v-else :class="$style.dim">—</span>
      </template>
      <template #domain-cell="{ row }">
        <span :class="$style.muted">{{ row.original.domain }}</span>
      </template>
      <template #rows-cell="{ row }">
        <UTooltip v-if="row.original.rowCount != null" text="点击查看分页数据">
          <UButton
            color="neutral"
            variant="link"
            size="xs"
            trailing-icon="i-lucide-eye"
            :label="formatRowCount(row.original.rowCount)"
            :class="$style.rowsLink"
            @click="openPanel(row.original)"
          />
        </UTooltip>
        <span v-else :class="$style.dim">—</span>
      </template>
      <template #quality-cell="{ row }">
        <span v-if="row.original.quality != null" :class="$style.number" :data-tone="qualityTone(row.original.quality)">{{ Math.round(row.original.quality) }}%</span>
        <span v-else :class="$style.dim">—</span>
      </template>
      <template #status-cell="{ row }">
        <UBadge
          :label="curatedStatusBadge(row.original.status).label"
          :color="curatedStatusBadge(row.original.status).color"
          :icon="curatedStatusBadge(row.original.status).icon"
          variant="soft"
          size="xs"
        />
      </template>
      <template #updated-cell="{ row }">
        <span :class="$style.time" :title="row.original.updatedAt ?? ''">{{ formatDateTime(row.original.updatedAt) }}</span>
      </template>
      <template #actions-cell="{ row }">
        <div :class="$style.rowActions" :aria-label="`成品数据集 ${row.original.name} 的操作`">
          <UTooltip text="查看详情">
            <UButton label="查看" icon="i-lucide-eye" color="neutral" variant="outline" size="xs" @click="openPanel(row.original)" />
          </UTooltip>
          <UTooltip text="异步拷贝为人工数据集（取最新已审核通过版本）">
            <UButton
              label="迁移"
              icon="i-lucide-arrow-right-left"
              color="neutral"
              variant="outline"
              size="xs"
              :disabled="migrating"
              @click="askMigrate(row.original)"
            />
          </UTooltip>
          <UTooltip text="完整删除数据集">
            <UButton label="删除" icon="i-lucide-trash-2" color="error" variant="outline" size="xs" @click="deleteRow = row.original" />
          </UTooltip>
        </div>
      </template>
      <template #loading>
        <p :class="$style.loadingText" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />
          加载数据集...
        </p>
      </template>
      <template #empty>
        <UEmpty
          variant="naked"
          :icon="allRows.length ? 'i-lucide-search-x' : 'i-lucide-table-2'"
          :title="curatedEmptyTitle(allRows.length)"
        >
          <template v-if="!allRows.length" #actions>
            <UButton label="去流水线运行" icon="i-lucide-git-branch" color="primary" :to="{ name: 'data-pipelines' }" />
          </template>
        </UEmpty>
      </template>
    </ResourceTable>

    <template v-if="showPagination" #footer>
      <ResourcePagination
        :shown="filtered.length"
        :total="total"
        :page="page"
        :items-per-page="pageSize"
        :page-sizes="CURATED_PAGE_SIZES"
        @update:page="(value: number) => { page = value }"
        @update:items-per-page="(value: number) => { pageSize = value; page = 1 }"
      />
    </template>
  </UCard>

  <CuratedDetailModal
    v-if="panelRow"
    :key="panelRow.id"
    :dataset-id="panelRow.id"
    :dataset-name="panelRow.name"
    :dataset-status="panelRow.status"
    :pipeline-name="panelRow.pipelineName"
    @close="closePanel"
    @status-change="onStatusChange"
  />

  <MigrationTasksModal v-if="tasksOpen" @close="tasksOpen = false" @open-raw="emit('open-raw')" />

  <UModal
    :open="deleteRow !== null"
    title="删除数据集"
    :description="deleteRow ? deleteDescription(deleteRow.name) : undefined"
    :dismissible="!deleting"
    :close="!deleting"
    :ui="{ content: $style.confirm }"
    @update:open="(open: boolean) => { if (!open) cancelDelete() }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="deleting" @click="cancelDelete" />
      <UButton :label="deleting ? '删除中...' : '确认删除'" icon="i-lucide-trash-2" color="error" :loading="deleting" :disabled="deleting" @click="confirmDelete" />
    </template>
  </UModal>

  <UModal
    :open="migrateRow !== null"
    title="迁移到人工数据集"
    :description="migrateRow ? migrateDescription(migrateRow.name) : undefined"
    :dismissible="!migrating"
    :close="!migrating"
    :ui="{ content: $style.confirm }"
    @update:open="(open: boolean) => { if (!open) cancelMigrate() }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="migrating" @click="cancelMigrate" />
      <UButton :label="migrating ? '提交中...' : '确认迁移'" icon="i-lucide-arrow-right-left" color="primary" :loading="migrating" :disabled="migrating" @click="confirmMigrate" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
