<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ResourcePagination } from '@/components'
import * as tasksApi from '@/http/data-integration/pipeline-tasks'
import type { PipelineTask, PipelineTaskRun, PipelineTaskRunAudit } from '@/interfaces/data-integration/model'
import { errorText } from '../../../../structured/field-contract'
import {
  EMPTY_RUN_FILTERS,
  RUN_DEFAULT_PAGE_SIZE,
  RUN_PAGE_SIZES,
  RUN_STATUS_FILTER_ITEMS,
  TRIGGER_FILTER_ITEMS,
  drawerRunMeta,
  hasRunFilters,
  impactMarks,
  isRunSkipped,
  rangeText,
  runFromAudit,
  runHistoryParams,
  runRowsTail,
  runStatusFilterOf,
  runTime,
  totalPages,
  triggerFilterOf,
  triggerLabel,
  withLinkedRun,
  type RunFilters,
} from '../../history-model'
import { FILTER_ALL } from '../../task-model'
import RunAudit from '../run-audit/index.vue'

/**
 * 任务执行记录：按状态、触发方式、日期（上海时区自然日）筛选，服务端分页；点一条展开审计明细，首次展开才取，结果缓存。
 * 筛选或页码变化时收起全部展开项（缓存保留）；页码超出时拉回最后一页。
 * initialRunId（收件箱深链）：立即取那次执行的审计明细，不在当前页时插到最前面并展开。点遮罩或 Esc 关闭（照参考）。
 */
defineOptions({ name: 'TaskHistoryDrawer' })

const props = defineProps<{
  task: PipelineTask
  initialRunId: number | null
}>()

const emit = defineEmits<{
  close: []
}>()

type AuditState = PipelineTaskRunAudit | 'loading' | 'error'

const items = ref<PipelineTaskRun[]>([])
const total = ref(0)
const loading = ref(true)
const loadError = ref('')
const page = ref(1)
const pageSize = ref(RUN_DEFAULT_PAGE_SIZE)
const filters = ref<RunFilters>({ ...EMPTY_RUN_FILTERS })
const expanded = reactive(new Set<number>())
const audits = reactive(new Map<number, AuditState>())
const linkedRun = ref<PipelineTaskRun | null>(null)
let requestId = 0
let alive = true

const filtersActive = computed(() => hasRunFilters(filters.value))
const visibleItems = computed(() => withLinkedRun(items.value, linkedRun.value))
const range = computed(() => rangeText(page.value, pageSize.value, total.value))
const statusValue = computed(() => filters.value.status || FILTER_ALL)
const triggerValue = computed(() => filters.value.trigger || FILTER_ALL)
const statusItems = [...RUN_STATUS_FILTER_ITEMS]
const triggerItems = [...TRIGGER_FILTER_ITEMS]

