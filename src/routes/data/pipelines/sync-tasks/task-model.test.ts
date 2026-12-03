import { describe, expect, it } from 'vitest'
import type { PipelineTask, PipelineTaskStats } from '@/interfaces/data-integration/model'
import {
  EMPTY_TASK_FILTERS,
  FILTER_ALL,
  backfillBlockedText,
  backfillDescription,
  backfillTitle,
  deleteFailureText,
  deleteTaskDescription,
  execResultView,
  feedTime,
  formatFuture,
  formatTaskTime,
  hasActiveTasks,
  hasTaskFilters,
  idleCount,
  incrementalTitle,
  lakeResultCell,
  parseServerTime,
  pipelineFilterItems,
  pipelineHint,
  pipelineLink,
  queryId,
  quickTabOf,
  recentRunMeta,
  recentRunTail,
  refreshIndicator,
  refreshIntervalMs,
  relativeDuration,
  runStateBadge,
  scheduleCell,
  scheduleRule,
  statusSlices,
  taskKpis,
  taskListParams,
  todaySuccessRate,
  toggleFailureText,
  toggleText,
  toggleTitle,
  trendChartData,
  triggerBlockedReason,
  triggerTitle,
  withPipelineIdQuery,
  withoutQueryKeys,
  writeModeLabel,
  writeModeTitle,
} from './task-model'
import { ApiError } from '@/http'

function task(patch: Partial<PipelineTask> = {}): PipelineTask {
  return {
    id: 1,
    name: '订单入湖',
    description: '',
    pipeline_id: 3,
    write_mode: 'overwrite',
    primary_key: '',
    soft_delete_column: '',
    skip_empty: true,
    cursor_column: '',
    last_cursor_value: '',
    schedule_type: 'MANUAL',
    cron_expression: '',
    interval_seconds: 3600,
    enabled: true,
    status: 'idle',
    lease_expires_at: null,
    last_run_at: null,
    last_rows: 0,
    last_error: '',
    created_by_user_id: null,
    created_at: null,
    updated_at: null,
    pipeline_name: '订单流水线',
    pipeline_status: 'published',
    pipeline_enabled: true,
    pipeline_version: 2,
    next_run_at: null,
    last_impact: null,
    ...patch,
  }
}

function stats(patch: Partial<PipelineTaskStats> = {}): PipelineTaskStats {
  return {
    total: 10, running: 1, success: 4, idle: 3, failed: 2, enabled: 8,
    today_runs: 0, today_errors: 0, total_runs: 50, total_errors: 5,
    trend_7d: [], recent_runs: [],
    ...patch,
  }
}

describe('时间', () => {
  it('没有时区的时间按 UTC 补 Z，带时区的原样解析', () => {
    expect(parseServerTime('2026-12-01T02:00:00').toISOString()).toBe('2026-12-01T02:00:00.000Z')
    expect(parseServerTime('2026-12-01T10:00:00+08:00').toISOString()).toBe('2026-12-01T02:00:00.000Z')
    expect(parseServerTime('2026-12-01T02:00:00Z').toISOString()).toBe('2026-12-01T02:00:00.000Z')
  })

  it('格式化为本地 YYYY-MM-DD HH:mm，可带秒；空值给兜底，解析不了原样返回', () => {
    const iso = new Date(2026, 11, 1, 9, 5, 7).toISOString()
    expect(formatTaskTime(iso)).toBe('2026-12-01 09:05')
    expect(formatTaskTime(iso, { seconds: true })).toBe('2026-12-01 09:05:07')
    expect(formatTaskTime(null)).toBe('—')
    expect(formatTaskTime('', { fallback: '-' })).toBe('-')
    expect(formatTaskTime('bad')).toBe('bad')
  })

  it('relativeDuration：秒 / 分 / 时 / 天四舍五入，空或非正为空串', () => {
    expect(relativeDuration(0)).toBe('')
    expect(relativeDuration(null)).toBe('')
    expect(relativeDuration(-5)).toBe('')
    expect(relativeDuration(45)).toBe('45s')
    expect(relativeDuration(90)).toBe('2m')
    expect(relativeDuration(3600)).toBe('1h')
    expect(relativeDuration(5400)).toBe('2h')
    expect(relativeDuration(86400 * 3)).toBe('3d')
  })

  it('formatFuture：已过或刚到为「即将」，其余 N秒后 / N分钟后 / N小时后 / N天后，无空格', () => {
    const now = Date.parse('2026-12-01T00:00:00Z')
    expect(formatFuture('2026-11-30T23:00:00Z', now)).toBe('即将')
    expect(formatFuture('2026-12-01T00:00:00Z', now)).toBe('即将')
    expect(formatFuture('2026-12-01T00:00:30Z', now)).toBe('30秒后')
    expect(formatFuture('2026-12-01T00:10:00Z', now)).toBe('10分钟后')
    expect(formatFuture('2026-12-01T05:00:00Z', now)).toBe('5小时后')
    expect(formatFuture('2026-12-03T00:00:00Z', now)).toBe('2天后')
    expect(formatFuture('2026-12-01T00:10:00', now)).toBe('10分钟后')
    expect(formatFuture('bad', now)).toBe('')
  })
})

