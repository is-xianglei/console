// 编辑向导的纯逻辑：步骤可达、试运行结果合并、字段契约初始化与必填校验、校验结果的前进规则、
// 已发布流水线读最近一次成功运行的样本。

import type { DryRunResult, Pipeline, PipelineColumnDefinition, PipelineRun, ValidateDefinitionsResult, ValidationIssue } from '@/interfaces/data-integration/model'
import { FIELD_TYPES, splitPrimaryKey } from '../../../structured/field-contract'

export type WizardStep = 1 | 2 | 3 | 4

export const WIZARD_STEPS: ReadonlyArray<{ step: WizardStep; label: string }> = [
  { step: 1, label: '流水线信息' },
  { step: 2, label: '执行预览' },
  { step: 3, label: '设置主键组' },
  { step: 4, label: '确认配置' },
]

/** 步骤条：编号大于当前步不可点；第 3 步在第 2 步没拿到任何列时不可点。 */
export function isStepDisabled(step: WizardStep, current: WizardStep, hasColumns: boolean): boolean {
  return step > current || (step === 3 && !hasColumns)
}

/** 第 2 步每页 50 行，样本表最多 100 行。 */
export const DRY_RUN_PAGE_SIZE = 50
export const SAMPLE_LIMIT = 100

/** 契约字段类型：6 种，下拉直接显示英文标识。 */
export const CONTRACT_FIELD_TYPES: readonly string[] = FIELD_TYPES

const LEGACY_TYPES: Record<string, string> = {
  int: 'integer',
  bool: 'boolean',
  datetime: 'timestamp',
  str: 'string',
  number: 'float',
}

/** 旧类型归一（int→integer 等），不在词表里的一律 string。 */
export function normalizeContractType(type: string | null | undefined): string {
  const value = (type || 'string').toLowerCase()
  const mapped = LEGACY_TYPES[value] ?? value
  return CONTRACT_FIELD_TYPES.includes(mapped) ? mapped : 'string'
}

/**
 * 用原始列与已有定义合并出字段契约，匹配键为 source_key || field_key。
 * 已有定义沿用原值（名称空时用 field_key、类型归一、nullable 只有明确 false 才是 false）；新列一律 string、非主键、允许空。
 * 湖中已固化的主键列（按 field_key）自动勾为主键；主键列强制非空。不做任何类型推断。
 */
export function initColumnDefinitions(
  columns: readonly string[],
  existing: readonly PipelineColumnDefinition[] | null | undefined,
  lockedPk?: ReadonlySet<string>,
): PipelineColumnDefinition[] {
  const byKey = new Map((existing ?? []).map((item) => [item.source_key || item.field_key, item]))
  return columns.map((column) => {
    const previous = byKey.get(column)
    const definition: PipelineColumnDefinition = previous
      ? {
          source_key: previous.source_key || previous.field_key,
          field_key: previous.field_key,
          field_name: previous.field_name || previous.field_key,
          field_type: normalizeContractType(previous.field_type),
          is_primary_key: Boolean(previous.is_primary_key),
          nullable: previous.nullable !== false,
        }
      : { source_key: column, field_key: column, field_name: column, field_type: 'string', is_primary_key: false, nullable: true }
    if (lockedPk?.has(definition.field_key)) definition.is_primary_key = true
    if (definition.is_primary_key) definition.nullable = false
    return definition
  })
}

/** 已发布：契约取自 column_definitions，补 source_key、类型归一。 */
export function publishedColumnDefinitions(pipeline: Pick<Pipeline, 'column_definitions'>): PipelineColumnDefinition[] {
  return (pipeline.column_definitions ?? []).map((item) => ({
    ...item,
    source_key: item.source_key || item.field_key,
    field_type: normalizeContractType(item.field_type),
  }))
}

/** 改一格：主键列始终非空。 */
export function patchColumnDefinition(
  definitions: readonly PipelineColumnDefinition[],
  index: number,
  patch: Partial<PipelineColumnDefinition>,
): PipelineColumnDefinition[] {
  return definitions.map((item, position) => {
    if (position !== index) return item
    const next = { ...item, ...patch }
    if (next.is_primary_key) next.nullable = false
    return next
  })
}

export type RequiredContractField = 'field_key' | 'field_name' | 'field_type'

export const REQUIRED_FIELD_LABELS: Record<RequiredContractField, string> = {
  field_key: '字段标识',
  field_name: '字段名称',
  field_type: '字段类型',
}

export interface MissingField {
  rowIndex: number
  field: RequiredContractField
  sourceKey: string
}

/** 逐行逐项找出空白的必填项。 */
export function missingRequiredFields(definitions: readonly PipelineColumnDefinition[]): MissingField[] {
  const fields = Object.keys(REQUIRED_FIELD_LABELS) as RequiredContractField[]
  return definitions.flatMap((definition, rowIndex) => fields
    .filter((field) => !String(definition[field] ?? '').trim())
    .map((field) => ({ rowIndex, field, sourceKey: definition.source_key })))
}

