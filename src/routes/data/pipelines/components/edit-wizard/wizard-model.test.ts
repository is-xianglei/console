import { describe, expect, it } from 'vitest'
import type { DryRunOutput, DryRunResult, PipelineColumnDefinition, PipelineRun } from '@/interfaces/data-integration/model'
import {
  CONTRACT_FIELD_TYPES,
  WIZARD_STEPS,
  canAdvanceAfterValidation,
  failureResult,
  hasGateNotices,
  initColumnDefinitions,
  isCleanPass,
  isInfoDirty,
  isMultiOutput,
  isStepDisabled,
  issueByFieldKey,
  lakeDeclaredPk,
  lakePkColumns,
  lastSuccessfulSample,
  mergeDryRun,
  missingByRow,
  missingRequiredFields,
  normalizeContractType,
  patchColumnDefinition,
  previewSummary,
  publishedColumnDefinitions,
  requiredFieldResult,
} from './wizard-model'

function definition(patch: Partial<PipelineColumnDefinition> = {}): PipelineColumnDefinition {
  return { source_key: 'id', field_key: 'id', field_name: 'id', field_type: 'string', is_primary_key: false, nullable: true, ...patch }
}

function output(patch: Partial<DryRunOutput> = {}): DryRunOutput {
  return { dataset_name: '订单 curated', dataset_exists: false, rows_out: 2, columns: ['id', 'name'], sample: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }], gate_error: null, pk: '', pk_source: '', warnings: [], drift: null, ...patch }
}

function dryRun(outputs: DryRunOutput[]): DryRunResult {
  return { dry_run_id: 'uuid-1', engine: 'python', rows_in: 2, rows_out: 2, outputs }
}

describe('步骤条', () => {
  it('四步照参考命名；大于当前步不可点，第 3 步要先有列', () => {
    expect(WIZARD_STEPS.map((step) => step.label)).toEqual(['流水线信息', '执行预览', '设置主键组', '确认配置'])
    expect(isStepDisabled(2, 1, true)).toBe(true)
    expect(isStepDisabled(1, 3, true)).toBe(false)
    expect(isStepDisabled(3, 4, false)).toBe(true)
    expect(isStepDisabled(3, 4, true)).toBe(false)
  })

  it('名称或描述改过才算脏', () => {
    expect(isInfoDirty('a', '', { name: 'a', description: undefined })).toBe(false)
    expect(isInfoDirty('a', 'x', { name: 'a', description: '' })).toBe(true)
  })
})

describe('字段契约初始化', () => {
  it('6 种类型直接用英文标识；旧类型归一，未知一律 string', () => {
    expect(CONTRACT_FIELD_TYPES).toEqual(['string', 'integer', 'float', 'boolean', 'timestamp', 'json'])
    expect(normalizeContractType('INT')).toBe('integer')
    expect(normalizeContractType('bool')).toBe('boolean')
    expect(normalizeContractType('datetime')).toBe('timestamp')
    expect(normalizeContractType('number')).toBe('float')
    expect(normalizeContractType('decimal')).toBe('string')
    expect(normalizeContractType(null)).toBe('string')
  })

  it('新列默认 string、非主键、允许空，不做类型推断', () => {
    expect(initColumnDefinitions(['amount'], null)).toEqual([
      { source_key: 'amount', field_key: 'amount', field_name: 'amount', field_type: 'string', is_primary_key: false, nullable: true },
    ])
  })

  it('已有定义按 source_key || field_key 匹配并沿用；主键列强制非空', () => {
    const existing = [
      definition({ source_key: '', field_key: 'id', field_name: '', field_type: 'int', is_primary_key: true, nullable: true }),
      definition({ source_key: '名称', field_key: 'name', field_name: '名称', nullable: false }),
    ]
    expect(initColumnDefinitions(['id', '名称', 'extra'], existing)).toEqual([
      { source_key: 'id', field_key: 'id', field_name: 'id', field_type: 'integer', is_primary_key: true, nullable: false },
      { source_key: '名称', field_key: 'name', field_name: '名称', field_type: 'string', is_primary_key: false, nullable: false },
      { source_key: 'extra', field_key: 'extra', field_name: 'extra', field_type: 'string', is_primary_key: false, nullable: true },
    ])
  })

  it('湖中已固化的主键自动勾选（按 field_key）', () => {
    const defs = initColumnDefinitions(['id', 'name'], null, new Set(['id']))
    expect(defs[0]).toMatchObject({ is_primary_key: true, nullable: false })
    expect(defs[1]).toMatchObject({ is_primary_key: false })
  })

  it('已发布的契约补 source_key、类型归一', () => {
    expect(publishedColumnDefinitions({ column_definitions: [definition({ source_key: '', field_key: 'x', field_type: 'str' })] })).toEqual([
      definition({ source_key: 'x', field_key: 'x', field_type: 'string' }),
    ])
    expect(publishedColumnDefinitions({ column_definitions: null })).toEqual([])
  })

  it('改一格：勾主键时允许空被关掉', () => {
    const next = patchColumnDefinition([definition(), definition({ source_key: 'b' })], 1, { is_primary_key: true })
    expect(next[1]).toMatchObject({ is_primary_key: true, nullable: false })
    expect(next[0]).toEqual(definition())
  })
})

