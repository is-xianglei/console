import { describe, expect, it } from 'vitest'
import type { PipelineTask, SelectablePipeline } from '@/interfaces/data-integration/model'
import {
  SELECT_NONE,
  activeCuratedOf,
  buildEffectText,
  columnSelectItems,
  curatedOptionLabel,
  defaultTaskForm,
  firstInvalidStep,
  isPkMismatch,
  parseIntervalInput,
  pipelineCardMeta,
  schemaColumns,
  summaryRows,
  taskPayload,
  validateStep,
  writeModeCardDesc,
  type TaskForm,
} from './form-model'

function form(patch: Partial<TaskForm> = {}): TaskForm {
  return { ...defaultTaskForm(null, null), name: '订单入湖', description: '每天同步', pipeline_id: 3, ...patch }
}

function pipeline(patch: Partial<SelectablePipeline> = {}): SelectablePipeline {
  return {
    id: 3,
    name: '订单',
    version: 2,
    domain: '销售',
    status: 'published',
    total_rows: 12345,
    contract: {
      primary_key: 'order_id',
      columns: [
        { name: 'order_id', type: 'string', field_name: '订单号', is_primary_key: true, nullable: false },
        { name: 'updated_at', type: 'timestamp', field_name: '更新时间', is_primary_key: false, nullable: true },
      ],
    },
    curated_datasets: [
      { id: 11, name: '订单明细', rowcount: 100, version_no: 3, primary_key: 'order_id', review_status: 'approved', columns: [{ name: 'order_id', type: 'string' }] },
      { id: 12, name: '订单汇总', rowcount: 20, version_no: 1, primary_key: '', review_status: 'pending', columns: [{ name: 'day', type: 'string' }] },
    ],
    updated_at: null,
    ...patch,
  }
}

describe('默认值与提交体', () => {
  it('新建：照参考的默认值，预选流水线', () => {
    expect(defaultTaskForm(null, 7)).toEqual({
      name: '', description: '', pipeline_id: 7, write_mode: 'overwrite', soft_delete_column: '', cursor_column: '',
      skip_empty: true, schedule_type: 'MANUAL', cron_expression: '', interval_seconds: 3600, enabled: true,
    })
    expect(defaultTaskForm(null, null).pipeline_id).toBeNull()
  })

  it('编辑：全部取自任务', () => {
    const task = {
      name: 'a', description: 'b', pipeline_id: 4, write_mode: 'upsert', soft_delete_column: 'del', cursor_column: 'u',
      skip_empty: false, schedule_type: 'CRON', cron_expression: '0 1 * * *', interval_seconds: 60, enabled: false,
    } as PipelineTask
    expect(defaultTaskForm(task, 9)).toEqual({
      name: 'a', description: 'b', pipeline_id: 4, write_mode: 'upsert', soft_delete_column: 'del', cursor_column: 'u',
      skip_empty: false, schedule_type: 'CRON', cron_expression: '0 1 * * *', interval_seconds: 60, enabled: false,
    })
  })

  it('提交整张表单，切换模式后软删除列照样带上', () => {
    expect(taskPayload(form({ write_mode: 'append', soft_delete_column: 'is_del' }))).toMatchObject({ pipeline_id: 3, write_mode: 'append', soft_delete_column: 'is_del' })
  })
})

