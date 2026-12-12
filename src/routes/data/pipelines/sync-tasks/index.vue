<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { useDocumentVisibility, watchDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, reactive, ref, useCssModule, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ResourcePagination, ResourceTable } from '@/components'
import * as tasksApi from '@/http/data-integration/pipeline-tasks'
import type { PipelineTask, PipelineTaskPipelineOption, PipelineTaskStats } from '@/interfaces/data-integration/model'
import FlowStrip from '../../components/flow-strip/index.vue'
import KpiGrid from '../../components/kpi-grid/index.vue'
import { alertClose } from '../../structured/components/curated-view/curated-model'
import { errorText } from '../../structured/field-contract'
import { usePipelineToast } from '../use-pipeline-toast'
import GlobalHistoryModal from './components/global-history-modal/index.vue'
import HistoryDrawer from './components/history-drawer/index.vue'
import ImpactCell from './components/impact-cell/index.vue'
import StatusPanel from './components/status-panel/index.vue'
import TaskFormModal from './components/task-form-modal/index.vue'
import {
  DEEP_LINK_FAILED_TEXT,
  EMPTY_TASK_FILTERS,
  FILTER_ALL,
  QUICK_TABS,
  TASK_DEFAULT_PAGE_SIZE,
  TASK_LOAD_FAILED_TEXT,
  TASK_PAGE_SIZES,
  TASK_POOL_ROUTE,
  TRIGGER_RELOAD_DELAY,
  backfillBlockedText,
  backfillDescription,
  backfillTitle,
  deleteFailureText,
  deleteTaskDescription,
  formatTaskTime,
  hasActiveTasks,
  hasTaskFilters,
  incrementalTitle,
  isPipelineGone,
  lakeResultCell,
  pipelineDisplayName,
  pipelineFilterItems,
  pipelineHint,
  pipelineLink,
  queryId,
  quickTabOf,
  refreshIndicator,
  refreshIntervalMs,
  runStateBadge,
  scheduleCell,
  taskKpis,
  taskListParams,
  toggleFailureText,
  toggleText,
  toggleTitle,
  triggerBlockedReason,
  triggerTitle,
  withPipelineIdQuery,
  withoutQueryKeys,
  writeModeLabel,
  writeModeMeta,
  writeModeTitle,
  type ImpactView,
  type TaskFilters,
  type WriteModeTone,
} from './task-model'

/**
 * 数据任务池：流程条 + 历史记录 / 新建任务 → 5 张 KPI → 任务表格（筛选、行操作、分页）+ 宽屏右侧栏（状态分布、近 7 日、最近执行）。
 * 列表与统计一起刷新：有执行中任务 10 秒、否则 30 秒，页面隐藏时暂停、恢复可见立即刷新一次；首次加载后不再显示表格加载态。
 * 地址参数：?pipeline= 只在进入时读一次，打开新建并预选流水线后删掉；?pipeline_id= 是流水线筛选初值，下拉变化时写回；
 * ?task_id=&run_id= 打开该任务的执行记录并定位那次执行，关闭抽屉后删掉。页面没有标题（照参考）。
 */
defineOptions({ name: 'DataPipelineTasksPage' })

const route = useRoute()
const router = useRouter()
const styles = useCssModule()
const toast = usePipelineToast()
const visibility = useDocumentVisibility()

const tasks = ref<PipelineTask[]>([])
const total = ref(0)
const stats = ref<PipelineTaskStats | null>(null)
const loading = ref(true)
const refreshing = ref(false)
const page = ref(1)
const pageSize = ref(TASK_DEFAULT_PAGE_SIZE)
const searchInput = ref('')
const filters = ref<TaskFilters>({ ...EMPTY_TASK_FILTERS, pipelineId: queryId(route.query.pipeline_id) })
const pipelineOptions = ref<PipelineTaskPipelineOption[]>([])
const actionError = ref('')
let requestId = 0

/** 新建 / 编辑弹窗：task 为空是新建，presetPipelineId 是 ?pipeline= 带来的预选。 */
const formState = ref<{ task: PipelineTask | null; presetPipelineId: number | null } | null>(null)
const globalHistoryOpen = ref(false)
const historyTask = ref<PipelineTask | null>(null)
const historyRunId = ref<number | null>(null)
const triggeringIds = reactive(new Set<number>())
const togglingIds = reactive(new Set<number>())
const deleteTarget = ref<PipelineTask | null>(null)
const deleting = ref(false)
const backfillTarget = ref<PipelineTask | null>(null)

