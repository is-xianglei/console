// 数据流水线列表页的纯逻辑：引擎 / 发布 / 运行状态映射、启用锁定、筛选与本地插入更新、KPI、
// 新建弹窗的 n8n 可用性与 bootstrap 结果处理、「编排」的 n8n 编辑器地址、确认框文案、耗时格式。页面、编辑向导、脚本页共用。

import type { LocationQueryRaw } from 'vue-router'
import type { PipelineCreatePayload, PipelineEngineFilter, PipelineListParams, PipelineStatusFilter } from '@/interfaces/data-integration/api'
import type { Pipeline, PipelineOverview, PipelineTrendPoint, StewardN8nStatus, StewardPipelineRecord } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'

export const PIPELINE_PAGE_SIZES = [10, 20, 50]
export const PIPELINE_DEFAULT_PAGE_SIZE = 10

/** 下拉里「全部」项的值：Select 不接受空串，状态里存空串。 */
export const FILTER_ALL = '__all__'

/** 资产湖页：产物气泡「前往数据资产湖」跳这里，?pipeline= 带流水线名称（照参考，不是 ID）。 */
export const LAKE_PATH = '/data/structured'

/** 数据任务池：关联任务气泡底部与启停锁定提示里的「前往数据任务池」跳这里，?pipeline_id= 带流水线 ID。 */
export const TASK_POOL_PATH = '/data/pipelines/sync-tasks'

/** 数据管家：列表右上「数据管家」与附件下载页「返回数据管家」跳这里。 */
export const STEWARD_PATH = '/data/pipelines/steward'

/** 关联任务气泡首次打开时取的任务条数（照参考）。 */
export const LINKED_TASK_PREVIEW_SIZE = 5

// ============================================================
// 引擎、发布状态
// ============================================================

export type PipelineEngineKind = 'n8n' | 'python' | 'unknown'

/** 引擎按 definition.engine 判断（AgentOS 顶层 engine 与之相同，definition 缺失时兜底）；其余值都算未知。 */
export function pipelineEngine(pipeline: Pick<Pipeline, 'definition' | 'engine'>): PipelineEngineKind {
  const raw = pipeline.definition?.engine ?? pipeline.engine
  return raw === 'n8n' || raw === 'python' ? raw : 'unknown'
}

export type BadgeColor = 'primary' | 'info' | 'neutral' | 'success' | 'warning' | 'error'

export interface EngineMeta {
  label: string
  icon: string
  /** 徽标悬停提示。 */
  title: string
  color: BadgeColor
}

export const ENGINE_META: Record<PipelineEngineKind, EngineMeta> = {
  n8n: {
    label: 'n8n 流水线',
    icon: 'i-lucide-sparkles',
    title: '由数据管家托管的 n8n 流水线：编排在数据管家，发布在编辑向导，启用由本列表开关控制',
    color: 'primary',
  },
  python: {
    label: 'Python 脚本',
    icon: 'i-lucide-file-code-2',
    title: 'Python 脚本流水线：在脚本编辑页编写取数脚本，输出 list[dict] 行数据入湖',
    color: 'info',
  },
  unknown: {
    label: '未知引擎',
    icon: 'i-lucide-git-branch',
    title: '存量数据缺少可识别的引擎标记（engine 非 n8n/python），无编排入口',
    color: 'neutral',
  },
}

/** 只有 published 算已发布，其余（draft 以及 editing / running / failed 等旧值）都算未发布。 */
export function isPublished(pipeline: Pick<Pipeline, 'status'>): boolean {
  return pipeline.status === 'published'
}

export interface PublishMeta {
  label: string
  title: string
  color: BadgeColor
}

export function publishMeta(pipeline: Pick<Pipeline, 'status'>): PublishMeta {
  return isPublished(pipeline)
    ? { label: '已发布', title: '已发布：契约与编排封版，可被任务池挂接', color: 'primary' }
    : { label: '未发布', title: '未发布：可自由修改；发布后才能被任务池使用', color: 'neutral' }
}

