import { describe, expect, it } from 'vitest'
import type { PipelineTaskRun, PipelineTaskRunAudit } from '@/interfaces/data-integration/model'
import {
  EMPTY_RUN_FILTERS,
  auditInfoRows,
  auditPipelineLine,
  dayEndIso,
  dayStartIso,
  drawerDuration,
  drawerRunMeta,
  globalDuration,
  globalHistoryParams,
  globalImpactView,
  globalRunMeta,
  globalRunTime,
  hasRunFilters,
  impactKeyText,
  impactMarks,
  impactTotalsText,
  isRunSkipped,
  rangeText,
  runFromAudit,
  runHistoryParams,
  runRowsTail,
  runStatusFilterOf,
  sampleColumns,
  scheduleSummary,
  snapshotRows,
  totalPages,
  triggerFilterOf,
  triggerLabel,
  updatedPairView,
  watermarkText,
  withLinkedRun,
} from './history-model'

function run(patch: Partial<PipelineTaskRun> = {}): PipelineTaskRun {
  return {
    id: 1, status: 'success', trigger_type: 'manual', created_at: null, started_at: null, finished_at: null,
    rows_in: 0, rows_out: 0, lake_rows: null, write_mode: 'overwrite', skipped_outputs: null, curated_dataset_ids: [],
    lake_impact: null, config_snapshot: null, error_message: '',
    ...patch,
  }
}

function audit(patch: Partial<PipelineTaskRunAudit> = {}): PipelineTaskRunAudit {
  return {
    id: 9, task_id: 1, status: 'success', trigger_type: 'scheduled',
    started_at: '2026-12-01T00:00:00Z', finished_at: '2026-12-01T00:01:05Z', created_at: '2026-12-01T00:00:00Z',
    rows_in: 10, rows_out: 8, lake_rows: 100, write_mode: 'upsert', lake_impact: { added: 1, updated: 2, deleted: 0 },
    config_snapshot: null, run_params: null, watermark_after: null,
    pipeline: { id: 3, name: '订单', version: 2, status: 'published', domain: null },
    outputs: [], error_message: '',
    ...patch,
  }
}

describe('状态与触发方式', () => {
  it('抽屉里不认识的状态按执行中，全部历史里按排队中', () => {
    expect(drawerRunMeta('failed')).toMatchObject({ label: '失败', tone: 'error' })
    expect(drawerRunMeta('weird')).toMatchObject({ label: '执行中', spin: true })
    expect(globalRunMeta('cancelled')).toMatchObject({ label: '已取消', tone: 'warning' })
    expect(globalRunMeta('weird')).toMatchObject({ label: '排队中', tone: 'neutral' })
    expect(triggerLabel('manual')).toBe('手动')
    expect(triggerLabel('scheduled')).toBe('定时')
    expect(triggerLabel('webhook')).toBe('webhook')
  })

  it('筛选下拉值转换', () => {
    expect(runStatusFilterOf('cancelled')).toBe('cancelled')
    expect(runStatusFilterOf('__all__')).toBe('')
    expect(triggerFilterOf('scheduled')).toBe('scheduled')
    expect(triggerFilterOf('x')).toBe('')
  })
})

describe('日期换算与请求参数', () => {
  it('开始 / 结束日期按 +08:00 当天起止换成 ISO', () => {
    expect(dayStartIso('2026-12-01')).toBe('2026-11-30T16:00:00.000Z')
    expect(dayEndIso('2026-12-01')).toBe('2026-12-01T15:59:59.999Z')
    expect(dayStartIso('')).toBeUndefined()
    expect(dayEndIso('')).toBeUndefined()
  })

  it('单任务与全部执行记录的参数，空值不带', () => {
    expect(runHistoryParams(EMPTY_RUN_FILTERS, 1, 10)).toEqual({
      page: 1, page_size: 10, status: undefined, trigger_type: undefined, created_from: undefined, created_to: undefined,
    })
    expect(runHistoryParams({ status: 'failed', trigger: 'manual', dateFrom: '2026-12-01', dateTo: '2026-12-02' }, 2, 20)).toEqual({
      page: 2, page_size: 20, status: 'failed', trigger_type: 'manual',
      created_from: '2026-11-30T16:00:00.000Z', created_to: '2026-12-02T15:59:59.999Z',
    })
    expect(globalHistoryParams({ ...EMPTY_RUN_FILTERS, search: '订单', pipelineId: 3 }, 1, 10)).toMatchObject({ search: '订单', pipeline_id: 3 })
    expect(globalHistoryParams({ ...EMPTY_RUN_FILTERS, search: '', pipelineId: null }, 1, 10)).toMatchObject({ search: undefined, pipeline_id: undefined })
    expect(hasRunFilters(EMPTY_RUN_FILTERS)).toBe(false)
    expect(hasRunFilters({ ...EMPTY_RUN_FILTERS, dateTo: '2026-12-01' })).toBe(true)
  })
})