describe('主键漂移与分步校验', () => {
  it('两边都有主键且拆分后的序列不同才算漂移', () => {
    expect(isPkMismatch('a, b', 'a,b')).toBe(false)
    expect(isPkMismatch('a,b', 'b,a')).toBe(true)
    expect(isPkMismatch('', 'a')).toBe(false)
    expect(isPkMismatch('a', ' ')).toBe(false)
  })

  it('每一步的报错原文', () => {
    const ok = { form: form(), contractPk: 'order_id', pkMismatch: false }
    expect(validateStep(0, { ...ok, form: form({ name: ' ' }) })).toBe('请填写任务名称')
    expect(validateStep(0, { ...ok, form: form({ description: ' ' }) })).toBe('请填写任务描述')
    expect(validateStep(1, { ...ok, form: form({ pipeline_id: null }) })).toBe('请选择一条已发布且已启用的流水线')
    expect(validateStep(2, { ...ok, pkMismatch: true })).toBe('资产湖主键与流水线发布契约不一致，请先修复契约漂移后再创建任务')
    expect(validateStep(2, { ...ok, form: form({ write_mode: 'upsert' }), contractPk: '' })).toBe('「主键合并」要求流水线在发布契约中声明主键')
    expect(validateStep(3, { ...ok, form: form({ schedule_type: 'CRON', cron_expression: ' ' }) })).toBe('请填写 Cron 表达式')
    expect(validateStep(3, { ...ok, form: form({ schedule_type: 'INTERVAL', interval_seconds: 9 }) })).toBe('间隔必须 ≥ 10 秒')
    expect(validateStep(3, { ...ok, form: form({ schedule_type: 'INTERVAL', interval_seconds: 0 }) })).toBe('间隔必须 ≥ 10 秒')
    expect(validateStep(3, { ...ok, form: form({ schedule_type: 'INTERVAL', interval_seconds: 10 }) })).toBeNull()
    expect(validateStep(4, ok)).toBeNull()
  })

  it('提交时按 0→3 找到第一个失败的步骤', () => {
    expect(firstInvalidStep({ form: form(), contractPk: '', pkMismatch: false })).toBeNull()
    expect(firstInvalidStep({ form: form({ pipeline_id: null, schedule_type: 'CRON' }), contractPk: '', pkMismatch: false })).toEqual({ step: 1, error: '请选择一条已发布且已启用的流水线' })
    expect(firstInvalidStep({ form: form({ schedule_type: 'CRON' }), contractPk: '', pkMismatch: false })).toEqual({ step: 3, error: '请填写 Cron 表达式' })
  })

  it('间隔输入框按 parseInt 取值，非数字为 0', () => {
    expect(parseIntervalInput('120')).toBe(120)
    expect(parseIntervalInput('12.9')).toBe(12)
    expect(parseIntervalInput('')).toBe(0)
    expect(parseIntervalInput(30)).toBe(30)
  })
})

describe('候选流水线', () => {
  it('当前成品集按 ID 找，找不到用第一个', () => {
    expect(activeCuratedOf(pipeline(), 12)?.id).toBe(12)
    expect(activeCuratedOf(pipeline(), 99)?.id).toBe(11)
    expect(activeCuratedOf(pipeline({ curated_datasets: [] }), null)).toBeNull()
    expect(activeCuratedOf(null, 11)).toBeNull()
  })

  it('卡片第二行：契约（带主键）、成品集数与产出行数，或尚未产出', () => {
    expect(pipelineCardMeta(pipeline())).toEqual({ contract: '字段契约（主键 order_id）', curated: '2 个成品集', output: `已产出 ${(12345).toLocaleString()} 行`, hasOutput: true })
    expect(pipelineCardMeta(pipeline({ contract: { primary_key: '', columns: [] }, curated_datasets: [] }))).toEqual({
      contract: '字段契约', curated: '', output: '尚未产出数据 · 首次入湖由任务完成', hasOutput: false,
    })
    expect(pipelineCardMeta(pipeline({ contract: null })).contract).toBe('')
  })

  it('字段契约：有契约列直接用；没有时用成品集列合成、去重，主键来自成品集', () => {
    expect(schemaColumns(pipeline()).map((column) => column.name)).toEqual(['order_id', 'updated_at'])
    const fallback = schemaColumns(pipeline({
      contract: null,
      curated_datasets: [
        { id: 1, name: 'a', rowcount: 1, version_no: 1, primary_key: 'id', review_status: 'approved', columns: [{ name: 'id', type: 'integer' }, { name: 'v', type: 'string' }] },
        { id: 2, name: 'b', rowcount: 1, version_no: 1, primary_key: '', review_status: 'approved', columns: [{ name: 'v', type: 'float' }] },
      ],
    }))
    expect(fallback).toEqual([
      { name: 'id', field_name: 'id', type: 'integer', is_primary_key: true, nullable: false },
      { name: 'v', field_name: 'v', type: 'string', is_primary_key: false, nullable: true },
    ])
  })

  it('下拉文案', () => {
    expect(curatedOptionLabel({ name: '订单明细', rowcount: 100 })).toBe('订单明细（100 行）')
    expect(columnSelectItems(pipeline().contract!.columns, '— 不使用 —')).toEqual([
      { label: '— 不使用 —', value: SELECT_NONE },
      { label: '订单号（order_id）', value: 'order_id' },
      { label: '更新时间（updated_at）', value: 'updated_at' },
    ])
    expect(writeModeCardDesc('upsert', true)).toBe('按流水线发布契约的主键合并，可选软删除标记（流水线未声明主键）')
    expect(writeModeCardDesc('append', false)).toBe('本次输出直接追加到资产尾部')
  })
})

