// 执行记录（任务抽屉、全部历史弹窗、审计明细）的纯逻辑：状态与触发方式、筛选与日期换算、计数与页码、
// 两种耗时格式、入湖变化标记、深链记录重建、审计明细的各段文案、更新样本的变化列。

import type { PipelineTaskGlobalHistoryParams, PipelineTaskHistoryParams } from '@/interfaces/data-integration/api'
import type {
  LakeImpact,
  LakeImpactDetail,
  PipelineTaskConfigSnapshot,
  PipelineTaskRun,
  PipelineTaskRunAudit,
  PipelineTaskRunStatus,
  PipelineTaskTriggerType,
} from '@/interfaces/data-integration/model'
import { toCellText } from '../../structured/field-contract'
import { formatRunDuration } from '../pipeline-model'
import { FILTER_ALL, formatTaskTime, writeModeLabel } from './task-model'

export const RUN_PAGE_SIZES = [10, 20, 50]
export const RUN_DEFAULT_PAGE_SIZE = 10

// ============================================================
// 状态与触发方式
// ============================================================

export type RunTone = 'neutral' | 'info' | 'success' | 'error' | 'warning'

export interface RunStatusMeta {
  label: string
  icon: string
  tone: RunTone
  /** 图标旋转（执行中）。 */
  spin: boolean
}

const RUN_STATUS_META: Record<PipelineTaskRunStatus, RunStatusMeta> = {
  pending: { label: '排队中', icon: 'i-lucide-clock', tone: 'neutral', spin: false },
  running: { label: '执行中', icon: 'i-lucide-loader-circle', tone: 'info', spin: true },
  success: { label: '成功', icon: 'i-lucide-circle-check', tone: 'success', spin: false },
  failed: { label: '失败', icon: 'i-lucide-circle-x', tone: 'error', spin: false },
  cancelled: { label: '已取消', icon: 'i-lucide-circle-x', tone: 'warning', spin: false },
}

function knownRunMeta(status: string): RunStatusMeta | undefined {
  return status in RUN_STATUS_META ? RUN_STATUS_META[status as PipelineTaskRunStatus] : undefined
}

/** 任务抽屉里的状态：不认识的按执行中显示（照参考）。 */
export function drawerRunMeta(status: string): RunStatusMeta {
  return knownRunMeta(status) ?? RUN_STATUS_META.running
}

/** 全部历史里的状态：不认识的按排队中显示（照参考）。 */
export function globalRunMeta(status: string): RunStatusMeta {
  return knownRunMeta(status) ?? RUN_STATUS_META.pending
}

const TRIGGER_LABEL: Record<string, string> = { manual: '手动', scheduled: '定时' }

/** 触发方式：手动 / 定时，其余原样。 */
export function triggerLabel(trigger: string): string {
  return TRIGGER_LABEL[trigger] || trigger
}

// ============================================================
// 筛选
// ============================================================

export const RUN_STATUS_FILTER_ITEMS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '全部状态', value: FILTER_ALL },
  { label: '排队中', value: 'pending' },
  { label: '执行中', value: 'running' },
  { label: '成功', value: 'success' },
  { label: '失败', value: 'failed' },
  { label: '已取消', value: 'cancelled' },
]

export const TRIGGER_FILTER_ITEMS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '全部方式', value: FILTER_ALL },
  { label: '手动', value: 'manual' },
  { label: '定时', value: 'scheduled' },
]

export function runStatusFilterOf(value: string): PipelineTaskRunStatus | '' {
  return value in RUN_STATUS_META ? value as PipelineTaskRunStatus : ''
}

export function triggerFilterOf(value: string): PipelineTaskTriggerType | '' {
  return value === 'manual' || value === 'scheduled' ? value : ''
}

export interface RunFilters {
  status: PipelineTaskRunStatus | ''
  trigger: PipelineTaskTriggerType | ''
  /** YYYY-MM-DD。 */
  dateFrom: string
  dateTo: string
}

export const EMPTY_RUN_FILTERS: RunFilters = { status: '', trigger: '', dateFrom: '', dateTo: '' }

export function hasRunFilters(filters: RunFilters): boolean {
  return Boolean(filters.status || filters.trigger || filters.dateFrom || filters.dateTo)
}

/** 开始日期按上海时区当天 00:00:00 换算成 ISO；空串为 undefined。 */
export function dayStartIso(date: string): string | undefined {
  return date ? new Date(`${date}T00:00:00+08:00`).toISOString() : undefined
}

/** 结束日期按上海时区当天 23:59:59.999 换算成 ISO；空串为 undefined。 */
export function dayEndIso(date: string): string | undefined {
  return date ? new Date(`${date}T23:59:59.999+08:00`).toISOString() : undefined
}

/** 单任务执行记录的请求参数。 */
export function runHistoryParams(filters: RunFilters, page: number, pageSize: number): PipelineTaskHistoryParams {
  return {
    page,
    page_size: pageSize,
    status: filters.status || undefined,
    trigger_type: filters.trigger || undefined,
    created_from: dayStartIso(filters.dateFrom),
    created_to: dayEndIso(filters.dateTo),
  }
}