// ============================================================
// 启用开关
// ============================================================

/** enabled 缺省按 true 处理（照参考）。 */
export function isPipelineEnabled(pipeline: Pick<Pipeline, 'enabled'>): boolean {
  return pipeline.enabled ?? true
}

export interface EnabledLock {
  /** tasks：被数据任务关联；unpublished：未发布不能启用。 */
  kind: 'tasks' | 'unpublished'
  reason: string
}

/**
 * 开关锁定规则（按优先级）：有关联任务一律锁；未启用且未发布时不能打开。
 * 已启用的草稿（旧数据）不锁，可以关掉。
 */
export function enabledLock(pipeline: Pick<Pipeline, 'name' | 'status' | 'enabled' | 'task_count'>): EnabledLock | null {
  const taskCount = pipeline.task_count ?? 0
  if (taskCount > 0) {
    return {
      kind: 'tasks',
      reason: `流水线「${pipeline.name}」已被 ${taskCount} 个数据任务关联。为避免影响任务调度，请先在数据任务池删除或改绑关联任务，解除关联后再更改启用状态。`,
    }
  }
  if (!isPipelineEnabled(pipeline) && !isPublished(pipeline)) {
    return { kind: 'unpublished', reason: '只有已发布的流水线才能启用，请先在编辑向导中完成发布' }
  }
  return null
}

/** 开关的悬停提示：锁定时是锁定原因，否则说明开 / 关的含义。 */
export function enabledTitle(pipeline: Pick<Pipeline, 'name' | 'status' | 'enabled' | 'task_count'>): string {
  const lock = enabledLock(pipeline)
  if (lock) return lock.reason
  return isPipelineEnabled(pipeline)
    ? '已启用：任务池调度与联动触发会执行该流水线'
    : '未启用：任务池调度与联动触发将跳过（仍可手动执行试运行）'
}

/** 数据任务池按流水线筛选的地址。 */
export function taskPoolLink(pipelineId: number): string {
  return `${TASK_POOL_PATH}?pipeline_id=${encodeURIComponent(String(pipelineId))}`
}

export interface LinkedTaskStatusMeta {
  label: string
  tone: 'info' | 'success' | 'error' | 'neutral'
}

/** 关联任务气泡里的任务状态：running 运行中、success 上次成功、failed 上次失败，其余都算空闲（照参考）。 */
export function linkedTaskStatus(status: string): LinkedTaskStatusMeta {
  switch (status) {
    case 'running': return { label: '运行中', tone: 'info' }
    case 'success': return { label: '上次成功', tone: 'success' }
    case 'failed': return { label: '上次失败', tone: 'error' }
    default: return { label: '空闲', tone: 'neutral' }
  }
}

/** 关联任务气泡底部的「还有 N 个」；没有更多为空串。 */
export function moreTasksText(taskCount: number, shown: number): string {
  return taskCount > shown ? `还有 ${taskCount - shown} 个` : ''
}

/** 资产湖成品标签按流水线名称筛选。 */
export function lakeLink(pipelineName: string): { path: string; query: LocationQueryRaw } {
  return { path: LAKE_PATH, query: { pipeline: pipelineName } }
}

// ============================================================
// 最近执行与执行历史
// ============================================================

export type RunTone = 'success' | 'error' | 'info' | 'neutral' | 'warning'

export interface RunStatusMeta {
  label: string
  icon: string
  tone: RunTone
  /** 图标是否旋转（运行中）。 */
  spin: boolean
}

const LIST_RUN_STATUS: Record<string, RunStatusMeta> = {
  success: { label: '成功', icon: 'i-lucide-circle-check', tone: 'success', spin: false },
  failed: { label: '失败', icon: 'i-lucide-circle-x', tone: 'error', spin: false },
  running: { label: '运行中', icon: 'i-lucide-loader-circle', tone: 'info', spin: true },
  pending: { label: '排队中', icon: 'i-lucide-clock', tone: 'neutral', spin: false },
  cancelled: { label: '已取消', icon: 'i-lucide-circle-x', tone: 'warning', spin: false },
}