describe('确认配置', () => {
  it('汇总行：软删除列只在主键合并且有值时出现', () => {
    const rows = summaryRows({ form: form({ write_mode: 'upsert', soft_delete_column: 'is_del', cursor_column: 'updated_at' }), pipeline: pipeline(), contractPk: 'order_id', isEdit: false })
    expect(rows.map((row) => [row.label, row.value])).toEqual([
      ['任务名', '订单入湖'],
      ['任务描述', '每天同步'],
      ['流水线', '订单 (v2)'],
      ['产出资产', '订单明细、订单汇总'],
      ['入库方式', '主键合并'],
      ['主键（流水线契约）', 'order_id'],
      ['软删除列', 'is_del'],
      ['增量游标', 'updated_at（增量拉取）'],
      ['空输出保护', '开启'],
      ['调度', '手动触发'],
      ['创建后状态', '立即启用'],
    ])
    const plain = summaryRows({ form: form({ soft_delete_column: 'is_del', enabled: false, schedule_type: 'INTERVAL', interval_seconds: 60 }), pipeline: null, contractPk: '', isEdit: true })
    expect(plain.map((row) => row.label)).not.toContain('软删除列')
    expect(plain.find((row) => row.label === '流水线')?.value).toBe('-')
    expect(plain.find((row) => row.label === '主键（流水线契约）')?.value).toBe('未声明（无主键模式）')
    expect(plain.find((row) => row.label === '增量游标')).toEqual({ label: '增量游标', value: '未声明（每次全量）', mono: false })
    expect(plain.find((row) => row.label === '调度')?.value).toBe('每 60 秒')
    expect(plain.at(-1)).toEqual({ label: '保存后状态', value: '停用', mono: false })
  })

  it('预期效果：主键合并 + 软删除 + 游标 + 空输出保护 + 创建后启用', () => {
    expect(buildEffectText({
      form: form({ write_mode: 'upsert', soft_delete_column: 'is_del', cursor_column: 'updated_at', schedule_type: 'CRON', cron_expression: '0 2 * * *' }),
      pipeline: pipeline(),
      contractPk: 'order_id',
      isEdit: false,
    })).toBe('任务将按 Cron 表达式「0 2 * * *」定时自动触发，运行流水线「订单 v2」；每次把最终产物以【主键合并】方式写入 「订单明细」、「订单汇总」（按流水线契约主键（order_id）识别同一条记录并保留最新，依据「is_del」处理逻辑删除）。源端按游标列「updated_at」每次只拉取上次水位之后的新数据（漏数可手动全量回填）。若某次运行产出 0 行，将自动跳过入库、保护资产不被误清空。创建后任务立即启用并纳入调度。')
  })

  it('预期效果：未选流水线、全量覆盖、关闭保护、编辑后停用', () => {
    expect(buildEffectText({
      form: form({ skip_empty: false, enabled: false }),
      pipeline: null,
      contractPk: '',
      isEdit: true,
    })).toBe('任务将在任务池手动点击「执行」时触发，运行流水线所选流水线；每次把最终产物以【全量覆盖】方式写入 其成品数据集（先清空再写入本次全部产物（全量覆盖））。未开启空输出保护：即使产出 0 行也会执行入库（可能清空资产），请谨慎。保存后任务处于停用状态，需手动启用后才会调度。')
  })

  it('预期效果：间隔、直接追加、去重追加、主键未声明', () => {
    const base = { pipeline: pipeline({ version: null, curated_datasets: [] }), contractPk: '', isEdit: false }
    expect(buildEffectText({ ...base, form: form({ schedule_type: 'INTERVAL', interval_seconds: 600, write_mode: 'append' }) }))
      .toContain('任务将每隔 600 秒自动触发一次，运行流水线「订单」；每次把最终产物以【直接追加】方式写入 其成品数据集（直接追加到已有数据尾部）。')
    expect(buildEffectText({ ...base, form: form({ write_mode: 'append_dedup' }) })).toContain('（按整行内容去重后追加）')
    expect(buildEffectText({ ...base, form: form({ write_mode: 'upsert' }) })).toContain('按流水线契约主键（未声明）识别同一条记录并保留最新）')
  })
})
