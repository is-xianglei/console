<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { watchDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, useCssModule, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ResourcePagination, ResourceTable } from '@/components'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { Pipeline, PipelineOverview, StewardN8nStatus } from '@/interfaces/data-integration/model'
import { errorText } from '../structured/field-contract'
import ArtifactPopover from './components/artifact-popover/index.vue'
import CreateModal from './components/create-modal/index.vue'
import EditWizard from './components/edit-wizard/index.vue'
import OverviewBar from './components/overview-bar/index.vue'
import RunHistoryDrawer from './components/run-history-drawer/index.vue'
import RunPreviewModal from './components/run-preview-modal/index.vue'
import TaskPopover from './components/task-popover/index.vue'
import {
  EMPTY_FILTERS,
  ENABLED_FILTER_ITEMS,
  ENGINE_FILTER_ITEMS,
  ENGINE_META,
  FILTER_ALL,
  N8N_EDITOR_FAILURE_TITLE,
  N8N_STATUS_FALLBACK,
  PIPELINE_DEFAULT_PAGE_SIZE,
  PIPELINE_PAGE_SIZES,
  STATUS_FILTER_ITEMS,
  STEWARD_PATH,
  archiveDescription,
  cloneDescription,
  enabledFilterOf,
  enabledLock,
  enabledTitle,
  engineFilterOf,
  formatRunTime,
  hasActiveFilters,
  insertLocally,
  insertedDescription,
  isPipelineEnabled,
  isPublished,
  lastRunMeta,
  matchesFilters,
  n8nEditorTarget,
  pipelineEngine,
  pipelineListParams,
  publishMeta,
  removeLocally,
  statusFilterOf,
  taskPoolLink,
  updateLocally,
  updatedDescription,
  type PipelineFilters,
} from './pipeline-model'
import { usePipelineToast } from './use-pipeline-toast'

/**
 * 数据流水线列表：KPI（全量概况）→ 筛选工具条 + 表格 + 分页。页面没有标题（照参考）。
 * ?search= 只在挂载时读一次作为搜索初值，筛选变化不写回地址。新建、克隆、编辑后只做本地插入 / 更新，不重新拉列表。
 */
defineOptions({ name: 'DataPipelinesPage' })

const route = useRoute()
const router = useRouter()
const styles = useCssModule()
const toast = usePipelineToast()

function initialSearch(): string {
  const raw = Array.isArray(route.query.search) ? route.query.search[0] : route.query.search
  return typeof raw === 'string' ? raw : ''
}

const items = ref<Pipeline[]>([])
const total = ref(0)
const overview = ref<PipelineOverview | null>(null)
const loading = ref(true)
const page = ref(1)
const pageSize = ref(PIPELINE_DEFAULT_PAGE_SIZE)
const searchInput = ref(initialSearch())
const filters = ref<PipelineFilters>({ ...EMPTY_FILTERS, search: searchInput.value.trim() })
const n8nStatus = ref<StewardN8nStatus | null>(null)
let requestId = 0

const createOpen = ref(false)
const editTarget = ref<Pipeline | null>(null)
const previewTarget = ref<Pipeline | null>(null)
const historyTarget = ref<Pipeline | null>(null)
const togglingId = ref<number | null>(null)
const archiveTarget = ref<Pipeline | null>(null)
const archiving = ref(false)
const cloneTarget = ref<Pipeline | null>(null)
const cloning = ref(false)

const filtersActive = computed(() => hasActiveFilters(filters.value))
const showPagination = computed(() => !loading.value && items.value.length > 0)
const engineValue = computed(() => filters.value.engine || FILTER_ALL)
const statusValue = computed(() => filters.value.status || FILTER_ALL)
const enabledValue = computed(() => filters.value.enabled || FILTER_ALL)
const engineItems = [...ENGINE_FILTER_ITEMS]
const statusItems = [...STATUS_FILTER_ITEMS]
const enabledItems = [...ENABLED_FILTER_ITEMS]

/** 长提示（徽标说明、锁定原因、失败原因）换行显示，缺省的 Tooltip 只有一行。 */
const tipUi = { content: styles.tipContent, text: styles.tipText }