describe('调度列', () => {
  it('调度规则：Cron、间隔（简写或秒数兜底）、手动兜底', () => {
    expect(scheduleRule(task({ schedule_type: 'CRON', cron_expression: '0 2 * * *' }))).toBe('Cron 0 2 * * *')
    expect(scheduleRule(task({ schedule_type: 'CRON', cron_expression: '' }))).toBe('Cron 未配置')
    expect(scheduleRule(task({ schedule_type: 'INTERVAL', interval_seconds: 600 }))).toBe('间隔 · 每 10m')
    expect(scheduleRule(task({ schedule_type: 'INTERVAL', interval_seconds: 0 }))).toBe('间隔 · 每 0 秒')
    expect(scheduleRule(task({ schedule_type: 'MANUAL' }))).toBe('不自动调度，按需运行')
  })

  it('手动触发：第二行按启停', () => {
    expect(scheduleCell(task())).toMatchObject({ primary: '手动触发', secondary: '不自动调度', mono: false })
    expect(scheduleCell(task({ enabled: false }))).toMatchObject({ primary: '手动触发', secondary: '任务已停用' })
  })

  it('定时：停用 / 下次时间 / 待调度器计算；有下次时间且启用时第二行带距今', () => {
    const now = Date.parse('2026-12-01T00:00:00Z')
    const next = '2026-12-01T02:00:00Z'
    const cron = task({ schedule_type: 'CRON', cron_expression: '0 2 * * *', next_run_at: next })
    expect(scheduleCell(cron, now)).toEqual({
      primary: formatTaskTime(next),
      primaryTone: 'time',
      secondary: '2小时后 · Cron 0 2 * * *',
      title: 'Cron 0 2 * * *',
      mono: true,
    })
    expect(scheduleCell({ ...cron, enabled: false }, now)).toMatchObject({ primary: '任务已停用', primaryTone: 'dim', secondary: 'Cron 0 2 * * *' })
    expect(scheduleCell({ ...cron, next_run_at: null }, now)).toMatchObject({ primary: '待调度器计算', secondary: 'Cron 0 2 * * *' })
    // 过期的下次时间显示「即将」（照参考）
    expect(scheduleCell({ ...cron, next_run_at: '2026-11-30T00:00:00Z' }, now).secondary).toBe('即将 · Cron 0 2 * * *')
    expect(scheduleCell(task({ schedule_type: 'INTERVAL', interval_seconds: 30 }), now)).toMatchObject({ secondary: '间隔 · 每 30s', mono: false })
  })
})

