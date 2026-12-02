// 治理页图表的 option 构建（参照 OpenOntology governance/charts.ts 与 RuntimeTrendChart）：纯函数，可单测。
// 配色一律从 useChartTheme() 的 ChartTheme 取，页面在 computed 里调用，主题切换时自动重绘。

import type { EChartsOption } from 'echarts'
import { baseAxisOption, categoryAxis, valueAxis, type ChartTheme } from '@/components/chart/theme'
import type { RuntimeDay } from '@/interfaces/ontology/model'
import { formatDayLabel, formatPercent } from './format'

/** KPI 卡迷你柱图：无轴无网格，只看近 7 日起伏。 */
export function buildMiniBarOption(values: number[], color: string, dates: string[] = []): EChartsOption {
  return {
    animation: false,
    grid: { left: 0, right: 0, top: 2, bottom: 0 },
    xAxis: { type: 'category', show: false, data: values.map((_, index) => dates[index] ?? String(index)) },
    yAxis: { type: 'value', show: false, min: 0 },
    tooltip: { show: false },
    series: [{
      type: 'bar',
      barMaxWidth: 8,
      barCategoryGap: '30%',
      itemStyle: { color, borderRadius: [2, 2, 0, 0] },
      data: values,
    }],
  }
}

/** KPI 卡迷你折线（比例类指标），当日无数据断点不连。 */
export function buildMiniLineOption(values: Array<number | null>, color: string, dates: string[] = []): EChartsOption {
  return {
    animation: false,
    grid: { left: 2, right: 2, top: 3, bottom: 2 },
    xAxis: { type: 'category', show: false, boundaryGap: false, data: values.map((_, index) => dates[index] ?? String(index)) },
    yAxis: { type: 'value', show: false, min: 0, max: 1 },
    tooltip: { show: false },
    series: [{
      type: 'line',
      smooth: true,
      symbol: 'circle',
      symbolSize: 4,
      showSymbol: values.filter((value) => value !== null).length <= 1,
      connectNulls: false,
      lineStyle: { color, width: 2 },
      itemStyle: { color },
      data: values,
    }],
  }
}

export interface KpiSparkSeries {
  dates: string[]
  /** 待审批卡：每日人工决策处理量（批准 + 拒绝） */
  decisions: number[]
  /** 批准率卡：每日批准率，当日无决策为 null */
  approvalRate: Array<number | null>
  /** 哨兵卡：每日哨兵命中（含错误） */
  sentinelHits: number[]
  /** 自治卡：每日动作执行成功 */
  actionSuccess: number[]
}

export interface SparkLogLike {
  status?: string | null
  executed_at?: string | null
  decided_at?: string | null
  dry_run?: boolean | null
}

/**
 * 四个 KPI 卡的近 7 日序列：以总览 daily7d 为日轴。
 * 决策类按裁决时间（decidedAt，缺省回落 executedAt）的 UTC 日期归桶，与 daily7d 的 UTC 日期口径一致。
 */
export function buildKpiSparkSeries(input: { daily7d: RuntimeDay[]; logs: SparkLogLike[] }): KpiSparkSeries {
  const dates = input.daily7d.map((day) => day.date)
  const dayIndex = new Map(dates.map((date, index) => [date, index]))
  const approved = dates.map(() => 0)
  const rejected = dates.map(() => 0)
  for (const log of input.logs) {
    if (log.dry_run) continue
    if (log.status !== 'approved' && log.status !== 'rejected') continue
    const at = log.decided_at ?? log.executed_at
    if (!at) continue
    const index = dayIndex.get(at.slice(0, 10))
    if (index === undefined) continue
    if (log.status === 'approved') approved[index]! += 1
    else rejected[index]! += 1
  }
  return {
    dates,
    decisions: approved.map((count, index) => count + rejected[index]!),
    approvalRate: approved.map((count, index) => {
      const total = count + rejected[index]!
      return total > 0 ? count / total : null
    }),
    sentinelHits: input.daily7d.map((day) => day.firings.fired + day.firings.error),
    actionSuccess: input.daily7d.map((day) => day.action_runs.success),
  }
}

/** 近 7 日运行趋势的四个系列：哨兵、动作各一摞，同一 Y 轴。 */
export const RUNTIME_SERIES = [
  { key: 'fired', name: '哨兵命中', stack: 'sentinel', pick: (day: RuntimeDay) => day.firings.fired },
  { key: 'error', name: '哨兵错误', stack: 'sentinel', pick: (day: RuntimeDay) => day.firings.error },
  { key: 'success', name: '动作成功', stack: 'action', pick: (day: RuntimeDay) => day.action_runs.success },
  { key: 'failed', name: '动作失败', stack: 'action', pick: (day: RuntimeDay) => day.action_runs.failed },
] as const

export function runtimeSeriesColor(theme: ChartTheme, key: (typeof RUNTIME_SERIES)[number]['key']): string {
  switch (key) {
    case 'fired':
      return theme.series[0]!
    case 'error':
      return theme.status.warning
    case 'success':
      return theme.status.success
    case 'failed':
      return theme.status.error
  }
}

export function runtimeTotal(days: RuntimeDay[]): number {
  return days.reduce((sum, day) => sum + day.firings.fired + day.firings.error + day.action_runs.success + day.action_runs.failed, 0)
}

/** 近 7 日运行趋势：按日堆叠柱，哨兵（命中/错误）与动作（成功/失败）两摞并排。 */
export function buildRuntimeTrendOption(days: RuntimeDay[], theme: ChartTheme): EChartsOption {
  const base = baseAxisOption(theme)
  return {
    ...base,
    animation: false,
    grid: { ...base.grid, top: 32 },
    legend: { ...base.legend, top: 0, left: 0, data: RUNTIME_SERIES.map((item) => item.name) },
    tooltip: { ...base.tooltip, trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: categoryAxis(theme, days.map((day) => formatDayLabel(day.date))),
    yAxis: valueAxis(theme),
    series: RUNTIME_SERIES.map((item) => ({
      name: item.name,
      type: 'bar' as const,
      stack: item.stack,
      barMaxWidth: 14,
      // 堆叠段之间留 2px 面板色缝，相邻段不糊在一起
      itemStyle: { color: runtimeSeriesColor(theme, item.key), borderColor: theme.surface, borderWidth: 1, borderRadius: [2, 2, 0, 0] },
      emphasis: { focus: 'series' as const },
      data: days.map((day) => item.pick(day)),
    })),
  }
}

/** 迷你图的读屏说明：逐日列出数值。 */
export function describeSpark(dates: string[], values: Array<number | null>, kind: 'count' | 'rate'): string {
  return dates.map((date, index) => {
    const value = values[index] ?? null
    return `${formatDayLabel(date)} ${kind === 'rate' ? formatPercent(value) : value ?? 0}`
  }).join('，')
}