/** 全部执行记录的请求参数：多一个关键词与流水线。 */
export function globalHistoryParams(filters: RunFilters & { search: string; pipelineId: number | null }, page: number, pageSize: number): PipelineTaskGlobalHistoryParams {
  return {
    ...runHistoryParams(filters, page, pageSize),
    search: filters.search || undefined,
    pipeline_id: filters.pipelineId ?? undefined,
  }
}

// ============================================================
// 计数与页码
// ============================================================

export function totalPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}

/** 「显示 a–b / total」（全角破折号）。 */
export function rangeText(page: number, pageSize: number, total: number): string {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1
  const end = Math.min(total, page * pageSize)
  return `显示 ${start}–${end} / ${total}`
}

// ============================================================
// 耗时
// ============================================================

/** 任务抽屉的执行耗时：「1m5s」，中间没有空格；缺起止为「-」。 */
export function drawerDuration(start: string | null | undefined, end: string | null | undefined): string {
  return formatRunDuration(start, end)
}

/** 全部历史的耗时：「1m 5s」，中间有空格；缺起止或为负为「—」。 */
export function globalDuration(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return '—'
  const ms = new Date(end).getTime() - new Date(start).getTime()
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

// ============================================================
// 列表项
// ============================================================

/** 空输出保护跳过了入库。 */
export function isRunSkipped(run: Pick<PipelineTaskRun, 'skipped_outputs'>): boolean {
  return (run.skipped_outputs?.length ?? 0) > 0
}

export interface ImpactMark {
  text: string
  tone: 'success' | 'warning' | 'error'
}

/** 「+N」「~N」「-N」，每项只在大于 0 时出现。 */
export function impactMarks(impact: LakeImpact | null | undefined): ImpactMark[] {
  if (!impact) return []
  const marks: ImpactMark[] = []
  if (impact.added > 0) marks.push({ text: `+${impact.added}`, tone: 'success' })
  if (impact.updated > 0) marks.push({ text: `~${impact.updated}`, tone: 'warning' })
  if (impact.deleted > 0) marks.push({ text: `-${impact.deleted}`, tone: 'error' })
  return marks
}

export type GlobalImpactView = { kind: 'unrecorded' } | { kind: 'zero' } | { kind: 'changes'; marks: ImpactMark[] }

/** 全部历史的入湖变化：没有记录「未记录」，全为 0「无变更」，否则 +N / ~N / -N。 */
export function globalImpactView(impact: LakeImpact | null | undefined): GlobalImpactView {
  if (!impact) return { kind: 'unrecorded' }
  if (impact.added === 0 && impact.updated === 0 && impact.deleted === 0) return { kind: 'zero' }
  return { kind: 'changes', marks: impactMarks(impact) }
}

/** 任务抽屉列表项第二行的尾巴：成功且没跳过时「· 输出 N 行」，有湖内行数再接「 · 湖内共 N 行」。 */
export function runRowsTail(run: Pick<PipelineTaskRun, 'status' | 'skipped_outputs' | 'rows_out' | 'lake_rows'>): string {
  if (run.status !== 'success' || isRunSkipped(run)) return ''
  return `· 输出 ${run.rows_out} 行${run.lake_rows != null ? ` · 湖内共 ${run.lake_rows} 行` : ''}`
}

/** 任务抽屉与审计明细的时间：空值「-」。 */
export function runTime(iso: string | null | undefined): string {
  return formatTaskTime(iso, { fallback: '-' })
}

/** 全部历史的执行时间：开始时间，没有就用创建时间，带秒；都没有为「—」。 */
export function globalRunTime(run: Pick<PipelineTaskRun, 'started_at' | 'created_at'>): string {
  return formatTaskTime(run.started_at || run.created_at, { seconds: true })
}

// ============================================================
// run_id 深链
// ============================================================

/** 用审计明细组装一条执行记录（深链的那次执行不在当前页时插到最前面）。 */
export function runFromAudit(audit: PipelineTaskRunAudit): PipelineTaskRun {
  return {
    id: audit.id,
    status: audit.status,
    trigger_type: audit.trigger_type,
    created_at: audit.created_at,
    started_at: audit.started_at,
    finished_at: audit.finished_at,
    rows_in: audit.rows_in,
    rows_out: audit.rows_out,
    lake_rows: audit.lake_rows,
    write_mode: audit.write_mode,
    skipped_outputs: audit.outputs
      .filter((output) => output.skipped)
      .map((output) => ({ curated_dataset_id: output.curated_dataset_id, reason: output.skipped })),
    curated_dataset_ids: audit.outputs.flatMap((output) => (output.curated_dataset_id != null ? [output.curated_dataset_id] : [])),
    lake_impact: audit.lake_impact,
    config_snapshot: audit.config_snapshot,
    error_message: audit.error_message,
  }
}

/** 列表里没有深链记录时把它放到最前面。 */
export function withLinkedRun(items: readonly PipelineTaskRun[], linked: PipelineTaskRun | null): PipelineTaskRun[] {
  return linked && !items.some((item) => item.id === linked.id) ? [linked, ...items] : [...items]
}

// ============================================================
// 审计明细
// ============================================================

export interface AuditRow {
  label: string
  value: string
  mono?: boolean
}

/** 增量水位：「箭头前 → 箭头后」；没有声明游标时为 null。 */
export function watermarkText(audit: Pick<PipelineTaskRunAudit, 'run_params' | 'watermark_after'>): string | null {
  const params = audit.run_params
  if (!params?.cursor_column) return null
  const before = params.full_refresh ? '（全量回填）' : (params.cursor_since || '（首次全量）')
  return `${before} → ${audit.watermark_after || '未推进'}`
}

/** 「执行信息」段。 */
export function auditInfoRows(audit: PipelineTaskRunAudit): AuditRow[] {
  const rows: AuditRow[] = [{ label: '开始时间', value: runTime(audit.started_at) }]
  if (audit.finished_at) rows.push({ label: '结束时间', value: runTime(audit.finished_at) })
  rows.push(
    { label: '执行耗时', value: drawerDuration(audit.started_at, audit.finished_at) },
    { label: '触发方式', value: triggerLabel(audit.trigger_type) },
    { label: '流水线输入', value: `${audit.rows_in} 行` },
    { label: '流水线产物', value: `${audit.rows_out} 行` },
  )
  const watermark = watermarkText(audit)
  if (watermark) rows.push({ label: '增量水位', value: watermark, mono: true })
  return rows
}

/** 「调用的流水线」段：名称（带版本）与「领域 · 状态」。 */
export function auditPipelineLine(pipeline: PipelineTaskRunAudit['pipeline']): { name: string; meta: string } {
  return {
    name: `${pipeline.name}${pipeline.version ? ` (v${pipeline.version})` : ''}`,
    meta: `${pipeline.domain || '通用'} · ${pipeline.status}`,
  }
}

/** 调度方式文案（表单汇总、配置快照共用）。 */
export function scheduleSummary(scheduleType: string | null | undefined, cron: string | null | undefined, seconds: number | null | undefined): string {
  if (scheduleType === 'MANUAL') return '手动触发'
  if (scheduleType === 'CRON') return `Cron: ${cron || '-'}`
  return `每 ${seconds || 0} 秒`
}

/** 「执行时配置快照」段。 */
export function snapshotRows(config: PipelineTaskConfigSnapshot): AuditRow[] {
  const rows: AuditRow[] = [{ label: '入库方式', value: config.write_mode ? writeModeLabel(config.write_mode) : '-' }]
  if (config.primary_key) rows.push({ label: '主键', value: config.primary_key, mono: true })
  if (config.soft_delete_column) rows.push({ label: '软删除列', value: config.soft_delete_column, mono: true })
  if (config.cursor_column) rows.push({ label: '增量游标', value: config.cursor_column + (config.full_refresh ? '（当次全量回填）' : ''), mono: true })
  rows.push(
    { label: '空输出保护', value: config.skip_empty ? '开启' : '关闭' },
    { label: '调度方式', value: scheduleSummary(config.schedule_type, config.cron_expression, config.interval_seconds) },
  )
  return rows
}

/** 「原始入湖影响」的识别方式。 */
export function impactKeyText(impact: Pick<LakeImpactDetail, 'keyed_by'>): string {
  return impact.keyed_by ? `（按主键 ${impact.keyed_by.join(',')} 识别）` : '（按整行内容比对）'
}

/** 「入库前 N 行 → 入库后 N 行（未变 N 行）」。 */
export function impactTotalsText(impact: Pick<LakeImpactDetail, 'total_before' | 'total_after' | 'unchanged_count'>): string {
  return `入库前 ${impact.total_before} 行 → 入库后 ${impact.total_after} 行（未变 ${impact.unchanged_count} 行）`
}

/** 样本表的列：优先产物的输出列，没有就按样本里出现过的键。 */
export function sampleColumns(rows: readonly Record<string, unknown>[], fallback: readonly string[] | null | undefined): string[] {
  if (fallback?.length) return [...fallback]
  const seen: string[] = []
  for (const row of rows) {
    for (const key of Object.keys(row)) if (!seen.includes(key)) seen.push(key)
  }
  return seen
}

export interface UpdatedPairView {
  /** 「k=v, k=v」主键定位；没有主键为空串。 */
  locator: string
  changes: Array<{ key: string; before: string; after: string }>
}

/** 更新样本只列发生变化的列，空值显示「∅」。 */
export function updatedPairView(pair: { before: Record<string, unknown>; after: Record<string, unknown> }, pk: readonly string[] | null): UpdatedPairView {
  const keys = Array.from(new Set([...Object.keys(pair.before), ...Object.keys(pair.after)]))
  const changes = keys
    .filter((key) => toCellText(pair.before[key]) !== toCellText(pair.after[key]))
    .map((key) => ({ key, before: toCellText(pair.before[key]) || '∅', after: toCellText(pair.after[key]) || '∅' }))
  const locator = (pk ?? []).map((key) => `${key}=${toCellText(pair.after[key] ?? pair.before[key])}`).join(', ')
  return { locator, changes }
}