async function load() {
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  try {
    const result = await tasksApi.listPipelineTaskHistories(props.task.id, runHistoryParams(filters.value, page.value, pageSize.value))
    if (current !== requestId) return
    items.value = Array.isArray(result.items) ? result.items : []
    total.value = result.total || 0
    const pages = totalPages(total.value, pageSize.value)
    if (page.value > pages) page.value = pages
  } catch (caught) {
    if (current !== requestId) return
    items.value = []
    total.value = 0
    loadError.value = errorText(caught, '执行记录加载失败')
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch([page, pageSize, filters], () => {
  expanded.clear()
  void load()
}, { immediate: true, deep: true })

function fetchAudit(runId: number) {
  audits.set(runId, 'loading')
  return tasksApi.getPipelineTaskRunAudit(props.task.id, runId)
}

watch(() => props.initialRunId, (runId) => {
  linkedRun.value = null
  if (!runId) return
  fetchAudit(runId)
    .then((audit) => {
      if (!alive) return
      audits.set(runId, audit)
      linkedRun.value = runFromAudit(audit)
      expanded.add(runId)
    })
    .catch(() => {
      if (!alive) return
      audits.set(runId, 'error')
      expanded.add(runId)
    })
}, { immediate: true })

function toggle(runId: number) {
  if (expanded.has(runId)) {
    expanded.delete(runId)
    return
  }
  expanded.add(runId)
  if (audits.has(runId)) return
  fetchAudit(runId)
    .then((audit) => { if (alive) audits.set(runId, audit) })
    .catch(() => { if (alive) audits.set(runId, 'error') })
}

function auditOf(runId: number): PipelineTaskRunAudit | null {
  const state = audits.get(runId)
  return state && state !== 'loading' && state !== 'error' ? state : null
}

function changeFilter(patch: Partial<RunFilters>) {
  filters.value = { ...filters.value, ...patch }
  page.value = 1
}

function resetFilters() {
  filters.value = { ...EMPTY_RUN_FILTERS }
  page.value = 1
}

onBeforeUnmount(() => {
  alive = false
  requestId += 1
})
</script>

<template>
  <USlideover
    :open="true"
    title="执行记录"
    :description="`${task.name} · 流水线「${task.pipeline_name}」`"
    :ui="{ content: $style.drawer }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #content>
      <header :class="$style.header">
        <div :class="$style.titleRow">
          <h2 :class="$style.title">执行记录</h2>
          <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭执行记录" @click="emit('close')" />
        </div>
        <p :class="$style.description">{{ task.name }} · 流水线「{{ task.pipeline_name }}」</p>
      </header>

      <div :class="$style.filters">
        <UFormField label="执行状态" :ui="{ label: $style.filterLabel }">
          <USelect
            :model-value="statusValue"
            :items="statusItems"
            aria-label="执行状态筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter({ status: runStatusFilterOf(value) })"
          />
        </UFormField>
        <UFormField label="触发方式" :ui="{ label: $style.filterLabel }">
          <USelect
            :model-value="triggerValue"
            :items="triggerItems"
            aria-label="触发方式筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter({ trigger: triggerFilterOf(value) })"
          />
        </UFormField>
        <UFormField label="开始日期" :ui="{ label: $style.filterLabel }">
          <UInput
            type="date"
            :model-value="filters.dateFrom"
            :max="filters.dateTo || undefined"
            aria-label="执行记录开始日期"
            @update:model-value="(value: string | number) => changeFilter({ dateFrom: String(value ?? '') })"
          />
        </UFormField>
        <UFormField label="结束日期" :ui="{ label: $style.filterLabel }">
          <UInput
            type="date"
            :model-value="filters.dateTo"
            :min="filters.dateFrom || undefined"
            aria-label="执行记录结束日期"
            @update:model-value="(value: string | number) => changeFilter({ dateTo: String(value ?? '') })"
          />
        </UFormField>
        <UButton v-if="filtersActive" label="清除筛选" icon="i-lucide-filter-x" color="neutral" variant="ghost" size="xs" :class="$style.clear" @click="resetFilters" />
        <span :class="$style.range">{{ range }}</span>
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
        <p v-if="loading" :class="$style.state" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />
          加载中...
        </p>
        <p v-else-if="!visibleItems.length" :class="$style.state">{{ filtersActive ? '当前筛选条件下暂无执行记录' : '暂无执行记录' }}</p>
        <ul v-else :class="$style.list">
          <li v-for="run in visibleItems" :key="run.id" :class="$style.item">
            <button type="button" :class="$style.row" :aria-expanded="expanded.has(run.id)" @click="toggle(run.id)">
              <span :class="$style.rowMain">
                <span :class="$style.rowHead">
                  <span :class="$style.status" :data-tone="drawerRunMeta(run.status).tone">
                    <UIcon :name="drawerRunMeta(run.status).icon" :class="{ 'animate-spin': drawerRunMeta(run.status).spin }" />
                    {{ drawerRunMeta(run.status).label }}
                  </span>
                  <span :class="$style.trigger">{{ triggerLabel(run.trigger_type) }}</span>
                  <span v-if="isRunSkipped(run)" :class="$style.skipped" title="流水线输出 0 行，空输出保护已跳过入库">
                    <UIcon name="i-lucide-shield-check" />已跳过入库
                  </span>
                  <span v-if="impactMarks(run.lake_impact).length" :class="$style.marks">
                    <span v-for="mark in impactMarks(run.lake_impact)" :key="mark.text" :data-tone="mark.tone">{{ mark.text }}</span>
                  </span>
                </span>
                <span :class="$style.rowMeta">
                  <UIcon name="i-lucide-clock" />
                  {{ runTime(run.started_at) }}
                  <span v-if="runRowsTail(run)" :class="$style.dim">{{ runRowsTail(run) }}</span>
                </span>
              </span>
              <UIcon :name="expanded.has(run.id) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :class="$style.chevron" />
            </button>

            <div v-if="expanded.has(run.id)" :class="$style.detail">
              <p v-if="audits.get(run.id) === 'error'" :class="$style.detailState" data-tone="error">审计明细加载失败</p>
              <RunAudit v-else-if="auditOf(run.id)" :audit="auditOf(run.id)!" :run="run" />
              <p v-else :class="$style.detailState">
                <UIcon name="i-lucide-loader-circle" class="animate-spin" />
                加载审计明细...
              </p>
            </div>
          </li>
        </ul>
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
  </USlideover>
</template>

<style module>
.drawer {
  display: flex;
  width: min(100vw, 768px);
  max-width: none;
  flex-direction: column;
}

.header {
  flex: none;
  padding: 14px 20px 12px;
  border-bottom: 1px solid var(--border);
}

.titleRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.title {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-md);
  font-weight: 600;
}

.description {
  margin: 2px 0 0;
  color: var(--text-dim);
  font-size: var(--fs-sm);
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

.select {
  min-width: 112px;
}

.clear:hover {
  color: var(--status-error);
}

.range {
  margin-left: auto;
  padding-bottom: 6px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.alert {
  flex: none;
  margin: 12px 20px 0;
  width: auto;
}

.body {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  padding: 80px 0;
  color: var(--text-dim);
  font-size: var(--fs-base);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.item {
  padding: 12px 20px;
}

.item + .item {
  border-top: 1px solid var(--border);
}

.row {
  display: flex;
  width: 100%;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.row:focus-visible {
  border-radius: var(--radius-sm);
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.rowMain {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.rowHead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.status {
  --run-tone: var(--text-muted);

  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--run-tone) 12%, transparent);
  color: var(--run-tone);
  font-size: var(--fs-sm);
}

.status[data-tone='info'] { --run-tone: var(--status-info); }
.status[data-tone='success'] { --run-tone: var(--status-success); }
.status[data-tone='error'] { --run-tone: var(--status-error); }
.status[data-tone='warning'] { --run-tone: var(--status-warning); }

.status :global(svg) {
  width: 13px;
  height: 13px;
}

.trigger {
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.skipped {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--status-warning) 12%, transparent);
  color: var(--status-warning);
  font-size: var(--fs-xs);
}

.skipped :global(svg) {
  width: 9px;
  height: 9px;
}

.marks {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.marks [data-tone='success'] { color: var(--status-success); }
.marks [data-tone='warning'] { color: var(--status-warning); }
.marks [data-tone='error'] { color: var(--status-error); }

.rowMeta {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}

.rowMeta :global(svg) {
  width: 11px;
  height: 11px;
}

.dim {
  color: var(--text-dim);
}

.chevron {
  width: 14px;
  height: 14px;
  flex: none;
  margin-top: 4px;
  color: var(--text-dim);
}

.detail {
  margin-top: 12px;
}

.detailState {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  padding: 24px 0;
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.detailState[data-tone='error'] {
  color: var(--status-error);
}

.pagination {
  flex: none;
  border-top: 1px solid var(--border);
}
</style>
