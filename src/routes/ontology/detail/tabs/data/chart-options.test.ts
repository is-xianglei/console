import { describe, expect, it } from 'vitest'
import type { BarSeriesOption, LineSeriesOption, PieSeriesOption } from 'echarts'
import { buildChartTheme } from '@/components/chart/theme'
import type { InstanceStatsField } from '@/interfaces/ontology/model'
import {
  buildActivityOption,
  buildCategoryBarOption,
  buildHistogramOption,
  buildSourceDonutOption,
  buildTrendOption,
  buildTypeBarOption,
  categoryChartHeight,
  categoryRows,
  categoryTooltipText,
  sourceSliceColor,
} from './chart-options'

const theme = buildChartTheme('light')

function seriesOf<T>(option: { series?: unknown }): T[] {
  return (Array.isArray(option.series) ? option.series : [option.series]) as T[]
}

describe('buildTypeBarOption', () => {
  it('单系列，每条用类型自己的颜色，没有时按分类色循环；不画图例', () => {
    const option = buildTypeBarOption(theme, [
      { key: 'object:a', label: '设备', count: 5, color: '#dc2626', selection: { kind: 'object', id: 'a' } },
      { key: 'link:b', label: '安装于', count: 3, color: null, selection: { kind: 'link', id: 'b' } },
    ])
    const series = seriesOf<BarSeriesOption>(option)
    expect(series).toHaveLength(1)
    const data = series[0]!.data as Array<{ value: number; itemStyle: { color: string } }>
    expect(data.map((item) => item.value)).toEqual([5, 3])
    expect(data.map((item) => item.itemStyle.color)).toEqual(['#dc2626', theme.series[1]])
    expect(option.legend).toEqual({ show: false })
  })

  it('悬停写「名称：N 条」，名称转义', () => {
    const option = buildTypeBarOption(theme, [{ key: 'object:a', label: '<泵>', count: 1200, color: null, selection: { kind: 'object', id: 'a' } }])
    const formatter = (option.tooltip as { formatter: (params: unknown) => string }).formatter
    expect(formatter({ dataIndex: 0 })).toBe('&lt;泵&gt;：1,200 条')
  })
})

describe('buildSourceDonutOption', () => {
  it('按分类色顺序着色，扇区都可点', () => {
    const slices = [
      { key: 'pipeline', source: 'pipeline', label: '管道灌入', count: 8 },
      { key: 'manual', source: 'manual', label: '手工录入', count: 2 },
    ]
    const [pie] = seriesOf<PieSeriesOption>(buildSourceDonutOption(theme, slices))
    expect(pie!.data).toEqual([
      { name: '管道灌入', value: 8, cursor: 'pointer', itemStyle: { color: theme.series[0] } },
      { name: '手工录入', value: 2, cursor: 'pointer', itemStyle: { color: theme.series[1] } },
    ])
  })

  it('来源超过分类色数量时循环取色', () => {
    expect(sourceSliceColor(theme, 0)).toBe(theme.series[0])
    expect(sourceSliceColor(theme, theme.series.length)).toBe(theme.series[0])
    expect(sourceSliceColor(theme, theme.series.length + 1)).toBe(theme.series[1])
  })
})

describe('buildActivityOption', () => {
  it('三条线：命中（青绿）、成功（蓝）、失败（错误色，合计两类失败）；不画图例', () => {
    const option = buildActivityOption(theme, [
      { date: '2026-01-01', firings: { fired: 3, error: 1 }, action_runs: { success: 2, failed: 2 } },
    ])
    const series = seriesOf<LineSeriesOption>(option)
    expect(series.map((item) => item.name)).toEqual(['哨兵命中', '动作成功', '失败'])
    expect(series.map((item) => item.data)).toEqual([[3], [2], [3]])
    expect(series[0]!.lineStyle?.color).toBe(theme.series[2])
    expect(series[1]!.lineStyle?.color).toBe(theme.series[0])
    expect(series[2]!.lineStyle?.color).toBe(theme.status.error)
    expect(option.xAxis).toMatchObject({ data: ['01-01'] })
    expect(option.legend).toEqual({ show: false })
  })
})

describe('buildTrendOption', () => {
  it('有更新序列时两条线：新增实例 / 更新实例', () => {
    const option = buildTrendOption(theme, {
      created_daily: [{ date: '2026-01-01', count: 1 }, { date: '2026-01-02', count: 2 }],
      updated_daily: [{ date: '2026-01-01', count: 0 }, { date: '2026-01-02', count: 4 }],
    })
    expect(seriesOf<LineSeriesOption>(option).map((item) => item.name)).toEqual(['新增实例', '更新实例'])
    expect(option.legend).toEqual({ show: false })
  })

  it('关系类型只有新增', () => {
    const option = buildTrendOption(theme, { created_daily: [{ date: '2026-01-01', count: 1 }] })
    expect(seriesOf<LineSeriesOption>(option)).toHaveLength(1)
  })
})

describe('字段值分布', () => {
  const field: InstanceStatsField = {
    name: 'status',
    label: '状态',
    kind: 'category',
    coverage: 1,
    values: [{ value: '运行', count: 5 }, { value: true, count: 2 }],
    other_count: 3,
  }

  it('取值行带「其他」，布尔转中文', () => {
    expect(categoryRows(field)).toEqual([
      { label: '运行', count: 5, value: '运行' },
      { label: '是', count: 2, value: true },
      { label: '其他', count: 3, value: null },
    ])
    expect(categoryChartHeight(field)).toBe(96)
    expect(categoryChartHeight({ ...field, values: Array.from({ length: 10 }, (_, index) => ({ value: index, count: 1 })) })).toBe(11 * 26 + 16)
  })

  it('选中的取值实色，其余降透明，「其他」不受影响', () => {
    const [bar] = seriesOf<BarSeriesOption>(buildCategoryBarOption(theme, field, ['运行']))
    const opacities = (bar!.data as Array<{ itemStyle: { opacity: number } }>).map((item) => item.itemStyle.opacity)
    expect(opacities).toEqual([1, 0.4, 1])
  })

  it('悬停：取值行「X：N 条 · 点击筛选」，「其他」行「其余取值合计：N 条」', () => {
    const rows = categoryRows(field)
    expect(categoryTooltipText(rows[0])).toBe('运行：5 条 · 点击筛选')
    expect(categoryTooltipText(rows[2])).toBe('其余取值合计：3 条')
    const option = buildCategoryBarOption(theme, field)
    const formatter = (option.tooltip as { formatter: (params: unknown) => string }).formatter
    expect(formatter({ dataIndex: 1 })).toBe('是：2 条 · 点击筛选')
  })

  it('没有选中时全部实色', () => {
    const [bar] = seriesOf<BarSeriesOption>(buildCategoryBarOption(theme, field))
    expect((bar!.data as Array<{ itemStyle: { opacity: number } }>).every((item) => item.itemStyle.opacity === 1)).toBe(true)
  })
})

describe('buildHistogramOption', () => {
  it('区间取整做类目，计数做数据', () => {
    const option = buildHistogramOption(theme, {
      name: 'hours',
      label: '运行小时',
      kind: 'number',
      coverage: 1,
      histogram: [{ from: 0, to: 1.5, count: 2 }, { from: 1.5, to: 1200.4, count: 4 }],
    })
    expect(option.xAxis).toMatchObject({ data: ['0~2', '2~1,200'] })
    expect(seriesOf<BarSeriesOption>(option)[0]!.data).toEqual([2, 4])
  })
})