const kpis = computed(() => taskKpis(stats.value))
const active = computed(() => hasActiveTasks(tasks.value))
const filtersActive = computed(() => hasTaskFilters(filters.value))
const indicator = computed(() => refreshIndicator(refreshing.value, active.value))
const showPagination = computed(() => !loading.value && total.value > 0)
const tabValue = computed(() => filters.value.tab || 'all')
const tabItems = [...QUICK_TABS]
const pipelineItems = computed(() => pipelineFilterItems(pipelineOptions.value))
const pipelineValue = computed(() => (filters.value.pipelineId ? String(filters.value.pipelineId) : FILTER_ALL))

const tipUi = { content: styles.tipContent, text: styles.tipText }

const column = (cls: string) => ({ class: { th: styles[cls], td: styles[cls] } })
const columns: TableColumn<PipelineTask>[] = [
  { id: 'name', header: '任务名称', meta: column('colName') },
  { id: 'status', header: '运行状态', meta: column('colStatus') },
  { id: 'enabled', header: '启停', meta: column('colEnabled') },
  { id: 'pipeline', header: '关联流水线', meta: column('colPipeline') },
  { id: 'lastRun', header: '最近执行', meta: column('colLastRun') },
  { id: 'lake', header: '入湖结果', meta: column('colLake') },
  { id: 'schedule', header: '调度', meta: column('colSchedule') },
  { id: 'writeMode', header: '入库策略', meta: column('colWriteMode') },
  { id: 'actions', header: '操作', meta: column('colActions') },
]

const WRITE_MODE_BADGE: Record<WriteModeTone, 'success' | 'info' | 'neutral' | 'warning'> = {
  success: 'success',
  info: 'info',
  violet: 'neutral',
  warning: 'warning',
}

function writeModeTone(mode: string): WriteModeTone | null {
  return writeModeMeta(mode)?.tone ?? null
}

/** 入湖结果第二行：只有「产出 N 行」分支才有。 */
function impactOf(task: PipelineTask): ImpactView | null {
  const cell = lakeResultCell(task)
  return cell.kind === 'rows' ? cell.impact : null
}

// ===== 列表与统计 =====
async function load() {
  const current = ++requestId
  refreshing.value = true
  try {
    const [result, nextStats] = await Promise.all([
      tasksApi.listPipelineTasks(taskListParams(filters.value, page.value, pageSize.value)),
      tasksApi.getPipelineTaskStats(),
    ])
    if (current !== requestId) return
    tasks.value = Array.isArray(result.items) ? result.items : []
    total.value = result.total || 0
    stats.value = nextStats
    // 当前页被删空时退回上一页（与流水线页一致）
    if (page.value > 1 && !tasks.value.length && total.value > 0) page.value -= 1
  } catch {
    if (current !== requestId) return
    actionError.value = TASK_LOAD_FAILED_TEXT
  } finally {
    if (current === requestId) {
      loading.value = false
      refreshing.value = false
    }
  }
}

watch([page, pageSize, filters], () => { void load() }, { immediate: true, deep: true })

/** 流水线筛选候选不跟随轮询：进入时取一次，之后每次打开新建 / 编辑弹窗再取；失败只记日志。 */
async function loadPipelineOptions() {
  try {
    const result = await tasksApi.listPipelineTaskOptions()
    pipelineOptions.value = Array.isArray(result.items) ? result.items : []
  } catch (caught) {
    console.error('加载流水线筛选候选失败', caught)
  }
}

void loadPipelineOptions()
watch(() => formState.value !== null, (open) => { if (open) void loadPipelineOptions() })

// ===== 自动刷新：有执行中任务 10 秒，否则 30 秒；页面隐藏时暂停，恢复可见立即刷新 =====
let refreshTimer: ReturnType<typeof setInterval> | undefined

function stopRefresh() {
  if (refreshTimer !== undefined) clearInterval(refreshTimer)
  refreshTimer = undefined
}

function startRefresh() {
  stopRefresh()
  if (visibility.value === 'hidden') return
  refreshTimer = setInterval(() => { void load() }, refreshIntervalMs(active.value))
}

watch(active, startRefresh, { immediate: true })
watch(visibility, (state) => {
  if (state === 'hidden') {
    stopRefresh()
    return
  }
  void load()
  startRefresh()
})

