// 新建 / 编辑任务弹窗的纯逻辑：默认值、主键漂移判定、分步校验、字段契约表、候选流水线卡片、
// 汇总行与「预期效果」文案、提交体。

import type { PipelineTaskPayload } from '@/interfaces/data-integration/api'
import type {
  PipelineTask,
  PipelineTaskScheduleType,
  PipelineTaskWriteMode,
  SelectableCuratedDataset,
  SelectablePipeline,
  SelectablePipelineColumn,
} from '@/interfaces/data-integration/model'
import { splitPrimaryKey } from '../../../../structured/field-contract'
import { scheduleSummary } from '../../history-model'
import { WRITE_MODE_META } from '../../task-model'

export const TASK_FORM_STEPS = ['基本信息', '选择流水线', '设置入库方式', '调度设置', '确认配置'] as const

/** 0～4，对应 TASK_FORM_STEPS。 */
export type TaskFormStep = 0 | 1 | 2 | 3 | 4

export const LAST_FORM_STEP: TaskFormStep = 4

/** 下拉里「不使用 / 每次全量」的值：Select 不接受空串，表单里存空串。 */
export const SELECT_NONE = '__none__'

export interface TaskForm {
  name: string
  description: string
  /** 没选时为 null。 */
  pipeline_id: number | null
  write_mode: PipelineTaskWriteMode
  soft_delete_column: string
  cursor_column: string
  skip_empty: boolean
  schedule_type: PipelineTaskScheduleType
  cron_expression: string
  interval_seconds: number
  enabled: boolean
}

/** 新建的默认值；编辑时全部取自任务（游标为空时填空串）。 */
export function defaultTaskForm(initialTask: PipelineTask | null, initialPipelineId: number | null): TaskForm {
  if (initialTask) {
    return {
      name: initialTask.name,
      description: initialTask.description,
      pipeline_id: initialTask.pipeline_id,
      write_mode: initialTask.write_mode,
      soft_delete_column: initialTask.soft_delete_column,
      cursor_column: initialTask.cursor_column ?? '',
      skip_empty: initialTask.skip_empty,
      schedule_type: initialTask.schedule_type,
      cron_expression: initialTask.cron_expression,
      interval_seconds: initialTask.interval_seconds,
      enabled: initialTask.enabled,
    }
  }
  return {
    name: '',
    description: '',
    pipeline_id: initialPipelineId,
    write_mode: 'overwrite',
    soft_delete_column: '',
    cursor_column: '',
    skip_empty: true,
    schedule_type: 'MANUAL',
    cron_expression: '',
    interval_seconds: 3600,
    enabled: true,
  }
}

/** 提交体：整张表单（照参考，切换模式时软删除列不清空，照样带上）。 */
export function taskPayload(form: TaskForm): PipelineTaskPayload {
  return {
    name: form.name,
    description: form.description,
    pipeline_id: form.pipeline_id ?? 0,
    write_mode: form.write_mode,
    soft_delete_column: form.soft_delete_column,
    cursor_column: form.cursor_column,
    skip_empty: form.skip_empty,
    schedule_type: form.schedule_type,
    cron_expression: form.cron_expression,
    interval_seconds: form.interval_seconds,
    enabled: form.enabled,
  }
}

/**
 * 主键漂移：湖中成品集已固化的主键与流水线契约主键都不为空，且按逗号拆分、去空白后的序列不同。
 * 主键唯一权威源是发布契约，湖中值只用于发现历史漂移。
 */
export function isPkMismatch(declaredPk: string, contractPk: string): boolean {
  if (!declaredPk.trim() || !contractPk.trim()) return false
  return splitPrimaryKey(declaredPk).join('\u0000') !== splitPrimaryKey(contractPk).join('\u0000')
}

export interface StepContext {
  form: TaskForm
  /** 契约主键（去首尾空白）。 */
  contractPk: string
  pkMismatch: boolean
}

/** 单步校验，返回报错原文；通过为 null。 */
export function validateStep(step: number, context: StepContext): string | null {
  const { form } = context
  if (step === 0 && !form.name.trim()) return '请填写任务名称'
  if (step === 0 && !form.description.trim()) return '请填写任务描述'
  if (step === 1 && !form.pipeline_id) return '请选择一条已发布且已启用的流水线'
  if (step === 2 && context.pkMismatch) return '资产湖主键与流水线发布契约不一致，请先修复契约漂移后再创建任务'
  if (step === 2 && form.write_mode === 'upsert' && !context.contractPk) return '「主键合并」要求流水线在发布契约中声明主键'
  if (step === 3) {
    if (form.schedule_type === 'CRON' && !form.cron_expression.trim()) return '请填写 Cron 表达式'
    if (form.schedule_type === 'INTERVAL' && (!form.interval_seconds || form.interval_seconds < 10)) return '间隔必须 ≥ 10 秒'
  }
  return null
}