describe('计数、页码与耗时', () => {
  it('「显示 a–b / total」与总页数', () => {
    expect(rangeText(1, 10, 0)).toBe('显示 0–0 / 0')
    expect(rangeText(2, 10, 25)).toBe('显示 11–20 / 25')
    expect(rangeText(3, 10, 25)).toBe('显示 21–25 / 25')
    expect(totalPages(0, 10)).toBe(1)
    expect(totalPages(25, 10)).toBe(3)
  })

  it('抽屉耗时「1m5s」无空格，全部历史「1m 5s」有空格', () => {
    expect(drawerDuration('2026-12-01T00:00:00Z', '2026-12-01T00:01:05Z')).toBe('1m5s')
    expect(globalDuration('2026-12-01T00:00:00Z', '2026-12-01T00:01:05Z')).toBe('1m 5s')
    expect(drawerDuration('2026-12-01T00:00:00Z', '2026-12-01T00:00:00.500Z')).toBe('500ms')
    expect(globalDuration('2026-12-01T00:00:00Z', '2026-12-01T00:00:12.34Z')).toBe('12.3s')
    expect(drawerDuration(null, '2026-12-01T00:00:00Z')).toBe('-')
    expect(globalDuration(null, null)).toBe('—')
    expect(globalDuration('2026-12-01T00:01:00Z', '2026-12-01T00:00:00Z')).toBe('—')
  })
})

describe('列表项', () => {
  it('跳过入库、增改删标记、第二行尾巴', () => {
    expect(isRunSkipped(run({ skipped_outputs: [{ reason: 'empty' }] }))).toBe(true)
    expect(isRunSkipped(run({ skipped_outputs: [] }))).toBe(false)
    expect(impactMarks({ added: 3, updated: 0, deleted: 2 })).toEqual([{ text: '+3', tone: 'success' }, { text: '-2', tone: 'error' }])
    expect(impactMarks(null)).toEqual([])
    expect(runRowsTail(run({ rows_out: 8, lake_rows: 100 }))).toBe('· 输出 8 行 · 湖内共 100 行')
    expect(runRowsTail(run({ rows_out: 8 }))).toBe('· 输出 8 行')
    expect(runRowsTail(run({ rows_out: 8, skipped_outputs: [{}] }))).toBe('')
    expect(runRowsTail(run({ status: 'failed' }))).toBe('')
  })

  it('全部历史的入湖变化与执行时间', () => {
    expect(globalImpactView(null)).toEqual({ kind: 'unrecorded' })
    expect(globalImpactView({ added: 0, updated: 0, deleted: 0 })).toEqual({ kind: 'zero' })
    expect(globalImpactView({ added: 0, updated: 4, deleted: 0 })).toEqual({ kind: 'changes', marks: [{ text: '~4', tone: 'warning' }] })
    expect(globalRunTime(run())).toBe('—')
    const created = new Date(2026, 11, 1, 8, 0, 9).toISOString()
    expect(globalRunTime(run({ created_at: created }))).toBe('2026-12-01 08:00:09')
  })
})

describe('run_id 深链', () => {
  it('用审计明细组装执行记录，跳过的产物重建 skipped_outputs', () => {
    const rebuilt = runFromAudit(audit({
      outputs: [
        { curated_dataset_id: 5, curated_dataset_name: 'a', version_no: 1, dataset_version_id: 1, table_name: 't', rows_out: 0, lake_rows: 0, primary_key: '', output_columns: [], output_sample: [], lake_impact: null, skipped: 'empty_output', gate_warnings: null },
        { curated_dataset_id: null, curated_dataset_name: null, version_no: null, dataset_version_id: null, table_name: null, rows_out: 3, lake_rows: 3, primary_key: '', output_columns: [], output_sample: [], lake_impact: null, skipped: null, gate_warnings: null },
      ],
    }))
    expect(rebuilt).toMatchObject({ id: 9, status: 'success', rows_out: 8, lake_rows: 100, curated_dataset_ids: [5] })
    expect(rebuilt.skipped_outputs).toEqual([{ curated_dataset_id: 5, reason: 'empty_output' }])
  })

  it('深链记录不在当前页时放到最前面', () => {
    expect(withLinkedRun([run({ id: 1 }), run({ id: 2 })], run({ id: 9 })).map((item) => item.id)).toEqual([9, 1, 2])
    expect(withLinkedRun([run({ id: 1 }), run({ id: 9 })], run({ id: 9 })).map((item) => item.id)).toEqual([1, 9])
    expect(withLinkedRun([run({ id: 1 })], null).map((item) => item.id)).toEqual([1])
  })
})