describe('运行状态、启停、关联流水线', () => {
  it('运行状态徽标', () => {
    expect(runStateBadge(task({ status: 'running' }))).toEqual({ label: '执行中', color: 'primary' })
    expect(runStateBadge(task({ status: 'failed' }))).toEqual({ label: '上次失败', color: 'error' })
    expect(runStateBadge(task({ status: 'success' }))).toEqual({ label: '上次成功', color: 'success' })
    expect(runStateBadge(task({ status: 'idle', last_run_at: '2026-12-01T00:00:00Z' })).label).toBe('空闲')
    expect(runStateBadge(task({ status: 'idle' })).label).toBe('尚未执行')
    expect(runStateBadge(task({ status: 'weird' }))).toEqual({ label: 'weird', color: 'neutral' })
  })

  it('启停开关的提示与文字', () => {
    expect(toggleTitle(true, true)).toBe('正在切换启用状态…')
    expect(toggleTitle(true, false)).toBe('点击停用')
    expect(toggleTitle(false, false)).toBe('点击启用')
    expect(toggleText(true, true)).toBe('切换中')
    expect(toggleText(true, false)).toBe('已启用')
    expect(toggleText(false, false)).toBe('已停用')
  })

  it('关联流水线提示按优先级只给一条', () => {
    expect(pipelineHint(task({ pipeline_status: 'deleted', pipeline_enabled: false }))).toBe('已删除')
    expect(pipelineHint(task({ pipeline_status: 'draft', pipeline_enabled: false }))).toBe('未发布')
    expect(pipelineHint(task({ pipeline_enabled: false }))).toBe('流水线已停用')
    expect(pipelineHint(task())).toBe('')
  })

  it('关联流水线跳转按名称搜索，没有名称用 ID', () => {
    expect(pipelineLink(task())).toEqual({ path: '/data/pipelines', query: { search: '订单流水线' } })
    expect(pipelineLink(task({ pipeline_name: '' }))).toEqual({ path: '/data/pipelines', query: { search: '3' } })
  })
})

describe('立即执行 / 全量回填', () => {
  it('不可触发原因按顺序命中第一条', () => {
    expect(triggerBlockedReason(task({ status: 'running', pipeline_status: 'deleted' }))).toBe('任务正在执行')
    expect(triggerBlockedReason(task({ pipeline_status: 'deleted' }))).toBe('关联流水线已删除')
    expect(triggerBlockedReason(task({ pipeline_status: 'draft' }))).toBe('关联流水线未发布')
    expect(triggerBlockedReason(task({ pipeline_enabled: false }))).toBe('关联流水线已停用')
    expect(triggerBlockedReason(task({ pipeline_status: '' }))).toBeNull()
    expect(triggerBlockedReason(task())).toBeNull()
  })

  it('按钮提示：不可用时带原因，可用时带入库方式', () => {
    expect(triggerTitle(task({ write_mode: 'upsert' }))).toBe('立即执行（入库方式：主键合并）')
    expect(triggerTitle(task({ status: 'running' }))).toBe('立即执行不可用：任务正在执行')
    expect(backfillTitle(task())).toBe('全量回填：忽略当前水位全量拉取一次，成功后水位推进到最新')
    expect(backfillTitle(task({ pipeline_enabled: false }))).toBe('全量回填不可用：关联流水线已停用')
  })
})

describe('入库策略', () => {
  it('中文名、徽章提示与增量提示', () => {
    expect(writeModeLabel('append_dedup')).toBe('去重追加')
    expect(writeModeLabel('unknown')).toBe('unknown')
    expect(writeModeTitle(task({ write_mode: 'overwrite', skip_empty: true }))).toBe('资产 = 本次流水线输出，先清空后全量写入；空输出保护：开启（流水线输出为空时跳过写入）')
    expect(writeModeTitle(task({ write_mode: 'append', skip_empty: false }))).toBe('本次输出直接追加到资产尾部；空输出保护：关闭')
    expect(incrementalTitle(task({ cursor_column: 'updated_at', last_cursor_value: '' }))).toBe('增量游标列：updated_at；当前水位：（未建立，下次全量）')
    expect(incrementalTitle(task({ cursor_column: 'updated_at', last_cursor_value: '2026-12-01' }))).toBe('增量游标列：updated_at；当前水位：2026-12-01')
  })
})