// ===== 筛选 =====
// 搜索防抖 250ms，到时间回到第 1 页；清除按钮立即生效
watchDebounced(searchInput, (value) => {
  if (value === filters.value.search) return
  filters.value = { ...filters.value, search: value }
  page.value = 1
}, { debounce: 250 })

function clearSearch() {
  searchInput.value = ''
  if (!filters.value.search) return
  filters.value = { ...filters.value, search: '' }
  page.value = 1
}

function changeTab(value: string | number) {
  filters.value = { ...filters.value, tab: quickTabOf(value) }
  page.value = 1
}

function changePipeline(value: string) {
  const pipelineId = value === FILTER_ALL ? null : queryId(value)
  filters.value = { ...filters.value, pipelineId }
  page.value = 1
  if (route.name === TASK_POOL_ROUTE) void router.replace({ query: withPipelineIdQuery(route.query, pipelineId) })
}

function clearFilters() {
  searchInput.value = ''
  filters.value = { ...EMPTY_TASK_FILTERS }
  page.value = 1
  if (route.name === TASK_POOL_ROUTE && route.query.pipeline_id !== undefined) void router.replace({ query: withPipelineIdQuery(route.query, null) })
}

// ===== 地址参数：?pipeline= 预选新建、?task_id=&run_id= 深链执行记录 =====
const presetRaw = route.query.pipeline
if (presetRaw) {
  formState.value = { task: null, presetPipelineId: queryId(presetRaw) }
  void router.replace({ query: withoutQueryKeys(route.query, ['pipeline']) })
}

let deepLinkToken = 0
watch(() => [route.query.task_id, route.query.run_id] as const, ([taskRaw, runRaw]) => {
  if (route.name !== TASK_POOL_ROUTE) return
  const taskId = queryId(taskRaw)
  if (!taskId) return
  const token = ++deepLinkToken
  tasksApi.getPipelineTask(taskId)
    .then((task) => {
      if (token !== deepLinkToken) return
      historyTask.value = task
      historyRunId.value = queryId(runRaw)
    })
    .catch((caught: unknown) => {
      if (token === deepLinkToken) actionError.value = errorText(caught, DEEP_LINK_FAILED_TEXT)
    })
}, { immediate: true })

function openHistory(task: PipelineTask) {
  historyTask.value = task
  historyRunId.value = null
}

function closeHistory() {
  historyTask.value = null
  historyRunId.value = null
  if (route.name === TASK_POOL_ROUTE && (route.query.task_id !== undefined || route.query.run_id !== undefined)) {
    void router.replace({ query: withoutQueryKeys(route.query, ['task_id', 'run_id']) })
  }
}

// ===== 新建 / 编辑 =====
function openCreate() {
  formState.value = { task: null, presetPipelineId: null }
}

function openEdit(task: PipelineTask) {
  formState.value = { task, presetPipelineId: null }
}

function onFormSaved() {
  formState.value = null
  void load()
}

// ===== 启停 =====
async function toggleTask(task: PipelineTask) {
  if (togglingIds.has(task.id)) return
  togglingIds.add(task.id)
  try {
    await tasksApi.togglePipelineTask(task.id, !task.enabled)
    void load()
  } catch (caught) {
    actionError.value = toggleFailureText(task.name, caught)
  } finally {
    togglingIds.delete(task.id)
  }
}

// ===== 立即执行 / 全量回填 =====
const reloadTimers = new Set<ReturnType<typeof setTimeout>>()

function reloadLater() {
  const timer = setTimeout(() => {
    reloadTimers.delete(timer)
    void load()
  }, TRIGGER_RELOAD_DELAY)
  reloadTimers.add(timer)
}

async function triggerTask(task: PipelineTask, fullRefresh: boolean) {
  if (task.status === 'running') return
  triggeringIds.add(task.id)
  actionError.value = ''
  try {
    await tasksApi.triggerPipelineTask(task.id, fullRefresh)
    reloadLater()
  } catch (caught) {
    actionError.value = errorText(caught, fullRefresh ? '全量回填触发失败' : '触发失败')
  } finally {
    triggeringIds.delete(task.id)
  }
}

/** 确认框打开期间轮询可能已改变任务状态：按 ID 从最新列表重取，再判断一次能否回填。 */
function confirmBackfill() {
  const snapshot = backfillTarget.value
  backfillTarget.value = null
  if (!snapshot) return
  const latest = tasks.value.find((task) => task.id === snapshot.id)
  if (!latest || triggerBlockedReason(latest) || triggeringIds.has(snapshot.id)) {
    actionError.value = backfillBlockedText(snapshot.name)
    void load()
    return
  }
  void triggerTask(latest, true)
}

