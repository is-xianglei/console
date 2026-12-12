<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { watchDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, useCssModule, watch } from 'vue'
import { ResourcePagination, ResourceTable } from '@/components'
import * as tasksApi from '@/http/data-integration/pipeline-tasks'
import type { PipelineTaskGlobalRun, PipelineTaskPipelineOption } from '@/interfaces/data-integration/model'
import { errorText } from '../../../../structured/field-contract'
import {
  EMPTY_RUN_FILTERS,
  RUN_DEFAULT_PAGE_SIZE,
  RUN_PAGE_SIZES,
  RUN_STATUS_FILTER_ITEMS,
  TRIGGER_FILTER_ITEMS,
  globalDuration,
  globalHistoryParams,
  globalImpactView,
  globalRunMeta,
  globalRunTime,
  runStatusFilterOf,
  totalPages,
  triggerFilterOf,
  triggerLabel,
  type RunFilters,
} from '../../history-model'
import { FILTER_ALL, queryId } from '../../task-model'

/**
 * 全部执行记录：按任务或流水线名（防抖 250ms，先去空白，值没变时不重置页码）、关联流水线、状态、触发方式、日期筛选，
 * 服务端分页；行不能点。点遮罩或 Esc 关闭（照参考）。流水线候选由页面传入，只显示名称。
 */
defineOptions({ name: 'TaskGlobalHistoryModal' })

const props = defineProps<{
  pipelineOptions: readonly PipelineTaskPipelineOption[]
}>()

const emit = defineEmits<{
  close: []
}>()

const styles = useCssModule()
const items = ref<PipelineTaskGlobalRun[]>([])
const total = ref(0)
const loading = ref(true)
const loadError = ref('')
const page = ref(1)
const pageSize = ref(RUN_DEFAULT_PAGE_SIZE)
const searchInput = ref('')
const search = ref('')
const pipelineId = ref<number | null>(null)
const filters = ref<RunFilters>({ ...EMPTY_RUN_FILTERS })
let requestId = 0

const filtersActive = computed(() => Boolean(searchInput.value || search.value || pipelineId.value || filters.value.status || filters.value.trigger || filters.value.dateFrom || filters.value.dateTo))
const pipelineItems = computed(() => [
  { label: '全部流水线', value: FILTER_ALL },
  ...props.pipelineOptions.map((option) => ({ label: option.name, value: String(option.id) })),
])
const pipelineValue = computed(() => (pipelineId.value ? String(pipelineId.value) : FILTER_ALL))
const statusValue = computed(() => filters.value.status || FILTER_ALL)
const triggerValue = computed(() => filters.value.trigger || FILTER_ALL)
const statusItems = [...RUN_STATUS_FILTER_ITEMS]
const triggerItems = [...TRIGGER_FILTER_ITEMS]

const column = (cls: string) => ({ class: { th: styles[cls], td: styles[cls] } })
const columns: TableColumn<PipelineTaskGlobalRun>[] = [
  { id: 'time', header: '执行时间', meta: column('colTime') },
  { id: 'task', header: '任务 / 流水线', meta: column('colTask') },
  { id: 'status', header: '状态', meta: column('colStatus') },
  { id: 'trigger', header: '触发', meta: column('colTrigger') },
  { id: 'duration', header: '耗时', meta: column('colDuration') },
  { id: 'rows', header: '输出行数', meta: column('colRows') },
  { id: 'impact', header: '入湖变化', meta: column('colImpact') },
  { id: 'error', header: '错误信息', meta: column('colError') },
]

function impactMarksOf(run: PipelineTaskGlobalRun) {
  const view = globalImpactView(run.lake_impact)
  return view.kind === 'changes' ? view.marks : []
}