/** 提交前按 0→3 依次校验，遇到第一个失败就返回那一步与报错。 */
export function firstInvalidStep(context: StepContext): { step: TaskFormStep; error: string } | null {
  for (const step of [0, 1, 2, 3] as const) {
    const error = validateStep(step, context)
    if (error) return { step, error }
  }
  return null
}

/** 间隔秒数输入框的取值：parseInt，非数字为 0（照参考）。 */
export function parseIntervalInput(value: string | number): number {
  return Number.parseInt(String(value), 10) || 0
}

// ============================================================
// 第 2 步：候选流水线
// ============================================================

/** 当前预览的成品集：按 ID 找，找不到用第一个；没有成品集为 null。 */
export function activeCuratedOf(pipeline: SelectablePipeline | null, curatedId: number | null): SelectableCuratedDataset | null {
  const list = pipeline?.curated_datasets ?? []
  return list.find((item) => item.id === curatedId) ?? list[0] ?? null
}

export interface PipelineCardMeta {
  /** 「字段契约（主键 x）」「字段契约」；没有契约为空串。 */
  contract: string
  /** 「N 个成品集」；没有成品集为空串。 */
  curated: string
  /** 「已产出 N 行」或「尚未产出数据 · 首次入湖由任务完成」。 */
  output: string
  hasOutput: boolean
}

export function pipelineCardMeta(pipeline: SelectablePipeline): PipelineCardMeta {
  const contract = pipeline.contract ? `字段契约${pipeline.contract.primary_key ? `（主键 ${pipeline.contract.primary_key}）` : ''}` : ''
  const count = pipeline.curated_datasets.length
  if (!count) return { contract, curated: '', output: '尚未产出数据 · 首次入湖由任务完成', hasOutput: false }
  return { contract, curated: `${count} 个成品集`, output: `已产出 ${pipeline.total_rows.toLocaleString()} 行`, hasOutput: true }
}

/**
 * 完整字段契约：有契约列直接用；没有时用各成品集的列合成并按列名去重，
 * 中文名取列名，主键取成品集的 primary_key，非主键列允许为空。
 */
export function schemaColumns(pipeline: SelectablePipeline): SelectablePipelineColumn[] {
  const contractColumns = pipeline.contract?.columns ?? []
  if (contractColumns.length) return contractColumns
  const pk = new Set(pipeline.curated_datasets.flatMap((dataset) => splitPrimaryKey(dataset.primary_key)))
  const seen = new Set<string>()
  const columns: SelectablePipelineColumn[] = []
  for (const dataset of pipeline.curated_datasets) {
    for (const column of dataset.columns) {
      if (seen.has(column.name)) continue
      seen.add(column.name)
      columns.push({ name: column.name, field_name: column.name, type: column.type, is_primary_key: pk.has(column.name), nullable: !pk.has(column.name) })
    }
  }
  return columns
}

/** 成品集下拉的一项：「名称（N 行）」。 */
export function curatedOptionLabel(dataset: Pick<SelectableCuratedDataset, 'name' | 'rowcount'>): string {
  return `${dataset.name}（${dataset.rowcount} 行）`
}

/** 软删除列 / 游标列下拉的一项：「中文名（列名）」。 */
export function columnOptionLabel(column: Pick<SelectablePipelineColumn, 'name' | 'field_name'>): string {
  return `${column.field_name}（${column.name}）`
}

/** 软删除列 / 游标列下拉：首项「不使用 / 每次全量」，其余为契约列。 */
export function columnSelectItems(columns: readonly SelectablePipelineColumn[], noneLabel: string): Array<{ label: string; value: string }> {
  return [{ label: noneLabel, value: SELECT_NONE }, ...columns.map((column) => ({ label: columnOptionLabel(column), value: column.name }))]
}

/** 成品集分页预览的页数（每页 10 行）。 */
export const PREVIEW_PAGE_SIZE = 10

// ============================================================
// 第 3、4 步：入库方式卡片、调度方式卡片
// ============================================================

/** 入库方式卡片的说明；主键合并在契约没有主键时禁用并追加原因。 */
export function writeModeCardDesc(mode: PipelineTaskWriteMode, disabled: boolean): string {
  const desc = WRITE_MODE_META[mode].desc
  return disabled ? `${desc}（流水线未声明主键）` : desc
}