// ===== 删除 =====
function cancelDelete() {
  if (!deleting.value) deleteTarget.value = null
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    await tasksApi.deletePipelineTask(target.id)
    toast.success(`任务「${target.name}」已删除`, '流水线本身与已入湖数据不受影响')
    deleteTarget.value = null
    void load()
  } catch (caught) {
    deleteTarget.value = null
    actionError.value = deleteFailureText(target.name, caught)
  } finally {
    deleting.value = false
  }
}

function goPipeline(task: PipelineTask) {
  if (isPipelineGone(task)) return
  void router.push(pipelineLink(task))
}

onBeforeUnmount(() => {
  requestId += 1
  deepLinkToken += 1
  stopRefresh()
  for (const timer of reloadTimers) clearTimeout(timer)
  reloadTimers.clear()
})
</script>

<template>
  <main :class="$style.page">
    <section :class="$style.flowCard">
      <FlowStrip current="tasks" />
      <div :class="$style.headActions">
        <UButton label="历史记录" icon="i-lucide-history" color="success" variant="outline" @click="globalHistoryOpen = true" />
        <UButton label="新建任务" icon="i-lucide-plus" color="success" @click="openCreate" />
      </div>
    </section>

    <KpiGrid :cards="kpis" label="数据任务概况" />

    <div :class="$style.main">
      <div :class="$style.grid">
        <UCard :ui="{ root: $style.card, header: $style.head, body: $style.body, footer: $style.footer }">
          <template #header>
            <div :class="$style.toolbar">
              <UTabs
                :model-value="tabValue"
                :items="tabItems"
                :content="false"
                variant="pill"
                color="primary"
                size="sm"
                aria-label="按运行状态快捷筛选"
                :ui="{ root: $style.tabs }"
                @update:model-value="changeTab"
              />
              <UInput v-model="searchInput" icon="i-lucide-search" placeholder="搜索任务名或流水线" aria-label="搜索任务名或流水线" :class="$style.search">
                <template v-if="searchInput" #trailing>
                  <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清除任务搜索" @click="clearSearch" />
                </template>
              </UInput>
              <USelect
                :model-value="pipelineValue"
                :items="pipelineItems"
                aria-label="按数据流水线筛选任务"
                title="按数据流水线筛选任务"
                :class="$style.pipelineSelect"
                @update:model-value="changePipeline"
              />
              <UButton v-if="filtersActive" label="清除筛选" icon="i-lucide-x" color="error" variant="ghost" size="xs" @click="clearFilters" />
              <div :class="$style.refresh">
                <span :class="$style.indicator" role="status">
                  <span :class="$style.indicatorDot" :data-refreshing="refreshing || undefined" aria-hidden="true" />
                  {{ indicator }}
                </span>
                <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="xs" :disabled="refreshing" :ui="{ leadingIcon: refreshing ? 'animate-spin' : '' }" @click="load" />
              </div>
            </div>

            <UAlert
              v-if="actionError"
              role="alert"
              color="error"
              variant="subtle"
              icon="i-lucide-circle-alert"
              orientation="horizontal"
              :title="actionError"
              :close="alertClose('关闭错误提示')"
              @update:open="actionError = ''"
            />
          </template>

          <ResourceTable
            :columns="columns"
            :data="tasks"
            :loading="loading"
            :row-key="(task: PipelineTask) => String(task.id)"
            :table-class="$style.table"
          >
            <template #name-cell="{ row }">
              <span :class="$style.name" :title="row.original.name">{{ row.original.name }}</span>
            </template>

            <template #status-cell="{ row }">
              <UBadge :label="runStateBadge(row.original).label" :color="runStateBadge(row.original).color" variant="soft" size="xs" />
            </template>

            <template #enabled-cell="{ row }">
              <UTooltip :text="toggleTitle(row.original.enabled, togglingIds.has(row.original.id))">
                <USwitch
                  :model-value="row.original.enabled"
                  :label="toggleText(row.original.enabled, togglingIds.has(row.original.id))"
                  :loading="togglingIds.has(row.original.id)"
                  :disabled="togglingIds.has(row.original.id)"
                  color="success"
                  size="sm"
                  :aria-label="`${row.original.name} 的启用状态`"
                  :ui="{ root: $style.switchRoot, label: row.original.enabled ? $style.switchLabelOn : $style.switchLabel }"
                  @update:model-value="toggleTask(row.original)"
                />
              </UTooltip>
            </template>

            <template #pipeline-cell="{ row }">
              <div :class="$style.pipelineCell">
                <button
                  type="button"
                  :class="$style.pipelineLink"
                  :data-gone="isPipelineGone(row.original) || undefined"
                  :title="isPipelineGone(row.original) ? '流水线已删除' : '前往数据流水线管理页'"
                  @click="goPipeline(row.original)"
                >
                  <UIcon name="i-lucide-git-branch" :class="$style.pipelineIcon" />
                  <span :class="$style.ellipsis" :title="pipelineDisplayName(row.original)">{{ pipelineDisplayName(row.original) }}</span>
                  <span v-if="row.original.pipeline_version" :class="$style.version">v{{ row.original.pipeline_version }}</span>
                  <UIcon v-if="!isPipelineGone(row.original)" name="i-lucide-external-link" :class="$style.externalIcon" />
                </button>
                <span v-if="pipelineHint(row.original)" :class="$style.pipelineHint">
                  <UIcon name="i-lucide-circle-alert" />
                  {{ pipelineHint(row.original) }}
                </span>
              </div>
            </template>

            <template #lastRun-cell="{ row }">
              <span v-if="row.original.last_run_at" :class="$style.time">{{ formatTaskTime(row.original.last_run_at) }}</span>
              <span v-else :class="$style.dim">尚未执行</span>
            </template>

            <template #lake-cell="{ row }">
              <span
                v-if="lakeResultCell(row.original).kind === 'error'"
                :class="$style.lakeError"
                :title="row.original.last_error"
                :aria-label="`入湖失败：${row.original.last_error}`"
              >{{ row.original.last_error }}</span>
              <div v-else :class="$style.lakeRows">
                <span :class="$style.rowsText">产出 {{ row.original.last_rows ?? 0 }} 行</span>
                <ImpactCell v-if="impactOf(row.original)" :view="impactOf(row.original)!" />
              </div>
            </template>

            <template #schedule-cell="{ row }">
              <div :class="$style.schedule">
                <span :class="$style.schedulePrimary" :data-tone="scheduleCell(row.original).primaryTone">{{ scheduleCell(row.original).primary }}</span>
                <span
                  :class="$style.scheduleSecondary"
                  :data-mono="scheduleCell(row.original).mono || undefined"
                  :title="scheduleCell(row.original).title || undefined"
                >{{ scheduleCell(row.original).secondary }}</span>
              </div>
            </template>

            <template #writeMode-cell="{ row }">
              <div :class="$style.writeMode">
                <UBadge
                  :color="WRITE_MODE_BADGE[writeModeTone(row.original.write_mode) ?? 'info']"
                  variant="soft"
                  size="xs"
                  :title="writeModeTitle(row.original)"
                  :class="{ [$style.violet]: writeModeTone(row.original.write_mode) === 'violet' }"
                  :data-write-mode="row.original.write_mode"
                >
                  {{ writeModeLabel(row.original.write_mode) }}
                  <UIcon v-if="row.original.skip_empty" name="i-lucide-shield-check" :class="$style.shield" aria-hidden="true" />
                </UBadge>
                <UBadge
                  v-if="row.original.cursor_column"
                  label="增量"
                  icon="i-lucide-waves"
                  color="info"
                  variant="outline"
                  size="xs"
                  :title="incrementalTitle(row.original)"
                />
              </div>
            </template>

            <template #actions-cell="{ row }">
              <div :class="$style.rowActions" :aria-label="`任务 ${row.original.name} 的操作`">
                <UTooltip :text="triggerTitle(row.original)" :ui="tipUi">
                  <span :class="$style.actionWrap">
                    <UButton
                      icon="i-lucide-rotate-cw"
                      color="neutral"
                      variant="ghost"
                      square
                      size="sm"
                      :class="$style.actionButton"
                      data-accent="primary"
                      :disabled="Boolean(triggerBlockedReason(row.original)) || triggeringIds.has(row.original.id)"
                      :aria-label="triggerTitle(row.original)"
                      :ui="{ leadingIcon: triggeringIds.has(row.original.id) ? 'animate-spin' : '' }"
                      @click="triggerTask(row.original, false)"
                    />
                  </span>
                </UTooltip>
                <UTooltip v-if="row.original.cursor_column" :text="backfillTitle(row.original)" :ui="tipUi">
                  <span :class="$style.actionWrap">
                    <UButton
                      icon="i-lucide-database-backup"
                      color="neutral"
                      variant="ghost"
                      square
                      size="sm"
                      :class="$style.actionButton"
                      data-accent="info"
                      :disabled="Boolean(triggerBlockedReason(row.original)) || triggeringIds.has(row.original.id)"
                      :aria-label="backfillTitle(row.original)"
                      @click="backfillTarget = row.original"
                    />
                  </span>
                </UTooltip>
                <UTooltip text="执行记录">
                  <UButton icon="i-lucide-history" color="neutral" variant="ghost" square size="sm" :class="$style.actionButton" aria-label="执行记录" @click="openHistory(row.original)" />
                </UTooltip>
                <UTooltip text="编辑">
                  <UButton icon="i-lucide-pencil" color="neutral" variant="ghost" square size="sm" :class="$style.actionButton" aria-label="编辑" @click="openEdit(row.original)" />
                </UTooltip>
                <UTooltip text="删除">
                  <UButton icon="i-lucide-trash-2" color="neutral" variant="ghost" square size="sm" :class="$style.actionButton" data-accent="error" aria-label="删除" @click="deleteTarget = row.original" />
                </UTooltip>
              </div>
            </template>

            <template #loading>
              <p :class="$style.loadingText" role="status">
                <UIcon name="i-lucide-loader-circle" class="animate-spin" />
                加载任务...
              </p>
            </template>

            <template #empty>
              <UEmpty v-if="filtersActive" variant="naked" icon="i-lucide-repeat" title="没有匹配的任务">
                <template #actions>
                  <UButton label="清除筛选" icon="i-lucide-x" color="primary" variant="soft" @click="clearFilters" />
                </template>
              </UEmpty>
              <UEmpty v-else variant="naked" icon="i-lucide-repeat" title="暂无调度任务">
                <template #actions>
                  <UButton label="新建第一个任务" icon="i-lucide-plus" color="success" @click="openCreate" />
                </template>
              </UEmpty>
            </template>
          </ResourceTable>

          <template v-if="showPagination" #footer>
            <ResourcePagination
              :shown="tasks.length"
              :total="total"
              :page="page"
              :items-per-page="pageSize"
              :page-sizes="TASK_PAGE_SIZES"
              @update:page="(value: number) => { page = value }"
              @update:items-per-page="(value: number) => { pageSize = value; page = 1 }"
            />
          </template>
        </UCard>

        <aside :class="$style.aside" aria-label="任务运行概览">
          <StatusPanel :stats="stats" />
        </aside>
      </div>
    </div>

    <TaskFormModal
      v-if="formState"
      :task="formState.task"
      :preset-pipeline-id="formState.presetPipelineId"
      @close="formState = null"
      @saved="onFormSaved"
    />
    <GlobalHistoryModal v-if="globalHistoryOpen" :pipeline-options="pipelineOptions" @close="globalHistoryOpen = false" />
    <HistoryDrawer v-if="historyTask" :key="historyTask.id" :task="historyTask" :initial-run-id="historyRunId" @close="closeHistory" />

    <UModal
      :open="deleteTarget !== null"
      title="删除调度任务"
      :description="deleteTarget ? deleteTaskDescription(deleteTarget.name) : undefined"
      :dismissible="!deleting"
      :close="!deleting"
      :ui="{ content: $style.confirm }"
      @update:open="(open: boolean) => { if (!open) cancelDelete() }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="deleting" @click="cancelDelete" />
        <UButton label="确认删除" icon="i-lucide-trash-2" color="error" :loading="deleting" :disabled="deleting" @click="confirmDelete" />
      </template>
    </UModal>

    <UModal
      :open="backfillTarget !== null"
      title="全量回填"
      :description="backfillTarget ? backfillDescription(backfillTarget.name) : undefined"
      :ui="{ content: $style.confirm }"
      @update:open="(open: boolean) => { if (!open) backfillTarget = null }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="backfillTarget = null" />
        <UButton label="开始全量回填" icon="i-lucide-database-backup" color="warning" @click="confirmBackfill" />
      </template>
    </UModal>
  </main>
</template>

<style module src="./index.module.css"></style>
