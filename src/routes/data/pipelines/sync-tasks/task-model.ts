// 数据任务池列表页的纯逻辑：时间与调度文案、运行状态、启停开关、关联流水线、入库策略、入湖结果、
// 可触发判定、筛选参数与地址参数、自动刷新、KPI、侧栏图表数据、最近执行、确认框与报错文案。

import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { PipelineTaskListParams } from '@/interfaces/data-integration/api'
import type {
  LakeImpact,
  PipelineTask,
  PipelineTaskPipelineOption,
  PipelineTaskRecentRun,
  PipelineTaskStats,
  PipelineTaskWriteMode,
  PipelineTrendPoint,
} from '@/interfaces/data-integration/model'
import type { KpiCard } from '../../components/kpi-grid/kpi-model'
import { errorText } from '../../structured/field-contract'

export const TASK_PAGE_SIZES = [10, 20, 50]
export const TASK_DEFAULT_PAGE_SIZE = 10

/** 下拉里「全部」项的值：Select 不接受空串，状态里存空值。 */
export const FILTER_ALL = '__all__'

/** 侧栏最近执行最多显示的条数。 */
export const RECENT_RUN_LIMIT = 30

/** 立即执行 / 全量回填触发成功后，隔这么久再刷新一次列表（照参考）。 */
export const TRIGGER_RELOAD_DELAY = 1200

export const TASK_POOL_ROUTE = 'data-pipeline-tasks'

// ============================================================
// 时间
// ============================================================

const TIMEZONE_SUFFIX = /(Z|[+-]\d\d:?\d\d)$/

/** 后端时间按 UTC 处理：没有时区标识时补 Z，避免被当成本地时间（照参考）。 */
export function parseServerTime(iso: string): Date {
  return new Date(TIMEZONE_SUFFIX.test(iso) ? iso : `${iso}Z`)
}

const pad = (value: number) => String(value).padStart(2, '0')

/**
 * 本地时间 YYYY-MM-DD HH:mm（seconds 时带秒）。空值给 fallback（缺省「—」），解析不了时原样返回。
 */
export function formatTaskTime(iso: string | null | undefined, options: { seconds?: boolean; fallback?: string } = {}): string {
  if (!iso) return options.fallback ?? '—'
  const date = parseServerTime(iso)
  if (Number.isNaN(date.getTime())) return iso
  const base = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  return options.seconds ? `${base}:${pad(date.getSeconds())}` : base
}

