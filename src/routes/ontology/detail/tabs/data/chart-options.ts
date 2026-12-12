// 实例数据标签的 echarts option：数据 → option 的确定性映射，配色全部取自 useChartTheme。
// 点击联动由组件按 dataIndex 回查自己的数据桶，option 里不放回调。

import type { EChartsOption, LineSeriesOption } from 'echarts'
import { baseAxisOption, categoryAxis, valueAxis, type ChartTheme } from '@/components/chart/theme'
import type { FilterValue, InstanceStatsField, InstanceTypeStats, RuntimeDay } from '@/interfaces/ontology/model'
import type { SourceSlice, TypeSlice } from './instance-browser'
import { formatFilterValue, formatNumber } from './instance-format'

const shortDate = (iso: string) => iso.slice(5)

// 照参考的系列配色：青绿是品牌主线（哨兵命中、新增实例、字段分布），蓝是动作成功，紫是更新实例。取分类色的对应槽位，深浅主题各有一套
const TEAL_SLOT = 2
const BLUE_SLOT = 0
const VIOLET_SLOT = 6

/** 函数式 formatter 的返回值按 HTML 渲染，类型名、取值里的 < & 要转义。 */
function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function dataIndexOf(params: unknown): number {
  const item = Array.isArray(params) ? params[0] : params
  return typeof (item as { dataIndex?: unknown })?.dataIndex === 'number' ? (item as { dataIndex: number }).dataIndex : -1
}

/** 类型分布横向条：每类一条，颜色取类型自己的颜色，没有时按分类色循环（照参考，不分对象/关系系列，不画图例）。 */
export function buildTypeBarOption(theme: ChartTheme, slices: TypeSlice[]): EChartsOption {
  const base = baseAxisOption(theme)
  return {
    ...base,
    legend: { show: false },
    grid: { left: 4, right: 40, top: 4, bottom: 4, containLabel: true },
    xAxis: { ...valueAxis(theme), axisLabel: { show: false } },
    yAxis: { ...categoryAxis(theme, slices.map((slice) => slice.label)), inverse: true, axisLine: { show: false } },
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (params: unknown) => {
        const slice = slices[dataIndexOf(params)]
        return slice ? `${escapeHtml(slice.label)}：${formatNumber(slice.count)} 条` : ''
      },
    },
    series: [{
      name: '类型分布',
      type: 'bar',
      barMaxWidth: 14,
      cursor: 'pointer',
      label: { show: true, position: 'right', color: theme.muted, fontSize: 11 },
      data: slices.map((slice, index) => ({
        value: slice.count,
        itemStyle: { color: slice.color || sourceSliceColor(theme, index), borderRadius: [0, 4, 4, 0] },
      })),
    }],
  }
}

/** 来源全部列出，超过分类色数量时循环取色（照参考）。 */
export function sourceSliceColor(theme: ChartTheme, index: number): string {
  return theme.series[index % theme.series.length]!
}

/** 来源构成环形图：图例由组件用 HTML 渲染（可点、带条数），图里不画 echarts legend。 */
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
        cursor: 'pointer',
        itemStyle: { color: sourceSliceColor(theme, index) },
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

/** 近 7 天运行活动：哨兵命中、动作成功（蓝）、失败（哨兵错误 + 动作失败）三条线；照参考不画图例，系列名在提示框里。 */
export function buildActivityOption(theme: ChartTheme, days: RuntimeDay[]): EChartsOption {
  const base = baseAxisOption(theme)
  return {
    ...base,
    legend: { show: false },
    grid: { ...base.grid, top: 12 },
    tooltip: { ...base.tooltip, trigger: 'axis' },
    xAxis: { ...categoryAxis(theme, days.map((day) => shortDate(day.date))), boundaryGap: false },
    yAxis: valueAxis(theme),
    series: [
      lineSeries('哨兵命中', theme.color(TEAL_SLOT), days.map((day) => day.firings?.fired ?? 0)),
      lineSeries('动作成功', theme.color(BLUE_SLOT), days.map((day) => day.action_runs?.success ?? 0)),
      lineSeries('失败', theme.status.error, days.map((day) => (day.firings?.error ?? 0) + (day.action_runs?.failed ?? 0)), 0.08),
    ],
  }
}