async function load() {
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  try {
    const result = await tasksApi.listAllPipelineTaskHistories(globalHistoryParams(
      { ...filters.value, search: search.value, pipelineId: pipelineId.value },
      page.value,
      pageSize.value,
    ))
    if (current !== requestId) return
    items.value = Array.isArray(result.items) ? result.items : []
    total.value = result.total || 0
    const pages = totalPages(total.value, pageSize.value)
    if (page.value > pages) page.value = pages
  } catch (caught) {
    if (current !== requestId) return
    items.value = []
    total.value = 0
    loadError.value = errorText(caught, '历史执行记录加载失败')
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch([page, pageSize, search, pipelineId, filters], () => { void load() }, { immediate: true, deep: true })

// 防抖 250ms、先去空白；值没变时不触发，也不重置页码（避免冲掉刚翻的页）
watchDebounced(searchInput, (value) => {
  const next = value.trim()
  if (next === search.value) return
  search.value = next
  page.value = 1
}, { debounce: 250 })

function changePipeline(value: string) {
  pipelineId.value = value === FILTER_ALL ? null : queryId(value)
  page.value = 1
}

function changeFilter(patch: Partial<RunFilters>) {
  filters.value = { ...filters.value, ...patch }
  page.value = 1
}

function resetFilters() {
  searchInput.value = ''
  search.value = ''
  pipelineId.value = null
  filters.value = { ...EMPTY_RUN_FILTERS }
  page.value = 1
}

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <UModal
    :open="true"
    title="历史记录"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #content>
      <header :class="$style.header">
        <UIcon name="i-lucide-history" :class="$style.headIcon" />
        <h2 :class="$style.title">历史记录</h2>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭历史记录弹窗" :class="$style.close" @click="emit('close')" />
      </header>

      <div :class="$style.filters">
        <UFormField label="任务或流水线" :ui="{ label: $style.filterLabel }" :class="$style.searchField">
          <UInput v-model="searchInput" icon="i-lucide-search" placeholder="输入任务名或流水线名" aria-label="搜索历史任务或流水线" class="w-full">
            <template v-if="searchInput" #trailing>
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清除历史搜索" @click="searchInput = ''" />
            </template>
          </UInput>
        </UFormField>
        <UFormField label="关联流水线" :ui="{ label: $style.filterLabel }">
          <USelect :model-value="pipelineValue" :items="pipelineItems" aria-label="历史记录流水线筛选" :class="$style.pipelineSelect" @update:model-value="changePipeline" />
        </UFormField>
        <UFormField label="执行状态" :ui="{ label: $style.filterLabel }">
          <USelect
            :model-value="statusValue"
            :items="statusItems"
            aria-label="全部历史执行状态筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter({ status: runStatusFilterOf(value) })"
          />
        </UFormField>
        <UFormField label="触发方式" :ui="{ label: $style.filterLabel }">
          <USelect
            :model-value="triggerValue"
            :items="triggerItems"
            aria-label="全部历史触发方式筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter({ trigger: triggerFilterOf(value) })"
          />
        </UFormField>
        <UFormField label="开始日期" :ui="{ label: $style.filterLabel }">
          <UInput
            type="date"
            :model-value="filters.dateFrom"
            :max="filters.dateTo || undefined"
            aria-label="全部历史开始日期"
            @update:model-value="(value: string | number) => changeFilter({ dateFrom: String(value ?? '') })"
          />
        </UFormField>
        <UFormField label="结束日期" :ui="{ label: $style.filterLabel }">
          <UInput
            type="date"
            :model-value="filters.dateTo"
            :min="filters.dateFrom || undefined"
            aria-label="全部历史结束日期"
            @update:model-value="(value: string | number) => changeFilter({ dateTo: String(value ?? '') })"
          />
        </UFormField>
        <UButton v-if="filtersActive" label="清除筛选" icon="i-lucide-filter-x" color="neutral" variant="ghost" size="xs" :class="$style.clear" @click="resetFilters" />
      </div>

      <UAlert
        v-if="loadError"
        role="alert"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        orientation="horizontal"
        :title="loadError"
        :actions="[{ label: '重试', color: 'neutral', variant: 'outline', size: 'xs', onClick: load }]"
        :class="$style.alert"
      />

      <div :class="$style.body">
        <ResourceTable
          :columns="columns"
          :data="items"
          :loading="loading"
          :row-key="(run: PipelineTaskGlobalRun) => String(run.id)"
          :pin-actions="false"
          :table-class="$style.table"
        >
          <template #time-cell="{ row }">
            <span :class="$style.number">{{ globalRunTime(row.original) }}</span>
          </template>
          <template #task-cell="{ row }">
            <span :class="$style.taskName" :title="row.original.task_name">{{ row.original.task_name }}</span>
            <span :class="$style.pipelineName" :title="row.original.pipeline_name">{{ row.original.pipeline_name }}</span>
          </template>
          <template #status-cell="{ row }">
            <span :class="$style.status" :data-tone="globalRunMeta(row.original.status).tone">
              <UIcon :name="globalRunMeta(row.original.status).icon" :class="{ 'animate-spin': globalRunMeta(row.original.status).spin }" />
              {{ globalRunMeta(row.original.status).label }}
            </span>
          </template>
          <template #trigger-cell="{ row }">
            {{ triggerLabel(row.original.trigger_type) }}
          </template>
          <template #duration-cell="{ row }">
            <span :class="$style.number">{{ globalDuration(row.original.started_at, row.original.finished_at) }}</span>
          </template>
          <template #rows-cell="{ row }">
            <span :class="$style.number">{{ row.original.rows_out ?? 0 }}</span>
          </template>
          <template #impact-header>
            <span title="相对上一原始快照的行级新增 / 更新 / 删除">入湖变化</span>
          </template>
          <template #impact-cell="{ row }">
            <span v-if="globalImpactView(row.original.lake_impact).kind === 'unrecorded'" :class="$style.dim" title="该次执行没有记录行级入湖变化">未记录</span>
            <span v-else-if="globalImpactView(row.original.lake_impact).kind === 'zero'" :class="$style.dim">无变更</span>
            <span v-else :class="$style.marks">
              <span v-for="mark in impactMarksOf(row.original)" :key="mark.text" :data-tone="mark.tone">{{ mark.text }}</span>
            </span>
          </template>
          <template #error-cell="{ row }">
            <span v-if="row.original.error_message" :class="$style.error" :title="row.original.error_message">{{ row.original.error_message }}</span>
            <span v-else :class="[$style.dim, $style.noError]">—</span>
          </template>

          <template #loading>
            <p :class="$style.state" role="status">
              <UIcon name="i-lucide-loader-circle" class="animate-spin" />
              加载历史记录...
            </p>
          </template>
          <template #empty>
            <p :class="$style.state">{{ filtersActive ? '当前筛选条件下暂无执行记录' : '暂无执行记录' }}</p>
          </template>
        </ResourceTable>
      </div>

      <ResourcePagination
        :shown="items.length"
        :total="total"
        :page="page"
        :items-per-page="pageSize"
        :page-sizes="RUN_PAGE_SIZES"
        :class="$style.pagination"
        @update:page="(value: number) => { page = value }"
        @update:items-per-page="(value: number) => { pageSize = value; page = 1 }"
      />
    </template>
  </UModal>
</template>

<style module>
@import '@/assets/styles/table-baseline.module.css';

.dialog {
  width: min(96vw, 1152px);
  max-width: none;
  min-height: min(520px, 88vh);
  max-height: min(760px, 88vh);
}

.header {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  padding: 16px 56px 16px 20px;
  border-bottom: 1px solid var(--border);
}

.headIcon {
  width: 18px;
  height: 18px;
  flex: none;
  color: var(--status-success);
}

.title {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-lg);
  font-weight: 600;
}

.close {
  position: absolute;
  top: 50%;
  right: 16px;
  transform: translateY(-50%);
}

.filters {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
}

.filterLabel {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 400;
}

.searchField {
  min-width: 210px;
  flex: 1;
}

.pipelineSelect {
  width: 180px;
}

.select {
  min-width: 112px;
}

.clear:hover {
  color: var(--status-error);
}

.alert {
  flex: none;
  margin: 12px 20px 0;
  width: auto;
}

.body {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  padding: 12px 20px;
  overflow: auto;
}

/* 默认居中对齐，行不能点；宽度不够时横向滚动 */
.table {
  --table-min-width: 920px;

  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

.table :global([data-slot='tbody'] > tr) { cursor: default; }

.table :global([data-slot='th']),
.table :global([data-slot='td']) {
  text-align: center;
}

.colTime { width: 160px; }
.colTask { width: 190px; }
.colStatus { width: 96px; }
.colTrigger { width: 72px; }
.colDuration { width: 86px; text-align: right !important; }
.colRows { width: 84px; text-align: right !important; }
.colImpact { width: 110px; }
.colError { width: auto; text-align: left !important; }

.number {
  font-variant-numeric: tabular-nums;
}

.taskName,
.pipelineName {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.taskName {
  color: var(--text-primary);
  font-weight: 500;
}

.pipelineName {
  margin-top: 2px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.status {
  --run-tone: var(--text-muted);

  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--run-tone) 12%, transparent);
  color: var(--run-tone);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.status[data-tone='info'] { --run-tone: var(--status-info); }
.status[data-tone='success'] { --run-tone: var(--status-success); }
.status[data-tone='error'] { --run-tone: var(--status-error); }
.status[data-tone='warning'] { --run-tone: var(--status-warning); }

.status :global(svg) {
  width: 12px;
  height: 12px;
}

.dim {
  color: var(--text-dim);
}

.noError {
  display: block;
  text-align: center;
}

.marks {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-variant-numeric: tabular-nums;
}

.marks [data-tone='success'] { color: var(--status-success); }
.marks [data-tone='warning'] { color: var(--status-warning); }
.marks [data-tone='error'] { color: var(--status-error); }

.error {
  display: block;
  overflow: hidden;
  color: var(--status-error);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.state {
  display: flex;
  min-height: 192px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 0;
  color: var(--text-dim);
  font-size: var(--fs-base);
}

.pagination {
  flex: none;
  border-top: 1px solid var(--border);
}
</style>
