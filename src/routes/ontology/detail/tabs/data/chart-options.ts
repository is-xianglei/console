// 实例数据标签的 echarts option：数据 → option 的确定性映射，配色全部取自 useChartTheme。
// 点击联动由组件按 dataIndex 回查自己的数据桶，option 里不放回调。

import type { BarSeriesOption, EChartsOption, LineSeriesOption } from 'echarts'
import { baseAxisOption, categoryAxis, valueAxis, type ChartTheme } from '@/components/chart/theme'
import type { FilterValue, InstanceStatsField, InstanceTypeStats, RuntimeDay } from '@/interfaces/ontology/model'
import type { SourceSlice, TypeSlice } from './instance-browser'
import { formatFilterValue, formatMetric } from './instance-format'

const shortDate = (iso: string) => iso.slice(5)

function legendOption(theme: ChartTheme) {
  return { ...baseAxisOption(theme).legend, top: 0, left: 0 }
}

/** 类型分布横向条：对象 / 关系各一个系列（颜色区分种类），「其他」灰色且不可点。 */
export function buildTypeBarOption(theme: ChartTheme, slices: TypeSlice[]): EChartsOption {
  const base = baseAxisOption(theme)
  const groups: Array<{ name: string; color: string; match: (slice: TypeSlice) => boolean; clickable: boolean }> = [
    { name: '对象实体', color: theme.color(0), match: (slice) => slice.selection?.kind === 'object', clickable: true },
    { name: '实体关系', color: theme.color(1), match: (slice) => slice.selection?.kind === 'link', clickable: true },
    { name: '其他', color: theme.axis, match: (slice) => slice.selection === null, clickable: false },
  ]
  const series: BarSeriesOption[] = groups
    .filter((group) => slices.some(group.match))
    .map((group) => ({
      name: group.name,
      type: 'bar',
      // 每个类目只有一个系列有值，堆叠只为让条形落在同一行
      stack: 'type',
      barMaxWidth: 14,
      cursor: group.clickable ? 'pointer' : 'default',
      itemStyle: { color: group.color, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', color: theme.muted, fontSize: 11 },
      data: slices.map((slice) => (group.match(slice) ? slice.count : null)),
    }))
  const showLegend = series.length > 1
  return {
    ...base,
    legend: showLegend ? legendOption(theme) : { show: false },
    grid: { left: 4, right: 40, top: showLegend ? 28 : 4, bottom: 4, containLabel: true },
    xAxis: { ...valueAxis(theme), axisLabel: { show: false } },
    yAxis: { ...categoryAxis(theme, slices.map((slice) => slice.label)), inverse: true, axisLine: { show: false } },
    tooltip: { ...base.tooltip, trigger: 'item', formatter: '{b}：{c} 条' },
    series,
  }
}

export function sourceSliceColor(theme: ChartTheme, slice: SourceSlice, index: number): string {
  return slice.source === null ? theme.axis : theme.color(index)
}

/** 来源构成环形图：图例由组件用 HTML 渲染（可点、带数量），图里不画 echarts legend。 */
export function buildSourceDonutOption(theme: ChartTheme, slices: SourceSlice[]): EChartsOption {
  const base = baseAxisOption(theme)
  return {
    textStyle: base.textStyle,
    tooltip: { ...base.tooltip, trigger: 'item', formatter: '{b}：{c} 条（{d}%）' },
    series: [{
      name: '来源构成',
      type: 'pie',
      radius: ['58%', '82%'],
      center: ['50%', '50%'],
      avoidLabelOverlap: true,
      label: { show: false },
      labelLine: { show: false },
      itemStyle: { borderColor: theme.surface, borderWidth: 2 },
      emphasis: { scale: true, scaleSize: 3 },
      data: slices.map((slice, index) => ({
        name: slice.label,
        value: slice.count,
        cursor: slice.source === null ? 'default' : 'pointer',
        itemStyle: { color: sourceSliceColor(theme, slice, index) },
      })),
    }],
  }
}

function lineSeries(name: string, color: string, data: number[], areaOpacity = 0.12): LineSeriesOption {
  return {
    name,
    type: 'line',
    smooth: true,
    symbol: 'circle',
    symbolSize: 4,
    showSymbol: data.length <= 10,
    lineStyle: { width: 2, color },
    itemStyle: { color },
    areaStyle: { color, opacity: areaOpacity },
    data,
  }
}

/** 近 7 天运行活动：哨兵命中、动作成功、失败（哨兵错误 + 动作失败）三条线。 */
export function buildActivityOption(theme: ChartTheme, days: RuntimeDay[]): EChartsOption {
  const base = baseAxisOption(theme)
  return {
    ...base,
    legend: legendOption(theme),
    grid: { ...base.grid, top: 32 },
    tooltip: { ...base.tooltip, trigger: 'axis' },
    xAxis: { ...categoryAxis(theme, days.map((day) => shortDate(day.date))), boundaryGap: false },
    yAxis: valueAxis(theme),
    series: [
      lineSeries('哨兵命中', theme.color(0), days.map((day) => day.firings?.fired ?? 0)),
      lineSeries('动作成功', theme.status.success, days.map((day) => day.actionRuns?.success ?? 0)),
      lineSeries('失败', theme.status.error, days.map((day) => (day.firings?.error ?? 0) + (day.actionRuns?.failed ?? 0)), 0.08),
    ],
  }
}

/** 类型画像：近 30 天新增（关系只有新增）/ 更新。 */
export function buildTrendOption(theme: ChartTheme, stats: Pick<InstanceTypeStats, 'createdDaily' | 'updatedDaily'>): EChartsOption {
  const base = baseAxisOption(theme)
  const updated = stats.updatedDaily ?? []
  const series = [lineSeries('新增', theme.color(0), stats.createdDaily.map((point) => point.count))]
  if (updated.length) series.push(lineSeries('更新', theme.color(1), updated.map((point) => point.count), 0.08))
  const showLegend = series.length > 1
  return {
    ...base,
    legend: showLegend ? legendOption(theme) : { show: false },
    grid: { ...base.grid, top: showLegend ? 32 : 8 },
    tooltip: { ...base.tooltip, trigger: 'axis' },
    xAxis: { ...categoryAxis(theme, stats.createdDaily.map((point) => shortDate(point.date))), boundaryGap: false },
    yAxis: valueAxis(theme),
    series,
  }
}

export interface CategoryRow {
  label: string
  count: number
  /** 「其他」为 null：不可点。 */
  value: FilterValue | null
}

export function categoryRows(field: InstanceStatsField): CategoryRow[] {
  const rows: CategoryRow[] = (field.values ?? []).map((item) => ({ label: formatFilterValue(item.value), count: item.count, value: item.value }))
  if ((field.otherCount ?? 0) > 0) rows.push({ label: '其他', count: field.otherCount!, value: null })
  return rows
}

/** 每行 26px，加上下留白；至少 96px，免得一两个取值时条形被拉得很粗。 */
export function categoryChartHeight(field: InstanceStatsField): number {
  return Math.max(96, categoryRows(field).length * 26 + 16)
}

/**
 * 字段值分布：单字段单系列，统一用首个分类色；被选中的取值保持实色，其余降透明。
 * 不按取值轮换颜色——那会让人误读出第二层含义。
 */
export function buildCategoryBarOption(theme: ChartTheme, field: InstanceStatsField, activeValues: FilterValue[] = []): EChartsOption {
  const base = baseAxisOption(theme)
  const rows = categoryRows(field)
  const hasActive = activeValues.length > 0
  return {
    ...base,
    grid: { left: 4, right: 40, top: 4, bottom: 4, containLabel: true },
    xAxis: { ...valueAxis(theme), axisLabel: { show: false } },
    yAxis: { ...categoryAxis(theme, rows.map((row) => row.label)), inverse: true, axisLine: { show: false } },
    tooltip: { ...base.tooltip, trigger: 'item', formatter: '{b}：{c} 条' },
    series: [{
      name: field.label,
      type: 'bar',
      barMaxWidth: 12,
      label: { show: true, position: 'right', color: theme.muted, fontSize: 11 },
      data: rows.map((row) => ({
        value: row.count,
        cursor: row.value === null ? 'default' : 'pointer',
        itemStyle: {
          color: row.value === null ? theme.axis : theme.color(0),
          opacity: row.value !== null && hasActive && !activeValues.includes(row.value) ? 0.4 : 1,
          borderRadius: [0, 4, 4, 0],
        },
      })),
    }],
  }
}

/** 数值直方图（只读）：等宽分桶，横轴标签隐藏，区间看提示框。 */
export function buildHistogramOption(theme: ChartTheme, field: InstanceStatsField): EChartsOption {
  const base = baseAxisOption(theme)
  const buckets = field.histogram ?? []
  return {
    ...base,
    grid: { left: 4, right: 4, top: 8, bottom: 4, containLabel: true },
    xAxis: { ...categoryAxis(theme, buckets.map((bucket) => `${formatMetric(bucket.from)} ~ ${formatMetric(bucket.to)}`)), axisLabel: { show: false } },
    yAxis: valueAxis(theme),
    tooltip: { ...base.tooltip, trigger: 'item', formatter: '{b}：{c} 条' },
    series: [{
      name: field.label,
      type: 'bar',
      barCategoryGap: '16%',
      itemStyle: { color: theme.color(0), borderRadius: [3, 3, 0, 0] },
      data: buckets.map((bucket) => bucket.count),
    }],
  }
}