/** 每行缺了哪些必填项（只在点过一次「校验并下一步」后显示）。 */
export function missingByRow(missing: readonly MissingField[]): Map<number, Set<RequiredContractField>> {
  const byRow = new Map<number, Set<RequiredContractField>>()
  for (const item of missing) {
    const set = byRow.get(item.rowIndex) ?? new Set<RequiredContractField>()
    set.add(item.field)
    byRow.set(item.rowIndex, set)
  }
  return byRow
}

/** 前端必填检查的报错：不发请求。 */
export function requiredFieldResult(missing: readonly MissingField[]): ValidateDefinitionsResult {
  return {
    valid: false,
    errors: missing.map((item) => ({
      field_key: item.sourceKey,
      severity: 'error',
      message: `原始列「${item.sourceKey || item.rowIndex + 1}」的${REQUIRED_FIELD_LABELS[item.field]}不能为空`,
    })),
  }
}

/** 单条错误包成校验结果（缺试运行数据、请求失败）。 */
export function failureResult(message: string): ValidateDefinitionsResult {
  return { valid: false, errors: [{ field_key: '', severity: 'error', message }] }
}

/** 校验通过且没有任何提示：直接跳到第 4 步（照参考）。 */
export function isCleanPass(result: ValidateDefinitionsResult | null): boolean {
  return Boolean(result?.valid && !result.errors.length)
}

/**
 * 能否进入第 4 步：valid 为真就行，带 warning 也可以。
 * 参考在「valid 但有 warning」时既不跳转、步骤条也不可点，用户被卡在第 3 步；这里修掉。
 */
export function canAdvanceAfterValidation(result: ValidateDefinitionsResult | null): boolean {
  return Boolean(result?.valid)
}

/** 行内错误：按 field_key 对应到行。 */
export function issueByFieldKey(result: ValidateDefinitionsResult | null): Map<string, ValidationIssue> {
  return new Map((result?.errors ?? []).map((issue) => [issue.field_key, issue]))
}

// ============================================================
// 第 2 步：试运行结果
// ============================================================

export interface MergedDryRun {
  /** 各产物的列，按出现顺序去重。 */
  columns: string[]
  sample: Record<string, unknown>[]
  /** 各产物 rows_out 之和。 */
  totalRows: number
}

export function mergeDryRun(result: DryRunResult): MergedDryRun {
  const columns: string[] = []
  const sample: Record<string, unknown>[] = []
  let totalRows = 0
  for (const output of result.outputs) {
    for (const column of output.columns) {
      if (!columns.includes(column)) columns.push(column)
    }
    if (output.sample?.length) sample.push(...output.sample)
    totalRows += output.rows_out
  }
  return { columns, sample, totalRows }
}

export function isMultiOutput(result: DryRunResult | null): boolean {
  return (result?.outputs.length ?? 0) > 1
}

/** 只有一个产物且主键来自资产湖时，返回湖中已固化的主键（逗号分隔），否则空串。 */
export function lakeDeclaredPk(result: DryRunResult | null): string {
  const only = result && result.outputs.length === 1 ? result.outputs[0] : undefined
  return only && only.pk_source === 'lake' ? only.pk : ''
}

export function lakePkColumns(result: DryRunResult | null): Set<string> {
  return new Set(splitPrimaryKey(lakeDeclaredPk(result)))
}

/** 第 2 步顶行：总行数超过展示行数时注明默认展示前几行。 */
export function previewSummary(totalRows: number, sampleCount: number): string {
  const shown = Math.min(sampleCount, SAMPLE_LIMIT)
  return totalRows > shown
    ? `共 ${totalRows.toLocaleString('zh-CN')} 行，默认展示前 ${shown} 行`
    : `共 ${totalRows.toLocaleString('zh-CN')} 行`
}

/** 有入湖预检错误或警告的产物。 */
export function hasGateNotices(result: DryRunResult | null): boolean {
  return (result?.outputs ?? []).some((output) => Boolean(output.gate_error) || output.warnings.length > 0)
}

export interface LastRunSample {
  at: string | null
  columns: string[]
  sample: Record<string, unknown>[]
}

interface RunOutputMeta {
  output_sample?: Record<string, unknown>[]
  output_columns?: string[]
}

/**
 * 已发布：取第一条 status=success 且有 stats 的运行，读 stats.meta.outputs[0] 的样本与列
 * （缺列名时取样本第一行的键）。没有成功记录或样本为空时为 null。
 */
export function lastSuccessfulSample(runs: readonly PipelineRun[]): LastRunSample | null {
  const run = runs.find((item) => item.status === 'success' && item.stats)
  if (!run) return null
  const meta = (run.stats as { meta?: { outputs?: RunOutputMeta[] } } | null)?.meta
  const first = Array.isArray(meta?.outputs) ? meta.outputs[0] : undefined
  if (!first?.output_sample?.length) return null
  const columns = first.output_columns?.length ? first.output_columns : Object.keys(first.output_sample[0] ?? {})
  return { at: run.finished_at || run.started_at, columns, sample: first.output_sample }
}

/** 名称或描述改过（关闭前要确认）。 */
export function isInfoDirty(name: string, description: string, pipeline: Pick<Pipeline, 'name' | 'description'>): boolean {
  return name !== (pipeline.name || '') || description !== (pipeline.description || '')
}