const column = (cls: string) => ({ class: { th: styles[cls], td: styles[cls] } })
const columns: TableColumn<Pipeline>[] = [
  { id: 'info', header: '流水线信息', meta: column('colInfo') },
  { id: 'engine', header: '流水线类型', meta: column('colEngine') },
  { id: 'status', header: '发布状态', meta: column('colStatus') },
  { id: 'enabled', header: '启用状态', meta: column('colEnabled') },
  { id: 'lastRun', header: '最近执行结果', meta: column('colRun') },
  { id: 'artifacts', header: '产物', meta: column('colArtifacts') },
  { id: 'tasks', header: '关联任务', meta: column('colTasks') },
  { id: 'actions', header: '操作', meta: column('colActions') },
]

async function load() {
  const current = ++requestId
  loading.value = true
  try {
    const result = await pipelinesApi.listPipelinePage(pipelineListParams(filters.value, page.value, pageSize.value))
    if (current !== requestId) return
    items.value = Array.isArray(result.items) ? result.items : []
    total.value = result.total || 0
    overview.value = result.overview ?? null
    // 当前页被删空时退回上一页
    if (page.value > 1 && !items.value.length && total.value > 0) page.value -= 1
  } catch {
    if (current !== requestId) return
    // 失败时清空列表落到空态，概况保留上一次的值（照参考）
    items.value = []
    total.value = 0
    toast.error('流水线列表加载失败', '请检查服务连接后重试。')
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch([page, pageSize, filters], () => { void load() }, { immediate: true, deep: true })

async function loadN8nStatus() {
  try {
    const status = await pipelinesApi.getStewardStatus()
    n8nStatus.value = status?.n8n ?? N8N_STATUS_FALLBACK
  } catch {
    n8nStatus.value = N8N_STATUS_FALLBACK
  }
}

void loadN8nStatus()

// 参考每次输入都请求；这里与资产湖的搜索一样防抖 250ms，改完回到第 1 页
watchDebounced(searchInput, (value) => {
  const search = value.trim()
  if (search === filters.value.search) return
  filters.value = { ...filters.value, search }
  page.value = 1
}, { debounce: 250 })

function changeFilter<K extends 'engine' | 'status' | 'enabled'>(key: K, value: PipelineFilters[K]) {
  filters.value = { ...filters.value, [key]: value }
  page.value = 1
}

function clearFilters() {
  searchInput.value = ''
  filters.value = { ...EMPTY_FILTERS }
  page.value = 1
}

function listState() {
  return { items: items.value, total: total.value }
}

function applyState(state: { items: Pipeline[]; total: number }) {
  items.value = state.items
  total.value = state.total
}

// ===== 新建、克隆、编辑后的本地插入与更新 =====
function insertPipeline(pipeline: Pipeline, title: string) {
  const next = insertLocally(listState(), pipeline, { filters: filters.value, page: page.value, pageSize: pageSize.value })
  applyState(next)
  toast.success(title, insertedDescription(pipeline.name, next.shown))
}

function onCreated(pipeline: Pipeline) {
  createOpen.value = false
  insertPipeline(pipeline, '流水线已创建')
}

function onSaved(updated: Pipeline) {
  const next = updateLocally(listState(), updated, filters.value)
  if (!next) return
  applyState(next)
  toast.success('流水线已更新', updatedDescription(next.merged.name, next.remains))
}

// ===== 启用开关 =====
async function toggleEnabled(pipeline: Pipeline) {
  const lock = enabledLock(pipeline)
  if (lock) {
    toast.warning('当前无法切换启用状态', lock.reason, lock.kind === 'tasks'
      ? { label: '前往数据任务池', onClick: () => { void router.push(taskPoolLink(pipeline.id)) } }
      : undefined)
    return
  }
  if (togglingId.value !== null) return
  const next = !isPipelineEnabled(pipeline)
  togglingId.value = pipeline.id
  items.value = items.value.map((item) => (item.id === pipeline.id ? { ...item, enabled: next } : item))
  try {
    await pipelinesApi.setPipelineEnabled(pipeline.id, next)
    if (!matchesFilters({ ...pipeline, enabled: next }, filters.value)) applyState(removeLocally(listState(), pipeline.id))
    toast.success(next ? '流水线已启用' : '流水线已停用', `「${pipeline.name}」的启用状态已更新。`)
  } catch (caught) {
    items.value = items.value.map((item) => (item.id === pipeline.id ? { ...item, enabled: !next } : item))
    toast.error('启用状态更新失败', errorText(caught, '请稍后重试。'))
  } finally {
    togglingId.value = null
  }
}

// ===== 归档 =====
function cancelArchive() {
  if (!archiving.value) archiveTarget.value = null
}

async function confirmArchive() {
  const target = archiveTarget.value
  if (!target || archiving.value) return
  archiving.value = true
  try {
    await pipelinesApi.archivePipeline(target.id)
    archiveTarget.value = null
    applyState(removeLocally(listState(), target.id))
    toast.success('流水线已归档', `「${target.name}」已从当前列表移除。`)
  } catch (caught) {
    archiveTarget.value = null
    toast.error('流水线归档失败', errorText(caught, '请稍后重试。'))
  } finally {
    archiving.value = false
  }
}

// ===== 克隆 =====
function cancelClone() {
  if (!cloning.value) cloneTarget.value = null
}

async function confirmClone() {
  const target = cloneTarget.value
  if (!target || cloning.value) return
  cloning.value = true
  try {
    const cloned = await pipelinesApi.clonePipeline(target.id)
    cloneTarget.value = null
    insertPipeline(cloned, '流水线已克隆')
  } catch (caught) {
    cloneTarget.value = null
    toast.error('流水线克隆失败', errorText(caught, '请稍后重试。'))
  } finally {
    cloning.value = false
  }
}

function openScript(pipeline: Pipeline) {
  void router.push({ name: 'data-pipeline-script', params: { pipelineId: String(pipeline.id) } })
}

/** n8n 行的「编排」：新标签打开 n8n 编辑器里的工作流；缺工作流 ID 或 n8n 地址时参考静默不响应，这里提示。 */
function openN8nEditor(pipeline: Pipeline) {
  const target = n8nEditorTarget(pipeline, n8nStatus.value)
  if (!target.ok) {
    toast.warning(N8N_EDITOR_FAILURE_TITLE, target.message)
    return
  }
  window.open(target.url, '_blank', 'noopener')
}

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <main :class="$style.page">
    <OverviewBar v-if="overview" :overview="overview" />

    <UCard :ui="{ root: $style.card, header: $style.head, body: $style.body, footer: $style.footer }">
      <template #header>
        <div :class="$style.toolbar">
          <UInput v-model="searchInput" icon="i-lucide-search" placeholder="搜索名称 / ID..." aria-label="按名称或 ID 搜索流水线" :class="$style.search">
            <template v-if="searchInput" #trailing>
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清除搜索" @click="searchInput = ''" />
            </template>
          </UInput>
          <USelect
            :model-value="engineValue"
            :items="engineItems"
            aria-label="按类型筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter('engine', engineFilterOf(value))"
          />
          <USelect
            :model-value="statusValue"
            :items="statusItems"
            aria-label="按发布状态筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter('status', statusFilterOf(value))"
          />
          <USelect
            :model-value="enabledValue"
            :items="enabledItems"
            aria-label="按启用状态筛选"
            :class="$style.select"
            @update:model-value="(value: string) => changeFilter('enabled', enabledFilterOf(value))"
          />
          <UButton v-if="filtersActive" label="清除筛选" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="clearFilters" />
          <div :class="$style.actions">
            <UTooltip text="用对话创建与编排 n8n 数据流水线">
              <UButton label="数据管家" icon="i-lucide-sparkles" color="primary" variant="soft" :to="STEWARD_PATH" />
            </UTooltip>
            <UButton label="新建流水线" icon="i-lucide-plus" color="primary" @click="createOpen = true" />
          </div>
        </div>
      </template>

      <ResourceTable
        :columns="columns"
        :data="items"
        :loading="loading"
        :row-key="(item: Pipeline) => String(item.id)"
        :table-class="$style.table"
      >
        <template #info-cell="{ row }">
          <div :class="$style.info" :data-disabled="!isPipelineEnabled(row.original) || undefined">
            <span :class="$style.name" :title="row.original.name">{{ row.original.name }}</span>
            <span :class="$style.description" :title="row.original.description || undefined">{{ row.original.description || '暂未设置描述信息' }}</span>
          </div>
        </template>

        <template #engine-cell="{ row }">
          <UTooltip :text="ENGINE_META[pipelineEngine(row.original)].title" :ui="tipUi">
            <UBadge
              :label="ENGINE_META[pipelineEngine(row.original)].label"
              :icon="ENGINE_META[pipelineEngine(row.original)].icon"
              :color="ENGINE_META[pipelineEngine(row.original)].color"
              variant="soft"
              size="sm"
              :class="$style.engineBadge"
              :data-known="pipelineEngine(row.original) !== 'unknown' || undefined"
            />
          </UTooltip>
        </template>

        <template #status-cell="{ row }">
          <UTooltip :text="publishMeta(row.original).title" :ui="tipUi">
            <UBadge :label="publishMeta(row.original).label" :color="publishMeta(row.original).color" variant="soft" size="sm" :class="$style.pill" />
          </UTooltip>
        </template>

        <template #enabled-cell="{ row }">
          <div :class="$style.enabled">
            <UTooltip :text="enabledTitle(row.original)" :ui="tipUi">
              <USwitch
                :model-value="isPipelineEnabled(row.original)"
                :loading="togglingId === row.original.id"
                :disabled="togglingId === row.original.id"
                :aria-disabled="enabledLock(row.original) ? 'true' : undefined"
                :aria-label="`${row.original.name} 的启用状态`"
                size="sm"
                :class="{ [$style.locked]: enabledLock(row.original) }"
                @update:model-value="toggleEnabled(row.original)"
              />
            </UTooltip>
            <span :class="$style.enabledText" :data-on="isPipelineEnabled(row.original) || undefined">{{ isPipelineEnabled(row.original) ? '已启用' : '未启用' }}</span>
          </div>
        </template>

        <template #lastRun-cell="{ row }">
          <UTooltip
            v-if="lastRunMeta(row.original.last_run_status)"
            :text="row.original.last_run_status === 'failed' && row.original.last_run_error ? row.original.last_run_error : '点击查看历史执行记录'"
            :ui="tipUi"
          >
            <UButton color="neutral" variant="ghost" size="xs" :class="$style.runButton" :aria-label="`${row.original.name} 的执行历史`" @click="historyTarget = row.original">
              <span :class="$style.runStatus" :data-tone="lastRunMeta(row.original.last_run_status)?.tone">
                <UIcon :name="lastRunMeta(row.original.last_run_status)!.icon" :class="{ 'animate-spin': lastRunMeta(row.original.last_run_status)?.spin }" />
                {{ lastRunMeta(row.original.last_run_status)?.label }}
              </span>
              <span :class="$style.runTime">{{ formatRunTime(row.original.last_run_at) }}</span>
            </UButton>
          </UTooltip>
          <span v-else :class="$style.dim">从未运行</span>
        </template>

        <template #artifacts-cell="{ row }">
          <ArtifactPopover v-if="row.original.target_curated_ids?.length" :pipeline-name="row.original.name" :curated-ids="row.original.target_curated_ids" />
          <span v-else :class="$style.dim">-</span>
        </template>

        <template #tasks-cell="{ row }">
          <TaskPopover v-if="(row.original.task_count ?? 0) > 0" :pipeline-id="row.original.id" :task-count="row.original.task_count ?? 0" />
          <span v-else :class="$style.dim">-</span>
        </template>

        <template #actions-cell="{ row }">
          <div :class="$style.rowActions" :aria-label="`流水线 ${row.original.name} 的操作`">
            <UTooltip v-if="pipelineEngine(row.original) === 'n8n'" text="跳转 n8n 工作流">
              <UButton icon="i-lucide-external-link" label="编排" color="neutral" variant="ghost" size="xs" :class="$style.actionButton" aria-label="编排：跳转 n8n 工作流" @click="openN8nEditor(row.original)" />
            </UTooltip>
            <UTooltip v-else-if="pipelineEngine(row.original) === 'python'" text="编辑 Python 脚本">
              <UButton icon="i-lucide-external-link" label="脚本" color="neutral" variant="ghost" size="xs" :class="$style.actionButton" aria-label="脚本：编辑 Python 脚本" @click="openScript(row.original)" />
            </UTooltip>
            <UTooltip :text="isPublished(row.original) ? '查看发布契约 / 编辑名称与描述' : '配置流水线：信息 / 执行预览 / 主键组 / 发布'">
              <UButton
                icon="i-lucide-pencil"
                label="编辑"
                color="neutral"
                variant="ghost"
                size="xs"
                :class="$style.actionButton"
                :aria-label="isPublished(row.original) ? '编辑：查看发布契约 / 编辑名称与描述' : '编辑：配置流水线信息 / 执行预览 / 主键组 / 发布'"
                @click="editTarget = row.original"
              />
            </UTooltip>
            <UTooltip text="试运行流水线并查看输出">
              <UButton icon="i-lucide-play" label="试运行" color="neutral" variant="ghost" size="xs" :class="$style.actionButton" aria-label="试运行：试运行流水线并查看输出" @click="previewTarget = row.original" />
            </UTooltip>
            <UTooltip v-if="pipelineEngine(row.original) !== 'unknown'" text="克隆流水线结构为未发布草稿">
              <UButton icon="i-lucide-copy" label="克隆" color="neutral" variant="ghost" size="xs" :class="$style.actionButton" aria-label="克隆：复制流水线结构为未发布草稿" @click="cloneTarget = row.original" />
            </UTooltip>
            <UTooltip text="归档流水线">
              <UButton icon="i-lucide-trash-2" label="归档" color="neutral" variant="ghost" size="xs" :class="[$style.actionButton, $style.danger]" aria-label="归档流水线" @click="archiveTarget = row.original" />
            </UTooltip>
          </div>
        </template>

        <template #loading>
          <p :class="$style.loadingText" role="status">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            加载中...
          </p>
        </template>

        <template #empty>
          <UEmpty v-if="filtersActive" variant="naked" icon="i-lucide-search-x" title="没有匹配的流水线">
            <template #actions>
              <UButton label="清除筛选" color="primary" @click="clearFilters" />
              <UButton label="新建流水线" icon="i-lucide-plus" color="neutral" variant="outline" @click="createOpen = true" />
            </template>
          </UEmpty>
          <UEmpty v-else variant="naked" icon="i-lucide-git-branch" title="暂无流水线">
            <template #actions>
              <UButton label="新建流水线" icon="i-lucide-plus" color="primary" @click="createOpen = true" />
            </template>
          </UEmpty>
        </template>
      </ResourceTable>

      <template v-if="showPagination" #footer>
        <ResourcePagination
          :shown="items.length"
          :total="total"
          :page="page"
          :items-per-page="pageSize"
          :page-sizes="PIPELINE_PAGE_SIZES"
          @update:page="(value: number) => { page = value }"
          @update:items-per-page="(value: number) => { pageSize = value; page = 1 }"
        />
      </template>
    </UCard>

    <CreateModal v-if="createOpen" :n8n-status="n8nStatus" @close="createOpen = false" @created="onCreated" />
    <EditWizard v-if="editTarget" :key="editTarget.id" :pipeline="editTarget" @close="editTarget = null" @saved="onSaved" />
    <RunPreviewModal v-if="previewTarget" :key="previewTarget.id" :pipeline="previewTarget" @close="previewTarget = null" />
    <RunHistoryDrawer v-if="historyTarget" :key="historyTarget.id" :pipeline="historyTarget" @close="historyTarget = null" />

    <UModal
      :open="archiveTarget !== null"
      title="归档流水线"
      :description="archiveTarget ? archiveDescription(archiveTarget.name) : undefined"
      :dismissible="!archiving"
      :close="!archiving"
      :ui="{ content: $style.confirm }"
      @update:open="(open: boolean) => { if (!open) cancelArchive() }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="archiving" @click="cancelArchive" />
        <UButton :label="archiving ? '处理中...' : '确认归档'" icon="i-lucide-trash-2" color="error" :loading="archiving" :disabled="archiving" @click="confirmArchive" />
      </template>
    </UModal>

    <UModal
      :open="cloneTarget !== null"
      title="克隆流水线"
      :description="cloneTarget ? cloneDescription(cloneTarget) : undefined"
      :dismissible="!cloning"
      :close="!cloning"
      :ui="{ content: $style.confirm }"
      @update:open="(open: boolean) => { if (!open) cancelClone() }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="cloning" @click="cancelClone" />
        <UButton :label="cloning ? '克隆中...' : '确认克隆'" icon="i-lucide-copy" color="primary" :loading="cloning" :disabled="cloning" @click="confirmClone" />
      </template>
    </UModal>
  </main>
</template>

<style module src="./index.module.css"></style>