describe('入湖结果', () => {
  it('执行结果：失败、无数据、无变化、增改删', () => {
    expect(execResultView({ added: 1, updated: 0, deleted: 0 }, 'failed')).toEqual({ kind: 'failed' })
    expect(execResultView(null, 'success')).toBeNull()
    expect(execResultView({ added: 0, updated: 0, deleted: 0 }, 'success')).toEqual({ kind: 'unchanged' })
    expect(execResultView({ added: 3, updated: 2, deleted: 1 }, 'success')).toEqual({ kind: 'changes', added: 3, updated: 2, deleted: 1 })
  })

  it('失败且有错误只显示错误，否则「产出 N 行」+ 有影响或失败时的第二行', () => {
    expect(lakeResultCell(task({ status: 'failed', last_error: '超时' }))).toEqual({ kind: 'error', text: '超时', label: '入湖失败：超时' })
    expect(lakeResultCell(task({ status: 'failed', last_error: '', last_rows: 5 }))).toEqual({ kind: 'rows', rowsText: '产出 5 行', impact: { kind: 'failed' } })
    expect(lakeResultCell(task({ status: 'success', last_rows: 12, last_impact: { added: 2, updated: 0, deleted: 1 } }))).toEqual({
      kind: 'rows', rowsText: '产出 12 行', impact: { kind: 'changes', added: 2, updated: 0, deleted: 1 },
    })
    expect(lakeResultCell(task({ status: 'success', last_rows: 0 }))).toEqual({ kind: 'rows', rowsText: '产出 0 行', impact: null })
  })
})

describe('筛选、地址参数、自动刷新', () => {
  it('快捷标签映射到请求参数', () => {
    expect(taskListParams({ ...EMPTY_TASK_FILTERS, tab: 'disabled' }, 1, 10)).toEqual({ search: undefined, status: undefined, enabled: false, pipeline_id: undefined, page: 1, page_size: 10 })
    expect(taskListParams({ tab: 'running', search: '订单', pipelineId: 3 }, 2, 20)).toEqual({ search: '订单', status: 'running', enabled: undefined, pipeline_id: 3, page: 2, page_size: 20 })
    expect(taskListParams({ ...EMPTY_TASK_FILTERS, tab: 'failed' }, 1, 10).status).toBe('failed')
    expect(quickTabOf('all')).toBe('')
    expect(quickTabOf('disabled')).toBe('disabled')
  })

  it('清除筛选在标签、防抖后的关键词、流水线任一有值时出现', () => {
    expect(hasTaskFilters(EMPTY_TASK_FILTERS)).toBe(false)
    expect(hasTaskFilters({ ...EMPTY_TASK_FILTERS, tab: 'running' })).toBe(true)
    expect(hasTaskFilters({ ...EMPTY_TASK_FILTERS, search: 'a' })).toBe(true)
    expect(hasTaskFilters({ ...EMPTY_TASK_FILTERS, pipelineId: 3 })).toBe(true)
  })

  it('流水线下拉带任务数（全角括号）', () => {
    expect(pipelineFilterItems([{ id: 3, name: '订单', task_count: 2 }])).toEqual([
      { label: '全部数据流水线', value: FILTER_ALL },
      { label: '订单（2）', value: '3' },
    ])
  })

  it('地址参数：只认正整数 ID，改写与删除参数', () => {
    expect(queryId('12')).toBe(12)
    expect(queryId(['7', '8'])).toBe(7)
    expect(queryId('0')).toBeNull()
    expect(queryId('abc')).toBeNull()
    expect(queryId(undefined)).toBeNull()
    expect(withPipelineIdQuery({ tab: 'x' }, 3)).toEqual({ tab: 'x', pipeline_id: '3' })
    expect(withPipelineIdQuery({ pipeline_id: '3', tab: 'x' }, null)).toEqual({ tab: 'x' })
    expect(withoutQueryKeys({ task_id: '1', run_id: '2', pipeline_id: '3' }, ['task_id', 'run_id'])).toEqual({ pipeline_id: '3' })
  })

  it('有执行中任务 10 秒刷新，否则 30 秒', () => {
    expect(hasActiveTasks([task(), task({ status: 'running' })])).toBe(true)
    expect(hasActiveTasks([task({ status: 'success' })])).toBe(false)
    expect(refreshIntervalMs(true)).toBe(10_000)
    expect(refreshIntervalMs(false)).toBe(30_000)
    expect(refreshIndicator(true, true)).toBe('刷新中')
    expect(refreshIndicator(false, true)).toBe('10 秒自动刷新')
    expect(refreshIndicator(false, false)).toBe('30 秒自动刷新')
  })
})