describe('审计明细', () => {
  it('增量水位：全量回填 / 上次水位 / 首次全量 → 推进后的水位或「未推进」', () => {
    expect(watermarkText(audit())).toBeNull()
    expect(watermarkText(audit({ run_params: { cursor_column: 'updated_at', cursor_since: '2026-11-30', full_refresh: false }, watermark_after: '2026-12-01' }))).toBe('2026-11-30 → 2026-12-01')
    expect(watermarkText(audit({ run_params: { cursor_column: 'updated_at', cursor_since: '2026-11-30', full_refresh: true }, watermark_after: null }))).toBe('（全量回填） → 未推进')
    expect(watermarkText(audit({ run_params: { cursor_column: 'updated_at', cursor_since: null, full_refresh: false }, watermark_after: 'x' }))).toBe('（首次全量） → x')
  })

  it('执行信息：结束时间有值才出现，有游标时带增量水位', () => {
    const rows = auditInfoRows(audit({ run_params: { cursor_column: 'id', cursor_since: '5', full_refresh: false }, watermark_after: '9' }))
    expect(rows.map((row) => row.label)).toEqual(['开始时间', '结束时间', '执行耗时', '触发方式', '流水线输入', '流水线产物', '增量水位'])
    expect(rows.find((row) => row.label === '执行耗时')?.value).toBe('1m5s')
    expect(rows.find((row) => row.label === '触发方式')?.value).toBe('定时')
    expect(rows.find((row) => row.label === '流水线产物')?.value).toBe('8 行')
    expect(rows.at(-1)).toEqual({ label: '增量水位', value: '5 → 9', mono: true })
    expect(auditInfoRows(audit({ finished_at: null })).map((row) => row.label)).not.toContain('结束时间')
  })

  it('调用的流水线：版本与领域兜底', () => {
    expect(auditPipelineLine({ id: 3, name: '订单', version: 2, status: 'published', domain: null })).toEqual({ name: '订单 (v2)', meta: '通用 · published' })
    expect(auditPipelineLine({ id: 3, name: '订单', version: null, status: 'archived', domain: '销售' })).toEqual({ name: '订单', meta: '销售 · archived' })
  })

  it('配置快照：有值才显示主键 / 软删除 / 游标，调度方式三种文案', () => {
    expect(snapshotRows({ write_mode: 'upsert', primary_key: 'id', soft_delete_column: 'is_del', cursor_column: 'updated_at', full_refresh: true, skip_empty: false, schedule_type: 'CRON', cron_expression: '0 2 * * *' })).toEqual([
      { label: '入库方式', value: '主键合并' },
      { label: '主键', value: 'id', mono: true },
      { label: '软删除列', value: 'is_del', mono: true },
      { label: '增量游标', value: 'updated_at（当次全量回填）', mono: true },
      { label: '空输出保护', value: '关闭' },
      { label: '调度方式', value: 'Cron: 0 2 * * *' },
    ])
    expect(snapshotRows({}).map((row) => row.value)).toEqual(['-', '关闭', '每 0 秒'])
    expect(snapshotRows({ write_mode: 'mystery', schedule_type: 'MANUAL', skip_empty: true }).map((row) => row.value)).toEqual(['mystery', '开启', '手动触发'])
    expect(scheduleSummary('INTERVAL', '', 60)).toBe('每 60 秒')
    expect(scheduleSummary('CRON', '', 0)).toBe('Cron: -')
  })

  it('入湖影响的识别方式与行数说明', () => {
    expect(impactKeyText({ keyed_by: ['id', 'day'] })).toBe('（按主键 id,day 识别）')
    expect(impactKeyText({ keyed_by: null })).toBe('（按整行内容比对）')
    expect(impactTotalsText({ total_before: 10, total_after: 12, unchanged_count: 8 })).toBe('入库前 10 行 → 入库后 12 行（未变 8 行）')
  })

  it('样本列优先输出列，否则按出现顺序取键', () => {
    expect(sampleColumns([{ a: 1 }], ['x', 'y'])).toEqual(['x', 'y'])
    expect(sampleColumns([{ a: 1, b: 2 }, { c: 3, a: 4 }], [])).toEqual(['a', 'b', 'c'])
    expect(sampleColumns([], null)).toEqual([])
  })

  it('更新样本只列变化的列，空值显示 ∅，主键定位', () => {
    expect(updatedPairView({ before: { id: 1, name: '甲', qty: null }, after: { id: 1, name: '乙', qty: 3 } }, ['id'])).toEqual({
      locator: 'id=1',
      changes: [{ key: 'name', before: '甲', after: '乙' }, { key: 'qty', before: '∅', after: '3' }],
    })
    expect(updatedPairView({ before: { a: { x: 1 } }, after: { a: { x: 2 } } }, null)).toEqual({
      locator: '',
      changes: [{ key: 'a', before: '{"x":1}', after: '{"x":2}' }],
    })
  })
})