/** 列表「最近执行结果」：空值或不认识的状态为 null，显示「从未运行」。 */
export function lastRunMeta(status: string | null | undefined): RunStatusMeta | null {
  return status ? LIST_RUN_STATUS[status] ?? null : null
}

/** 执行历史抽屉的状态：running 叫「执行中」（列表列里叫「运行中」，照参考）；其他值原样，空值为「未知」。 */
export function historyRunMeta(status: string | null | undefined): RunStatusMeta {
  if (status === 'running') return { ...LIST_RUN_STATUS.running!, label: '执行中' }
  const known = status ? LIST_RUN_STATUS[status] : undefined
  return known ?? { label: status || '未知', icon: 'i-lucide-clock', tone: 'neutral', spin: false }
}

/** 列表与抽屉的时间：空值为「-」，否则 YYYY-MM-DD HH:mm（本地时区）。 */
export function formatRunTime(iso: string | null | undefined): string {
  return iso ? formatDateTime(iso) : '-'
}

/** 运行耗时：缺起止或为负是「-」，不足 1 秒 ms，不足 1 分钟保留 1 位小数的秒，其余「{m}m{s}s」。 */
export function formatRunDuration(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return '-'
  const ms = new Date(end).getTime() - new Date(start).getTime()
  if (!Number.isFinite(ms) || ms < 0) return '-'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60000)}m${Math.floor((ms % 60000) / 1000)}s`
}

// ============================================================
// 筛选、本地插入与更新
// ============================================================

export type EnabledFilter = 'enabled' | 'disabled'

export interface PipelineFilters {
  search: string
  engine: PipelineEngineFilter | ''
  status: PipelineStatusFilter | ''
  enabled: EnabledFilter | ''
}

export const EMPTY_FILTERS: PipelineFilters = { search: '', engine: '', status: '', enabled: '' }

export interface FilterItem {
  label: string
  value: string
}

export const ENGINE_FILTER_ITEMS: readonly FilterItem[] = [
  { label: '全部类型', value: FILTER_ALL },
  { label: 'n8n 流水线', value: 'n8n' },
  { label: 'Python 脚本', value: 'python' },
]

export const STATUS_FILTER_ITEMS: readonly FilterItem[] = [
  { label: '全部发布状态', value: FILTER_ALL },
  { label: '已发布', value: 'published' },
  { label: '未发布', value: 'draft' },
]

export const ENABLED_FILTER_ITEMS: readonly FilterItem[] = [
  { label: '全部启用状态', value: FILTER_ALL },
  { label: '已启用', value: 'enabled' },
  { label: '未启用', value: 'disabled' },
]

export function engineFilterOf(value: string): PipelineFilters['engine'] {
  return value === 'n8n' || value === 'python' ? value : ''
}

export function statusFilterOf(value: string): PipelineFilters['status'] {
  return value === 'published' || value === 'draft' ? value : ''
}

export function enabledFilterOf(value: string): PipelineFilters['enabled'] {
  return value === 'enabled' || value === 'disabled' ? value : ''
}

export function hasActiveFilters(filters: PipelineFilters): boolean {
  return Boolean(filters.search || filters.engine || filters.status || filters.enabled)
}

/** 列表请求参数：筛选空值不传。 */
export function pipelineListParams(filters: PipelineFilters, page: number, pageSize: number): PipelineListParams {
  return {
    search: filters.search || undefined,
    engine: filters.engine || undefined,
    status: filters.status || undefined,
    enabled: filters.enabled ? filters.enabled === 'enabled' : undefined,
    page,
    page_size: pageSize,
  }
}

/** 本地判断一行是否仍符合当前筛选：搜索比名称和 ID（不分大小写），状态按「已发布 / 未发布」两态。 */
export function matchesFilters(pipeline: Pipeline, filters: PipelineFilters): boolean {
  const keyword = filters.search.trim().toLowerCase()
  if (keyword && !pipeline.name.toLowerCase().includes(keyword) && !String(pipeline.id).toLowerCase().includes(keyword)) return false
  if (filters.engine && pipelineEngine(pipeline) !== filters.engine) return false
  if (filters.status && (isPublished(pipeline) ? 'published' : 'draft') !== filters.status) return false
  if (filters.enabled && (filters.enabled === 'enabled') !== isPipelineEnabled(pipeline)) return false
  return true
}

export interface ListState {
  items: Pipeline[]
  total: number
}

/**
 * 新建 / 克隆成功后不重新拉列表：符合筛选时 total+1，在第 1 页时插到最前并截断到每页条数。
 * shown 表示新行是否出现在当前页，用来选提示文案。
 */
export function insertLocally(state: ListState, pipeline: Pipeline, context: { filters: PipelineFilters; page: number; pageSize: number }): ListState & { shown: boolean } {
  if (!matchesFilters(pipeline, context.filters)) return { ...state, shown: false }
  const total = state.total + 1
  if (context.page !== 1) return { items: state.items, total, shown: false }
  const items = [pipeline, ...state.items.filter((item) => item.id !== pipeline.id)].slice(0, context.pageSize)
  return { items, total, shown: true }
}

export function insertedDescription(name: string, shown: boolean): string {
  return shown ? `「${name}」已加入当前列表。` : `「${name}」已创建，可调整筛选或返回第一页查看。`
}

/** 编辑向导保存后的合并：definition.n8n 深合并，其余以返回值为准。 */
export function mergePipeline(current: Pipeline, updated: Partial<Pipeline>): Pipeline {
  const merged: Pipeline = { ...current, ...updated }
  if (updated.definition) {
    const currentN8n = current.definition?.n8n
    const updatedN8n = updated.definition.n8n
    merged.definition = {
      ...current.definition,
      ...updated.definition,
      ...(currentN8n || updatedN8n ? { n8n: { ...currentN8n, ...updatedN8n } } : {}),
    }
  } else {
    merged.definition = current.definition
  }
  return merged
}

/**
 * 编辑向导保存后就地更新：仍符合筛选时替换该行，否则移除并 total−1。
 * 当前页没有这一行时返回 null（不提示）。
 */
export function updateLocally(state: ListState, updated: Partial<Pipeline> & { id: number }, filters: PipelineFilters): (ListState & { merged: Pipeline; remains: boolean }) | null {
  const current = state.items.find((item) => item.id === updated.id)
  if (!current) return null
  const merged = mergePipeline(current, updated)
  const remains = matchesFilters(merged, filters)
  return {
    items: remains ? state.items.map((item) => (item.id === merged.id ? merged : item)) : state.items.filter((item) => item.id !== merged.id),
    total: remains ? state.total : Math.max(0, state.total - 1),
    merged,
    remains,
  }
}

export function updatedDescription(name: string, remains: boolean): string {
  return remains ? `「${name}」的信息已局部更新。` : `「${name}」已更新，并因当前筛选条件从列表中移除。`
}

/** 移除一行（归档、启停后不再符合筛选）。 */
export function removeLocally(state: ListState, pipelineId: number): ListState {
  return { items: state.items.filter((item) => item.id !== pipelineId), total: Math.max(0, state.total - 1) }
}

// ============================================================
// 确认框
// ============================================================

export function archiveDescription(name: string): string {
  return `确认归档流水线「${name}」？系统会停用该流水线，并保留发布版本、运行记录和资产湖产物用于审计。`
}

/** 克隆说明：「其」后面的空格照参考保留。 */
export function cloneDescription(pipeline: Pick<Pipeline, 'name' | 'definition' | 'engine'>): string {
  const what = pipelineEngine(pipeline) === 'python' ? ' Python 脚本' : ' n8n 工作流编排'
  return `确认克隆流水线「${pipeline.name}」？系统将复制其${what}与字段契约，生成未发布、未启用的草稿副本，名称在原名称后追加「_复制」尾缀（重名自动递增）。`
}

// ============================================================
// KPI
// ============================================================

export interface TrendTotals {
  success: number
  failed: number
  total: number
}

/** 近 7 日：成功 = Σ max(runs − errors, 0)，失败 = Σ min(max(errors, 0), max(runs, 0))。 */
export function trendTotals(trend: readonly PipelineTrendPoint[]): TrendTotals {
  const success = trend.reduce((sum, item) => sum + Math.max(item.runs - item.errors, 0), 0)
  const failed = trend.reduce((sum, item) => sum + Math.min(Math.max(item.errors, 0), Math.max(item.runs, 0)), 0)
  return { success, failed, total: success + failed }
}

export type KpiTone = 'neutral' | 'success' | 'primary' | 'error' | 'info'

export interface PipelineKpi {
  key: 'total' | 'published' | 'enabled' | 'failed' | 'trend'
  label: string
  value: number
  icon: string
  /** 只有数值 > 0（或 active 为真）才着色，0 恒为中性。 */
  tone: KpiTone
  active: boolean
  /** 带数据的副标题；纯释义的副标题按「不要多余说明」去掉。 */
  note: string
  /** 最近执行失败卡在着色时带角标脉冲。 */
  pulse: boolean
}

/** 4 张（没有 trend_7d）或 5 张 KPI，全量口径。 */
export function overviewKpis(overview: PipelineOverview): PipelineKpi[] {
  const cards: PipelineKpi[] = [
    { key: 'total', label: '流水线总数', value: overview.total, icon: 'i-lucide-git-branch', tone: 'neutral', active: false, note: '', pulse: false },
    { key: 'published', label: '已发布', value: overview.published, icon: 'i-lucide-circle-check', tone: 'success', active: overview.published > 0, note: '', pulse: false },
    { key: 'enabled', label: '已启用', value: overview.enabled, icon: 'i-lucide-activity', tone: 'primary', active: overview.enabled > 0, note: '', pulse: false },
    { key: 'failed', label: '最近执行失败', value: overview.latest_failed, icon: 'i-lucide-circle-alert', tone: 'error', active: overview.latest_failed > 0, note: '', pulse: overview.latest_failed > 0 },
  ]
  if (Array.isArray(overview.trend_7d)) {
    const totals = trendTotals(overview.trend_7d)
    cards.push({ key: 'trend', label: '近7日执行', value: totals.total, icon: 'i-lucide-waves', tone: 'info', active: totals.total > 0, note: `成功 ${totals.success} · 失败 ${totals.failed}`, pulse: false })
  }
  return cards
}

// ============================================================
// 新建弹窗
// ============================================================

/** 读不到 n8n 状态时按未配置处理。 */
export const N8N_STATUS_FALLBACK: StewardN8nStatus = {
  configured: false,
  enabled: false,
  api_url: '',
  reachable: false,
  error: '无法读取 n8n 配置状态',
}

/** n8n 可用 = 已配置、已启用、探活没有明确失败。 */
export function isN8nReady(status: StewardN8nStatus | null): boolean {
  return Boolean(status && status.configured && status.enabled && status.reachable !== false)
}

/** n8n 不可用提示条（按顺序判断）；可用时为空串。 */
export function n8nUnavailableText(status: StewardN8nStatus | null): string {
  if (!status) return '正在检查 n8n 配置状态…'
  if (isN8nReady(status)) return ''
  if (!status.configured) return '启动配置缺少 n8n 地址或 API Key，请联系管理员在部署环境补齐 N8N_* 并重启平台。'
  if (!status.enabled) return 'n8n 集成当前处于停用状态。'
  return status.error ? `n8n 当前不可达：${status.error}` : 'n8n 当前不可达。'
}

export type CreateEngine = 'n8n' | 'python'

/** 默认引擎只在弹窗打开时算一次：n8n 可用选 n8n，否则选 Python。 */
export function defaultCreateEngine(status: StewardN8nStatus | null): CreateEngine {
  return isN8nReady(status) ? 'n8n' : 'python'
}

/** 新建 Python 流水线的请求体：名称去首尾空白，定义固定为空脚本。 */
export function pythonCreatePayload(name: string, description: string): PipelineCreatePayload {
  return { name: name.trim(), description, definition: { engine: 'python', nodes: [], edges: [], python: {} } }
}

/** bootstrap 成功但没有生成平台流水线时的报错（照参考原文）。 */
export const BOOTSTRAP_NO_PIPELINE_TEXT = 'n8n 流水线已创建，但未生成平台流水线记录。'

/** bootstrap 返回的平台流水线 ID；为空时抛参考原文。 */
export function bootstrapPipelineId(record: Pick<StewardPipelineRecord, 'pipelineId'> | null | undefined): number {
  const id = record?.pipelineId
  if (id === null || id === undefined || id === 0) throw new Error(BOOTSTRAP_NO_PIPELINE_TEXT)
  return id
}

/**
 * 新建 n8n 流水线后插入列表的那一行：参考把 record.n8nWorkflowId 写进 definition.n8n.n8n_workflow_id，
 * 这里统一写 workflow_id（设计稿 N1），且只在 GET /pipelines/{id} 没带时补上。
 */
export function withBootstrapWorkflowId(pipeline: Pipeline, record: Pick<StewardPipelineRecord, 'n8nWorkflowId'>): Pipeline {
  const current = pipeline.definition?.n8n?.workflow_id
  if (current || !record.n8nWorkflowId) return pipeline
  return {
    ...pipeline,
    definition: { ...pipeline.definition, n8n: { ...pipeline.definition?.n8n, workflow_id: record.n8nWorkflowId } },
  }
}

// ============================================================
// 「编排」：新标签打开 n8n 编辑器
// ============================================================

/** n8n 工作流 ID：读 definition.n8n.workflow_id（参考读 n8n_workflow_id 是缺陷，后端统一写 workflow_id）。 */
export function n8nWorkflowId(pipeline: Pick<Pipeline, 'definition'>): string {
  const raw: unknown = pipeline.definition?.n8n?.workflow_id
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw)
  return typeof raw === 'string' ? raw.trim() : ''
}

/** n8n 编辑器地址：/steward/status 的 api_url 去掉 /api 及之后的部分，再去掉末尾斜杠。 */
export function n8nWebUrl(apiUrl: string | null | undefined): string {
  return (apiUrl ?? '').trim().replace(/\/api(?:\/.*)?$/, '').replace(/\/+$/, '')
}

export type N8nEditorTarget = { ok: true; url: string } | { ok: false; message: string }

/** 缺工作流 ID 或 n8n 地址时参考静默不响应，这里给出提示。 */
export const N8N_EDITOR_FAILURE_TITLE = '无法打开 n8n 编排'
export const N8N_EDITOR_NO_WORKFLOW = '该流水线缺少 n8n 工作流 ID。'
export const N8N_EDITOR_NO_URL = '未读取到 n8n 服务地址。'

/** 「编排」打开的地址：{webUrl}/workflow/{workflowId}；缺工作流 ID 优先提示。 */
export function n8nEditorTarget(pipeline: Pick<Pipeline, 'definition'>, status: Pick<StewardN8nStatus, 'api_url'> | null): N8nEditorTarget {
  const workflowId = n8nWorkflowId(pipeline)
  if (!workflowId) return { ok: false, message: N8N_EDITOR_NO_WORKFLOW }
  const webUrl = n8nWebUrl(status?.api_url)
  if (!webUrl) return { ok: false, message: N8N_EDITOR_NO_URL }
  return { ok: true, url: `${webUrl}/workflow/${encodeURIComponent(workflowId)}` }
}