describe('KPI', () => {
  it('今日成功率：没有执行为「—」，否则四舍五入百分比', () => {
    expect(todaySuccessRate(null)).toBe('—')
    expect(todaySuccessRate({ today_runs: 0, today_errors: 0 })).toBe('—')
    expect(todaySuccessRate({ today_runs: 3, today_errors: 1 })).toBe('67%')
    expect(todaySuccessRate({ today_runs: 4, today_errors: 0 })).toBe('100%')
  })

  it('5 张卡：只留带数据的副标题，异常卡着色时脉冲，成功率显示「—」也着色', () => {
    const cards = taskKpis(stats({ today_runs: 0, today_errors: 0 }))
    expect(cards.map((card) => card.label)).toEqual(['任务总数', '已启用', '今日执行', '今日异常', '今日成功率'])
    expect(cards.map((card) => card.value)).toEqual([10, 8, 0, 0, '—'])
    expect(cards.map((card) => card.note)).toEqual(['', '', '累计 50 次', '累计 5 次', ''])
    expect(cards.map((card) => card.active)).toEqual([false, true, false, false, true])
    const failing = taskKpis(stats({ today_runs: 5, today_errors: 2 }))
    expect(failing[3]).toMatchObject({ active: true, pulse: true, tone: 'error' })
    expect(failing[4]!.value).toBe('60%')
    expect(taskKpis(null).map((card) => card.value)).toEqual([0, 0, 0, 0, '—'])
  })
})

describe('侧栏', () => {
  it('空闲数：接口有 idle 就用，否则用总数减去其余三类', () => {
    expect(idleCount({ idle: 3 })).toBe(3)
    expect(idleCount({ total: 10, running: 1, failed: 2, success: 4 })).toBe(3)
    expect(idleCount({ total: 2, running: 1, failed: 2, success: 4 })).toBe(0)
    expect(statusSlices(stats()).map((slice) => [slice.name, slice.value])).toEqual([['运行中', 1], ['上次成功', 4], ['上次失败', 2], ['空闲', 3]])
  })

  it('近 7 日：日期转 M/D，失败夹在 [0, runs]，成功 = runs − 失败', () => {
    const trend = trendChartData([
      { date: '2026-11-25', runs: 5, errors: 1 },
      { date: '2026-11-26', runs: 2, errors: 4 },
      { date: '2026-12-01', runs: 0, errors: -1 },
    ])
    expect(trend).toEqual({ days: ['11/25', '11/26', '12/1'], successes: [4, 0, 0], failures: [1, 2, 0], successTotal: 4, failureTotal: 3, total7d: 7 })
    expect(trendChartData(undefined).total7d).toBe(0)
  })

  it('最近执行：状态文字（未知按排队）、时间、尾巴', () => {
    expect(recentRunMeta('success').label).toBe('成功')
    expect(recentRunMeta('cancelled').label).toBe('排队')
    expect(feedTime(null)).toBe('刚刚')
    expect(recentRunTail({ status: 'success', rows_out: 8, error_message: '' })).toEqual({ text: '· 输出 8 行', error: false })
    expect(recentRunTail({ status: 'failed', rows_out: 0, error_message: '' })).toEqual({ text: '· 执行失败', error: true })
    expect(recentRunTail({ status: 'failed', rows_out: 0, error_message: '超时' })).toEqual({ text: '· 超时', error: true })
    expect(recentRunTail({ status: 'running', rows_out: 0, error_message: '' })).toBeNull()
  })
})

describe('确认框与报错', () => {
  it('文案照参考', () => {
    expect(deleteTaskDescription('订单')).toBe('确定删除任务「订单」？流水线本身与已入湖数据不受影响。')
    expect(backfillDescription('订单')).toBe('将忽略任务「订单」当前的增量水位，完整拉取一次流水线产物；执行成功后水位推进到最新。')
    expect(backfillBlockedText('订单')).toBe('任务「订单」当前不可全量回填（正在执行、流水线不可用或已被删除），请刷新后重试')
    expect(toggleFailureText('订单', new ApiError('冲突', 'conflict', 409))).toBe('切换「订单」启用状态失败：冲突')
    expect(toggleFailureText('订单', null)).toBe('切换「订单」启用状态失败：当前状态未变更，请稍后重试')
    expect(deleteFailureText('订单', null)).toBe('删除任务「订单」失败：请稍后重试')
  })
})
