import { describe, expect, it, vi } from 'vitest'
import type { RuntimeDay } from '@/interfaces/ontology/model'

// theme.ts 顶层引入了 console store（连带会话、HTTP 模块），这里只需要纯配色函数
vi.mock('@/stores/console', () => ({ useConsoleStore: () => ({ state: { theme: 'light' } }) }))

const { buildChartTheme } = await import('@/components/chart/theme')
const {
  buildKpiSparkSeries,
  buildMiniBarOption,
  buildMiniLineOption,
  buildRuntimeTrendOption,
  describeSpark,
  runtimeTotal,
} = await import('./charts')

const day = (date: string, fired: number, error: number, success: number, failed: number): RuntimeDay => ({
  date,
  firings: { fired, error },
  action_runs: { success, failed },
})

const days = [day('2026-11-25', 3, 1, 5, 0), day('2026-11-26', 0, 0, 2, 1), day('2026-11-27', 4, 0, 0, 0)]

describe('buildKpiSparkSeries', () => {
  it('以 daily7d 为日轴，决策按裁决时间的 UTC 日期归桶', () => {
    const series = buildKpiSparkSeries({
      daily7d: days,
      logs: [
        { status: 'approved', executed_at: '2026-11-24T23:00:00Z', decided_at: '2026-11-25T02:00:00Z' },
        { status: 'rejected', executed_at: '2026-11-25T08:00:00Z' },
        { status: 'approved', decided_at: '2026-11-27T01:00:00Z' },
        { status: 'approved', decided_at: '2026-11-27T01:00:00Z', dry_run: true },
        { status: 'success', executed_at: '2026-11-26T01:00:00Z' },
        { status: 'approved', decided_at: '2026-11-01T01:00:00Z' },
      ],
    })
    expect(series.dates).toEqual(['2026-11-25', '2026-11-26', '2026-11-27'])
    expect(series.decisions).toEqual([2, 0, 1])
    expect(series.approvalRate).toEqual([0.5, null, 1])
    expect(series.sentinelHits).toEqual([4, 0, 4])
    expect(series.actionSuccess).toEqual([5, 2, 0])
  })
})

describe('迷你图', () => {
  it('柱图与折线都不显示坐标轴和提示框', () => {
    const bar = buildMiniBarOption([1, 2], '#000') as { xAxis: { show: boolean }; yAxis: { show: boolean }; tooltip: { show: boolean } }
    expect(bar.xAxis.show).toBe(false)
    expect(bar.yAxis.show).toBe(false)
    expect(bar.tooltip.show).toBe(false)
    const line = buildMiniLineOption([0.5, null, 1], '#000') as { yAxis: { max: number }; series: Array<{ connectNulls: boolean }> }
    expect(line.yAxis.max).toBe(1)
    expect(line.series[0]!.connectNulls).toBe(false)
  })

  it('读屏说明逐日列出数值', () => {
    expect(describeSpark(['2026-11-25', '2026-11-26'], [0.5, null], 'rate')).toBe('11-25 50%，11-26 —')
    expect(describeSpark(['2026-11-25'], [3], 'count')).toBe('11-25 3')
  })
})

describe('buildRuntimeTrendOption', () => {
  it('四个系列分两摞堆叠，共用一个 Y 轴，带图例', () => {
    const theme = buildChartTheme('light')
    const option = buildRuntimeTrendOption(days, theme) as {
      yAxis: unknown
      legend: { data: string[] }
      series: Array<{ name: string; stack: string; data: number[]; itemStyle: { color: string } }>
    }
    expect(Array.isArray(option.yAxis)).toBe(false)
    expect(option.legend.data).toEqual(['哨兵命中', '哨兵错误', '动作成功', '动作失败'])
    expect(option.series.map((item) => item.stack)).toEqual(['sentinel', 'sentinel', 'action', 'action'])
    expect(option.series[0]!.data).toEqual([3, 0, 4])
    expect(option.series[3]!.itemStyle.color).toBe(theme.status.error)
    expect(runtimeTotal(days)).toBe(16)
  })
})
