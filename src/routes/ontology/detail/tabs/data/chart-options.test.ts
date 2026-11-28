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
  sourceSliceColor,
} from './chart-options'

const theme = buildChartTheme('light')

function seriesOf<T>(option: { series?: unknown }): T[] {
  return (Array.isArray(option.series) ? option.series : [option.series]) as T[]
}

describe('buildTypeBarOption', () => {
  it('对象 / 关系分系列着色，「其他」灰色，类目与数据桶一一对应', () => {
    const option = buildTypeBarOption(theme, [
      { key: 'object:a', label: '设备', count: 5, selection: { kind: 'object', id: 'a' } },
      { key: 'link:b', label: '安装于', count: 3, selection: { kind: 'link', id: 'b' } },
      { key: 'other', label: '其他', count: 1, selection: null },
    ])
    const series = seriesOf<BarSeriesOption>(option)
    expect(series.map((item) => item.name)).toEqual(['对象实体', '实体关系', '其他'])
    expect(series[0]!.data).toEqual([5, null, null])
    expect(series[1]!.data).toEqual([null, 3, null])
    expect(series[2]!.itemStyle?.color).toBe(theme.axis)
    expect(series[0]!.itemStyle?.color).toBe(theme.series[0])
    expect(option.legend).toMatchObject({ top: 0 })
  })

  it('只有一个系列时不显示图例', () => {
    const option = buildTypeBarOption(theme, [{ key: 'object:a', label: '设备', count: 5, selection: { kind: 'object', id: 'a' } }])
    expect(seriesOf<BarSeriesOption>(option)).toHaveLength(1)
    expect(option.legend).toEqual({ show: false })
  })
})

describe('buildSourceDonutOption', () => {
  it('按分类色顺序着色，「其他」灰色', () => {
    const slices = [
      { key: 'pipeline', source: 'pipeline', label: '管道灌入', count: 8 },
      { key: 'other', source: null, label: '其他', count: 2 },
    ]
    const [pie] = seriesOf<PieSeriesOption>(buildSourceDonutOption(theme, slices))
    expect(pie!.data).toEqual([
      { name: '管道灌入', value: 8, cursor: 'pointer', itemStyle: { color: theme.series[0] } },
      { name: '其他', value: 2, cursor: 'default', itemStyle: { color: theme.axis } },
    ])
    expect(sourceSliceColor(theme, slices[0]!, 0)).toBe(theme.series[0])
  })
})

describe('buildActivityOption', () => {
  it('三条线：命中、成功（成功色）、失败（错误色，合计两类失败）', () => {
    const option = buildActivityOption(theme, [
      { date: '2026-01-01', firings: { fired: 3, error: 1 }, actionRuns: { success: 2, failed: 2 } },
    ])
    const series = seriesOf<LineSeriesOption>(option)
    expect(series.map((item) => item.name)).toEqual(['哨兵命中', '动作成功', '失败'])
    expect(series.map((item) => item.data)).toEqual([[3], [2], [3]])
    expect(series[1]!.lineStyle?.color).toBe(theme.status.success)
    expect(series[2]!.lineStyle?.color).toBe(theme.status.error)
    expect(option.xAxis).toMatchObject({ data: ['01-01'] })
  })
})

describe('buildTrendOption', () => {
  it('有更新序列时两条线并显示图例', () => {
    const option = buildTrendOption(theme, {
      createdDaily: [{ date: '2026-01-01', count: 1 }, { date: '2026-01-02', count: 2 }],
      updatedDaily: [{ date: '2026-01-01', count: 0 }, { date: '2026-01-02', count: 4 }],
    })
    expect(seriesOf<LineSeriesOption>(option).map((item) => item.name)).toEqual(['新增', '更新'])
    expect(option.legend).toMatchObject({ top: 0 })
  })

  it('关系类型只有新增', () => {
    const option = buildTrendOption(theme, { createdDaily: [{ date: '2026-01-01', count: 1 }] })
    expect(seriesOf<LineSeriesOption>(option)).toHaveLength(1)
    expect(option.legend).toEqual({ show: false })
  })
})

describe('字段值分布', () => {
  const field: InstanceStatsField = {
    name: 'status',
    label: '状态',
    kind: 'category',
    coverage: 1,
    values: [{ value: '运行', count: 5 }, { value: true, count: 2 }],
    otherCount: 3,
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

  it('没有选中时全部实色', () => {
    const [bar] = seriesOf<BarSeriesOption>(buildCategoryBarOption(theme, field))
    expect((bar!.data as Array<{ itemStyle: { opacity: number } }>).every((item) => item.itemStyle.opacity === 1)).toBe(true)
  })
})

describe('buildHistogramOption', () => {
  it('区间做类目，计数做数据', () => {
    const option = buildHistogramOption(theme, {
      name: 'hours',
      label: '运行小时',
      kind: 'number',
      coverage: 1,
      histogram: [{ from: 0, to: 1.5, count: 2 }, { from: 1.5, to: 3, count: 4 }],
    })
    expect(option.xAxis).toMatchObject({ data: ['0 ~ 1.5', '1.5 ~ 3'] })
    expect(seriesOf<BarSeriesOption>(option)[0]!.data).toEqual([2, 4])
  })
})