/** 类型画像：近 30 天新增实例（关系只有新增）/ 更新实例；照参考不画图例。 */
export function buildTrendOption(theme: ChartTheme, stats: Pick<InstanceTypeStats, 'created_daily' | 'updated_daily'>): EChartsOption {
  const base = baseAxisOption(theme)
  const updated = stats.updated_daily ?? []
  const series = [lineSeries('新增实例', theme.color(TEAL_SLOT), stats.created_daily.map((point) => point.count), 0.14)]
  if (updated.length) series.push(lineSeries('更新实例', theme.color(VIOLET_SLOT), updated.map((point) => point.count), 0.08))
  return {
    ...base,
    legend: { show: false },
    grid: { ...base.grid, top: 12 },
    tooltip: { ...base.tooltip, trigger: 'axis' },
    xAxis: { ...categoryAxis(theme, stats.created_daily.map((point) => shortDate(point.date))), boundaryGap: false },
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
  if ((field.other_count ?? 0) > 0) rows.push({ label: '其他', count: field.other_count!, value: null })
  return rows
}

/** 字段值分布的悬停文案（照参考）：取值行「X：N 条 · 点击筛选」，「其他」行「其余取值合计：N 条」。 */
export function categoryTooltipText(row: CategoryRow | undefined): string {
  if (!row) return ''
  return row.value === null
    ? `其余取值合计：${formatNumber(row.count)} 条`
    : `${escapeHtml(row.label)}：${formatNumber(row.count)} 条 · 点击筛选`
}

/** 每行 26px，加上下留白；至少 96px，免得一两个取值时条形被拉得很粗。 */
export function categoryChartHeight(field: InstanceStatsField): number {
  return Math.max(96, categoryRows(field).length * 26 + 16)
}

/**
 * 字段值分布：单字段单系列，统一用品牌青绿；被选中的取值保持实色，其余降透明。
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
    tooltip: { ...base.tooltip, trigger: 'item', formatter: (params: unknown) => categoryTooltipText(rows[dataIndexOf(params)]) },
    series: [{
      name: field.label,
      type: 'bar',
      barMaxWidth: 12,
      label: { show: true, position: 'right', color: theme.muted, fontSize: 11 },
      data: rows.map((row) => ({
        value: row.count,
        cursor: row.value === null ? 'default' : 'pointer',
        itemStyle: {
          color: row.value === null ? theme.axis : theme.color(TEAL_SLOT),
          opacity: row.value !== null && hasActive && !activeValues.includes(row.value) ? 0.4 : 1,
          borderRadius: [0, 4, 4, 0],
        },
      })),
    }],
  }
}

/** 数值直方图（只读）：等宽分桶，横轴标签隐藏，区间看提示框；区间照参考取整。 */
export function buildHistogramOption(theme: ChartTheme, field: InstanceStatsField): EChartsOption {
  const base = baseAxisOption(theme)
  const buckets = field.histogram ?? []
  const labels = buckets.map((bucket) => `${formatNumber(bucket.from)}~${formatNumber(bucket.to)}`)
  return {
    ...base,
    grid: { left: 4, right: 4, top: 8, bottom: 4, containLabel: true },
    xAxis: { ...categoryAxis(theme, labels), axisLabel: { show: false } },
    yAxis: valueAxis(theme),
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (params: unknown) => {
        const index = dataIndexOf(params)
        return index >= 0 ? `${labels[index]}：${formatNumber(buckets[index]?.count ?? 0)} 条` : ''
      },
    },
    series: [{
      name: field.label,
      type: 'bar',
      barCategoryGap: '16%',
      itemStyle: { color: theme.color(TEAL_SLOT), borderRadius: [3, 3, 0, 0] },
      data: buckets.map((bucket) => bucket.count),
    }],
  }
}