export const SCHEDULE_CARDS: ReadonlyArray<{ value: PipelineTaskScheduleType; title: string; desc: string }> = [
  { value: 'MANUAL', title: '手动触发', desc: '仅在任务池手动执行' },
  { value: 'CRON', title: 'Cron 定时', desc: '按 Cron 表达式定时执行' },
  { value: 'INTERVAL', title: '固定间隔', desc: '每 N 秒执行一次' },
]

// ============================================================
// 第 5 步：确认配置
// ============================================================

export interface SummaryContext {
  form: TaskForm
  pipeline: SelectablePipeline | null
  contractPk: string
  isEdit: boolean
}

export interface SummaryRow {
  label: string
  /** 空值显示「-」。 */
  value: string
  mono: boolean
}

function curatedNames(pipeline: SelectablePipeline | null): string[] {
  return (pipeline?.curated_datasets ?? []).map((item) => item.name)
}

/** 汇总行；软删除列只在主键合并且有值时出现。 */
export function summaryRows(context: SummaryContext): SummaryRow[] {
  const { form, pipeline, contractPk, isEdit } = context
  const names = curatedNames(pipeline)
  const rows: SummaryRow[] = [
    { label: '任务名', value: form.name, mono: false },
    { label: '任务描述', value: form.description, mono: false },
    { label: '流水线', value: pipeline ? `${pipeline.name}${pipeline.version ? ` (v${pipeline.version})` : ''}` : '-', mono: false },
    { label: '产出资产', value: names.length ? names.join('、') : '-', mono: false },
    { label: '入库方式', value: WRITE_MODE_META[form.write_mode].label, mono: false },
    { label: '主键（流水线契约）', value: contractPk || '未声明（无主键模式）', mono: true },
  ]
  if (form.write_mode === 'upsert' && form.soft_delete_column) rows.push({ label: '软删除列', value: form.soft_delete_column, mono: true })
  rows.push(
    { label: '增量游标', value: form.cursor_column ? `${form.cursor_column}（增量拉取）` : '未声明（每次全量）', mono: Boolean(form.cursor_column) },
    { label: '空输出保护', value: form.skip_empty ? '开启' : '关闭', mono: false },
    { label: '调度', value: scheduleSummary(form.schedule_type, form.cron_expression, form.interval_seconds), mono: false },
    { label: isEdit ? '保存后状态' : '创建后状态', value: form.enabled ? '立即启用' : '停用', mono: false },
  )
  return rows
}

/** 「预期效果」的自然语言描述（照参考逐字拼接）。 */
export function buildEffectText(context: SummaryContext): string {
  const { form, pipeline, contractPk, isEdit } = context
  const pipelineName = pipeline ? `「${pipeline.name}${pipeline.version ? ` v${pipeline.version}` : ''}」` : '所选流水线'
  const schedule = form.schedule_type === 'MANUAL'
    ? '在任务池手动点击「执行」时触发'
    : form.schedule_type === 'CRON'
      ? `按 Cron 表达式「${form.cron_expression || '-'}」定时自动触发`
      : `每隔 ${form.interval_seconds || 0} 秒自动触发一次`
  const modeLabel = WRITE_MODE_META[form.write_mode].label
  const names = curatedNames(pipeline)
  const targets = names.length ? names.map((name) => `「${name}」`).join('、') : '其成品数据集'
  const modeDetail = form.write_mode === 'upsert'
    ? `按流水线契约主键（${contractPk || '未声明'}）识别同一条记录并保留最新${form.soft_delete_column ? `，依据「${form.soft_delete_column}」处理逻辑删除` : ''}`
    : form.write_mode === 'overwrite'
      ? '先清空再写入本次全部产物（全量覆盖）'
      : form.write_mode === 'append'
        ? '直接追加到已有数据尾部'
        : '按整行内容去重后追加'
  const guard = form.skip_empty
    ? '若某次运行产出 0 行，将自动跳过入库、保护资产不被误清空。'
    : '未开启空输出保护：即使产出 0 行也会执行入库（可能清空资产），请谨慎。'
  const cursor = form.cursor_column ? `源端按游标列「${form.cursor_column}」每次只拉取上次水位之后的新数据（漏数可手动全量回填）。` : ''
  const action = isEdit ? '保存后' : '创建后'
  const enable = form.enabled ? `${action}任务立即启用并纳入调度。` : `${action}任务处于停用状态，需手动启用后才会调度。`
  return `任务将${schedule}，运行流水线${pipelineName}；每次把最终产物以【${modeLabel}】方式写入 ${targets}（${modeDetail}）。${cursor}${guard}${enable}`
}