describe('必填与校验结果', () => {
  it('逐行找空白必填项，报错文案带原始列名（缺列名时用行号）', () => {
    const defs = [definition({ field_key: ' ', field_name: '' }), definition({ source_key: '', field_type: '' })]
    const missing = missingRequiredFields(defs)
    expect(missing.map((item) => [item.rowIndex, item.field])).toEqual([[0, 'field_key'], [0, 'field_name'], [1, 'field_type']])
    expect(missingByRow(missing).get(0)).toEqual(new Set(['field_key', 'field_name']))
    expect(requiredFieldResult(missing).errors.map((item) => item.message)).toEqual([
      '原始列「id」的字段标识不能为空',
      '原始列「id」的字段名称不能为空',
      '原始列「2」的字段类型不能为空',
    ])
  })

  it('校验通过且无提示才自动跳；带 warning 但 valid 也允许进入第 4 步（参考在这里卡住）', () => {
    const clean = { valid: true, errors: [] }
    const warned = { valid: true, errors: [{ field_key: 'id', severity: 'warning' as const, message: '主键与资产湖不一致' }] }
    const failed = { valid: false, errors: [{ field_key: 'id', severity: 'error' as const, message: 'x' }] }
    expect(isCleanPass(clean)).toBe(true)
    expect(isCleanPass(warned)).toBe(false)
    expect(canAdvanceAfterValidation(warned)).toBe(true)
    expect(canAdvanceAfterValidation(failed)).toBe(false)
    expect(canAdvanceAfterValidation(null)).toBe(false)
    expect(issueByFieldKey(failed).get('id')?.message).toBe('x')
    expect(failureResult('校验请求失败')).toEqual({ valid: false, errors: [{ field_key: '', severity: 'error', message: '校验请求失败' }] })
  })
})

describe('执行预览', () => {
  it('合并各产物：列按出现顺序去重，样本拼接，行数相加', () => {
    const result = dryRun([output(), output({ columns: ['name', 'extra'], sample: [{ name: 'c', extra: 1 }], rows_out: 5 })])
    expect(mergeDryRun(result)).toEqual({
      columns: ['id', 'name', 'extra'],
      sample: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }, { name: 'c', extra: 1 }],
      totalRows: 7,
    })
    expect(isMultiOutput(result)).toBe(true)
    expect(isMultiOutput(dryRun([output()]))).toBe(false)
  })

  it('湖中固化主键只看单产物且 pk_source=lake', () => {
    expect(lakeDeclaredPk(dryRun([output({ pk: 'id, name', pk_source: 'lake' })]))).toBe('id, name')
    expect(lakePkColumns(dryRun([output({ pk: 'id, name', pk_source: 'lake' })]))).toEqual(new Set(['id', 'name']))
    expect(lakeDeclaredPk(dryRun([output({ pk: 'id', pk_source: 'pipeline' })]))).toBe('')
    expect(lakeDeclaredPk(dryRun([output({ pk: 'id', pk_source: 'lake' }), output()]))).toBe('')
  })

  it('顶行摘要与预检提示', () => {
    expect(previewSummary(12345, 100)).toBe('共 12,345 行，默认展示前 100 行')
    expect(previewSummary(2, 2)).toBe('共 2 行')
    expect(hasGateNotices(dryRun([output()]))).toBe(false)
    expect(hasGateNotices(dryRun([output({ warnings: ['截断'] })]))).toBe(true)
    expect(hasGateNotices(dryRun([output({ gate_error: '第 1 行不是对象' })]))).toBe(true)
  })

  it('已发布：取第一条成功且有 stats 的运行样本，缺列名时用样本第一行的键', () => {
    const runs: PipelineRun[] = [
      { id: 3, status: 'failed', stats: null, error_log: 'x', started_at: null, finished_at: null },
      { id: 2, status: 'success', stats: { meta: { outputs: [{ output_sample: [{ a: 1, b: 2 }] }] } }, error_log: '', started_at: 's', finished_at: 'f' },
      { id: 1, status: 'success', stats: { meta: { outputs: [{ output_sample: [{ z: 1 }], output_columns: ['z'] }] } }, error_log: '', started_at: 's', finished_at: null },
    ]
    expect(lastSuccessfulSample(runs)).toEqual({ at: 'f', columns: ['a', 'b'], sample: [{ a: 1, b: 2 }] })
    expect(lastSuccessfulSample([runs[2]!])).toEqual({ at: 's', columns: ['z'], sample: [{ z: 1 }] })
    expect(lastSuccessfulSample([])).toBeNull()
    expect(lastSuccessfulSample([{ ...runs[1]!, stats: { meta: { outputs: [] } } }])).toBeNull()
  })
})