/** 间隔秒数的简写：空或 ≤0 为空串，<60 「Ns」，<3600 「Nm」，<86400 「Nh」，其余「Nd」（四舍五入）。 */
export function relativeDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return ''
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`
  return `${Math.round(seconds / 86400)}d`
}

/**
 * 距下次运行还有多久：已到或已过为「即将」（照参考，过期的时间也显示「即将」），
 * 其余「N秒后 / N分钟后 / N小时后 / N天后」，数字与单位之间没有空格。解析不了时为空串。
 */
export function formatFuture(iso: string, now: number = Date.now()): string {
  const diff = (parseServerTime(iso).getTime() - now) / 1000
  if (Number.isNaN(diff)) return ''
  if (diff <= 0) return '即将'
  if (diff < 60) return `${Math.round(diff)}秒后`
  if (diff < 3600) return `${Math.round(diff / 60)}分钟后`
  if (diff < 86400) return `${Math.round(diff / 3600)}小时后`
  return `${Math.round(diff / 86400)}天后`
}

// ============================================================
// 调度列
// ============================================================

type ScheduleSource = Pick<PipelineTask, 'schedule_type' | 'cron_expression' | 'interval_seconds'>

/** 调度规则：Cron 表达式 / 间隔 / 兜底「不自动调度，按需运行」。 */
export function scheduleRule(task: ScheduleSource): string {
  if (task.schedule_type === 'CRON') return `Cron ${task.cron_expression || '未配置'}`
  if (task.schedule_type === 'INTERVAL') return `间隔 · 每 ${relativeDuration(task.interval_seconds) || `${task.interval_seconds || 0} 秒`}`
  return '不自动调度，按需运行'
}

export interface ScheduleCell {
  primary: string
  /** time：下次运行时间；dim：灰字说明；text：正文。 */
  primaryTone: 'time' | 'dim' | 'text'
  secondary: string
  /** 第二行悬停提示；手动触发没有。 */
  title: string
  /** Cron 用等宽字体。 */
  mono: boolean
}

/** 调度列两行文案。 */
export function scheduleCell(task: ScheduleSource & Pick<PipelineTask, 'enabled' | 'next_run_at'>, now: number = Date.now()): ScheduleCell {
  if (task.schedule_type === 'MANUAL') {
    return { primary: '手动触发', primaryTone: 'text', secondary: task.enabled ? '不自动调度' : '任务已停用', title: '', mono: false }
  }
  const rule = scheduleRule(task)
  let primary: Pick<ScheduleCell, 'primary' | 'primaryTone'>
  if (!task.enabled) primary = { primary: '任务已停用', primaryTone: 'dim' }
  else if (task.next_run_at) primary = { primary: formatTaskTime(task.next_run_at), primaryTone: 'time' }
  else primary = { primary: '待调度器计算', primaryTone: 'dim' }
  const future = task.next_run_at && task.enabled ? formatFuture(task.next_run_at, now) : ''
  return { ...primary, secondary: future ? `${future} · ${rule}` : rule, title: rule, mono: task.schedule_type === 'CRON' }
}

// ============================================================
// 运行状态、启停开关
// ============================================================

export type TaskBadgeColor = 'primary' | 'error' | 'success' | 'neutral' | 'info' | 'warning'

export interface BadgeMeta {
  label: string
  color: TaskBadgeColor
}

/** 运行状态徽标：idle 有过执行叫「空闲」，否则「尚未执行」；不认识的状态原样显示。 */
export function runStateBadge(task: Pick<PipelineTask, 'status' | 'last_run_at'>): BadgeMeta {
  switch (task.status) {
    case 'running': return { label: '执行中', color: 'primary' }
    case 'failed': return { label: '上次失败', color: 'error' }
    case 'success': return { label: '上次成功', color: 'success' }
    case 'idle': return { label: task.last_run_at ? '空闲' : '尚未执行', color: 'neutral' }
    default: return { label: String(task.status), color: 'neutral' }
  }
}

/** 启停开关的悬停提示。唯一的禁用条件是正在切换。 */
export function toggleTitle(enabled: boolean, pending: boolean): string {
  if (pending) return '正在切换启用状态…'
  return enabled ? '点击停用' : '点击启用'
}

/** 开关右侧的文字。 */
export function toggleText(enabled: boolean, pending: boolean): string {
  if (pending) return '切换中'
  return enabled ? '已启用' : '已停用'
}

// ============================================================
// 关联流水线
// ============================================================

type PipelineSource = Pick<PipelineTask, 'pipeline_id' | 'pipeline_name' | 'pipeline_status' | 'pipeline_enabled'>

export function pipelineDisplayName(task: Pick<PipelineTask, 'pipeline_id' | 'pipeline_name'>): string {
  return task.pipeline_name || String(task.pipeline_id)
}

export function isPipelineGone(task: Pick<PipelineTask, 'pipeline_status'>): boolean {
  return task.pipeline_status === 'deleted'
}

/** 关联流水线第二行提示，按优先级只给一条：已删除 → 未发布 → 流水线已停用；都没有为空串。 */
export function pipelineHint(task: PipelineSource): string {
  if (isPipelineGone(task)) return '已删除'
  if (task.pipeline_status && task.pipeline_status !== 'published') return '未发布'
  if (task.pipeline_enabled === false) return '流水线已停用'
  return ''
}

/** 关联流水线按钮：跳数据流水线并按名称搜索（照参考，流水线页只在进入时读 ?search=）。 */
export function pipelineLink(task: Pick<PipelineTask, 'pipeline_id' | 'pipeline_name'>): { path: string; query: { search: string } } {
  return { path: '/data/pipelines', query: { search: pipelineDisplayName(task) } }
}

// ============================================================
// 立即执行 / 全量回填
// ============================================================

/** 不可触发的原因（立即执行与全量回填共用），按顺序命中第一条；可触发为 null。 */
export function triggerBlockedReason(task: Pick<PipelineTask, 'status' | 'pipeline_status' | 'pipeline_enabled'>): string | null {
  if (task.status === 'running') return '任务正在执行'
  if (task.pipeline_status === 'deleted') return '关联流水线已删除'
  if (task.pipeline_status && task.pipeline_status !== 'published') return '关联流水线未发布'
  if (task.pipeline_enabled === false) return '关联流水线已停用'
  return null
}

export function triggerTitle(task: Pick<PipelineTask, 'status' | 'pipeline_status' | 'pipeline_enabled' | 'write_mode'>): string {
  const reason = triggerBlockedReason(task)
  return reason ? `立即执行不可用：${reason}` : `立即执行（入库方式：${writeModeLabel(task.write_mode)}）`
}

export function backfillTitle(task: Pick<PipelineTask, 'status' | 'pipeline_status' | 'pipeline_enabled'>): string {
  const reason = triggerBlockedReason(task)
  return reason ? `全量回填不可用：${reason}` : '全量回填：忽略当前水位全量拉取一次，成功后水位推进到最新'
}

// ============================================================
// 入库策略
// ============================================================

export type WriteModeTone = 'success' | 'info' | 'violet' | 'warning'

export interface WriteModeMeta {
  label: string
  desc: string
  tone: WriteModeTone
}

export const WRITE_MODE_META: Record<PipelineTaskWriteMode, WriteModeMeta> = {
  overwrite: { label: '全量覆盖', desc: '资产 = 本次流水线输出，先清空后全量写入', tone: 'success' },
  append: { label: '直接追加', desc: '本次输出直接追加到资产尾部', tone: 'info' },
  upsert: { label: '主键合并', desc: '按流水线发布契约的主键合并，可选软删除标记', tone: 'violet' },
  append_dedup: { label: '去重追加', desc: '按整行内容去重后追加，无主键防重复导入', tone: 'warning' },
}

export const WRITE_MODES = Object.keys(WRITE_MODE_META) as PipelineTaskWriteMode[]

export function writeModeMeta(mode: string | null | undefined): WriteModeMeta | null {
  return mode && mode in WRITE_MODE_META ? WRITE_MODE_META[mode as PipelineTaskWriteMode] : null
}

/** 入库方式的中文名；不认识时原样返回。 */
export function writeModeLabel(mode: string | null | undefined): string {
  return writeModeMeta(mode)?.label || mode || ''
}

/** 入库方式徽章的悬停提示：说明 + 空输出保护。 */
export function writeModeTitle(task: Pick<PipelineTask, 'write_mode' | 'skip_empty'>): string {
  return `${writeModeMeta(task.write_mode)?.desc ?? ''}；空输出保护：${task.skip_empty ? '开启（流水线输出为空时跳过写入）' : '关闭'}`
}

/** 增量徽章的悬停提示。 */
export function incrementalTitle(task: Pick<PipelineTask, 'cursor_column' | 'last_cursor_value'>): string {
  return `增量游标列：${task.cursor_column}；当前水位：${task.last_cursor_value || '（未建立，下次全量）'}`
}

// ============================================================
// 入湖结果
// ============================================================

export type ImpactView =
  | { kind: 'failed' }
  | { kind: 'unchanged' }
  | { kind: 'changes'; added: number; updated: number; deleted: number }

/** 最近一次执行对资产湖的影响：失败为「执行失败」，没有影响数据为 null，全为 0 为「无变化」。 */
export function execResultView(impact: LakeImpact | null | undefined, status: string): ImpactView | null {
  if (status === 'failed') return { kind: 'failed' }
  if (!impact) return null
  const added = impact.added ?? 0
  const updated = impact.updated ?? 0
  const deleted = impact.deleted ?? 0
  if (!added && !updated && !deleted) return { kind: 'unchanged' }
  return { kind: 'changes', added, updated, deleted }
}

export type LakeResultCell =
  | { kind: 'error'; text: string; label: string }
  | { kind: 'rows'; rowsText: string; impact: ImpactView | null }

/**
 * 入湖结果列：失败且有错误信息时只显示错误；否则第一行「产出 N 行」，
 * 有影响数据或失败（失败但没有错误信息）时第二行显示执行结果。
 */
export function lakeResultCell(task: Pick<PipelineTask, 'status' | 'last_error' | 'last_rows' | 'last_impact'>): LakeResultCell {
  if (task.status === 'failed' && task.last_error) return { kind: 'error', text: task.last_error, label: `入湖失败：${task.last_error}` }
  const showImpact = Boolean(task.last_impact) || task.status === 'failed'
  return { kind: 'rows', rowsText: `产出 ${task.last_rows ?? 0} 行`, impact: showImpact ? execResultView(task.last_impact, task.status) : null }
}

// ============================================================
// 筛选、地址参数、自动刷新
// ============================================================

export type QuickTab = '' | 'running' | 'failed' | 'disabled'

/** 快捷标签：UTabs 的值不能是空串，「全部」用 all。 */
export const QUICK_TABS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '全部', value: 'all' },
  { label: '运行中', value: 'running' },
  { label: '异常', value: 'failed' },
  { label: '已停用', value: 'disabled' },
]

export function quickTabOf(value: string | number | undefined): QuickTab {
  return value === 'running' || value === 'failed' || value === 'disabled' ? value : ''
}

export interface TaskFilters {
  tab: QuickTab
  /** 防抖后的关键词。 */
  search: string
  pipelineId: number | null
}

export const EMPTY_TASK_FILTERS: TaskFilters = { tab: '', search: '', pipelineId: null }

/** 「清除筛选」与空态分型：快捷标签、防抖后的关键词、流水线任一有值。 */
export function hasTaskFilters(filters: TaskFilters): boolean {
  return Boolean(filters.tab || filters.search || filters.pipelineId)
}

/** 列表请求参数：已停用 → enabled=false，运行中 / 异常 → status，全部不传。 */
export function taskListParams(filters: TaskFilters, page: number, pageSize: number): PipelineTaskListParams {
  return {
    search: filters.search || undefined,
    status: filters.tab === 'running' || filters.tab === 'failed' ? filters.tab : undefined,
    enabled: filters.tab === 'disabled' ? false : undefined,
    pipeline_id: filters.pipelineId ?? undefined,
    page,
    page_size: pageSize,
  }
}

/** 流水线下拉：「全部数据流水线」+「名称（任务数）」（全角括号）。 */
export function pipelineFilterItems(options: readonly PipelineTaskPipelineOption[]): Array<{ label: string; value: string }> {
  return [
    { label: '全部数据流水线', value: FILTER_ALL },
    ...options.map((option) => ({ label: `${option.name}（${option.task_count}）`, value: String(option.id) })),
  ]
}

/** 地址参数里的正整数 ID；数组取第一个，非法为 null。 */
export function queryId(raw: LocationQuery[string] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const id = Number(value)
  return id > 0 ? id : null
}

/** 改写流水线筛选的地址：有值写 pipeline_id，空值删除。 */
export function withPipelineIdQuery(query: LocationQuery, pipelineId: number | null): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  if (pipelineId) next.pipeline_id = String(pipelineId)
  else delete next.pipeline_id
  return next
}

/** 删掉若干地址参数（预选新建的 pipeline、深链的 task_id / run_id）。 */
export function withoutQueryKeys(query: LocationQuery, keys: readonly string[]): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  for (const key of keys) delete next[key]
  return next
}

/** 当前页有任一任务在执行时 10 秒刷新一次，否则 30 秒。 */
export function hasActiveTasks(tasks: readonly Pick<PipelineTask, 'status'>[]): boolean {
  return tasks.some((task) => task.status === 'running')
}

export function refreshIntervalMs(active: boolean): number {
  return active ? 10_000 : 30_000
}

export function refreshIndicator(refreshing: boolean, active: boolean): string {
  return refreshing ? '刷新中' : `${active ? 10 : 30} 秒自动刷新`
}

// ============================================================
// KPI
// ============================================================

/** 今日成功率 =（今日执行 − 今日异常）/ 今日执行，四舍五入；今日没有执行为「—」。 */
export function todaySuccessRate(stats: Pick<PipelineTaskStats, 'today_runs' | 'today_errors'> | null): string {
  const runs = stats?.today_runs ?? 0
  if (runs <= 0) return '—'
  const errors = stats?.today_errors ?? 0
  return `${Math.round(((runs - errors) / runs) * 100)}%`
}

/**
 * 5 张 KPI。纯释义的副标题（「当前任务配置」「可被计划调度」「基于今日执行结果 / 今日尚无执行」）按流水线页的做法去掉，
 * 只留带数据的「累计 N 次」。成功率按参考对字符串取真值，显示「—」时也着色。
 */
export function taskKpis(stats: PipelineTaskStats | null): KpiCard[] {
  const enabled = stats?.enabled ?? 0
  const todayRuns = stats?.today_runs ?? 0
  const todayErrors = stats?.today_errors ?? 0
  const rate = todaySuccessRate(stats)
  return [
    { key: 'total', label: '任务总数', value: stats?.total ?? 0, icon: 'i-lucide-database', tone: 'neutral', active: false, note: '', pulse: false },
    { key: 'enabled', label: '已启用', value: enabled, icon: 'i-lucide-circle-check', tone: 'success', active: enabled > 0, note: '', pulse: false },
    { key: 'today-runs', label: '今日执行', value: todayRuns, icon: 'i-lucide-activity', tone: 'primary', active: todayRuns > 0, note: `累计 ${stats?.total_runs ?? 0} 次`, pulse: false },
    { key: 'today-errors', label: '今日异常', value: todayErrors, icon: 'i-lucide-circle-alert', tone: 'error', active: todayErrors > 0, note: `累计 ${stats?.total_errors ?? 0} 次`, pulse: true },
    { key: 'success-rate', label: '今日成功率', value: rate, icon: 'i-lucide-waves', tone: 'info', active: Boolean(rate), note: '', pulse: false },
  ]
}

// ============================================================
// 侧栏：状态分布、近 7 日执行、最近执行记录
// ============================================================

/** 状态分布配色（照参考）。 */
export const STATUS_COLORS = {
  running: '#059669',
  success: '#34D399',
  failed: '#F87171',
  idle: '#CBD5E1',
} as const

/** 近 7 日柱图配色（照参考）。 */
export const TREND_COLORS = { success: '#10B981', failed: '#F87171' } as const

export interface StatusSlice {
  key: keyof typeof STATUS_COLORS
  name: string
  value: number
  color: string
}

/** 空闲数：接口给了 idle 就用，否则 total − running − failed − success（不小于 0）。 */
export function idleCount(stats: Partial<Pick<PipelineTaskStats, 'idle' | 'total' | 'running' | 'failed' | 'success'>> | null): number {
  if (stats?.idle != null) return stats.idle
  return Math.max(0, (stats?.total ?? 0) - (stats?.running ?? 0) - (stats?.failed ?? 0) - (stats?.success ?? 0))
}

/** 四类状态（图例全部显示，环图只画值大于 0 的）。 */
export function statusSlices(stats: PipelineTaskStats | null): StatusSlice[] {
  return [
    { key: 'running', name: '运行中', value: stats?.running ?? 0, color: STATUS_COLORS.running },
    { key: 'success', name: '上次成功', value: stats?.success ?? 0, color: STATUS_COLORS.success },
    { key: 'failed', name: '上次失败', value: stats?.failed ?? 0, color: STATUS_COLORS.failed },
    { key: 'idle', name: '空闲', value: idleCount(stats), color: STATUS_COLORS.idle },
  ]
}

export interface TrendData {
  /** M/D，去掉前导零。 */
  days: string[]
  successes: number[]
  failures: number[]
  successTotal: number
  failureTotal: number
  total7d: number
}

/** 近 7 日：失败夹在 [0, runs]，成功 = runs − 失败（不小于 0）。 */
export function trendChartData(trend: readonly PipelineTrendPoint[] | null | undefined): TrendData {
  const source = trend ?? []
  const days = source.map((item) => {
    const [, month, day] = item.date.split('-')
    return `${Number(month)}/${Number(day)}`
  })
  const failures = source.map((item) => Math.min(Math.max(item.errors, 0), Math.max(item.runs, 0)))
  const successes = source.map((item, index) => Math.max(item.runs - failures[index]!, 0))
  const successTotal = successes.reduce((sum, value) => sum + value, 0)
  const failureTotal = failures.reduce((sum, value) => sum + value, 0)
  return { days, successes, failures, successTotal, failureTotal, total7d: successTotal + failureTotal }
}

export interface RecentRunMeta {
  label: string
  tone: 'neutral' | 'primary' | 'success' | 'error'
}

const RECENT_RUN_META: Record<string, RecentRunMeta> = {
  pending: { label: '排队', tone: 'neutral' },
  running: { label: '执行中', tone: 'primary' },
  success: { label: '成功', tone: 'success' },
  failed: { label: '失败', tone: 'error' },
}

/** 最近执行的状态文字；不认识的状态（含 cancelled）按排队处理（照参考）。 */
export function recentRunMeta(status: string): RecentRunMeta {
  return RECENT_RUN_META[status] ?? RECENT_RUN_META.pending!
}

/** 最近执行的时间：空值为「刚刚」。 */
export function feedTime(iso: string | null | undefined): string {
  return iso ? formatTaskTime(iso) : '刚刚'
}

/** 最近执行第二行的尾巴：成功「· 输出 N 行」，失败「· 错误信息」（红色）。 */
export function recentRunTail(run: Pick<PipelineTaskRecentRun, 'status' | 'rows_out' | 'error_message'>): { text: string; error: boolean } | null {
  if (run.status === 'success') return { text: `· 输出 ${run.rows_out} 行`, error: false }
  if (run.status === 'failed') return { text: `· ${run.error_message || '执行失败'}`, error: true }
  return null
}

// ============================================================
// 确认框与报错
// ============================================================

export const TASK_LOAD_FAILED_TEXT = '任务数据加载失败，请检查服务状态后重试'
export const DEEP_LINK_FAILED_TEXT = '收件箱关联的任务已不存在或无权访问'

export function deleteTaskDescription(name: string): string {
  return `确定删除任务「${name}」？流水线本身与已入湖数据不受影响。`
}

export function backfillDescription(name: string): string {
  return `将忽略任务「${name}」当前的增量水位，完整拉取一次流水线产物；执行成功后水位推进到最新。`
}

export function backfillBlockedText(name: string): string {
  return `任务「${name}」当前不可全量回填（正在执行、流水线不可用或已被删除），请刷新后重试`
}

export function toggleFailureText(name: string, error: unknown): string {
  return `切换「${name}」启用状态失败：${errorText(error, '当前状态未变更，请稍后重试')}`
}

export function deleteFailureText(name: string, error: unknown): string {
  return `删除任务「${name}」失败：${errorText(error, '请稍后重试')}`
}
