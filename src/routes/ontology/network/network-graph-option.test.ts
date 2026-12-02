import { describe, expect, it } from 'vitest'
// 只取配色构造函数，绕开 @/components 里的 .vue 桶文件，单测不必加载 Vue 编译插件。
import { buildChartTheme } from '@/components/chart/theme'
import type { NetworkGraphEdge, NetworkGraphNode, NetworkOntologySection } from '@/interfaces/ontology/model'
import {
  analysisColors,
  baseEdgeStyle,
  buildNetworkGraphOption,
  escapeHtml,
  hasActiveAnalysis,
  isNetworkViewPin,
  NETWORK_VIEW_PIN_ID_PREFIX,
  VIOLET_SLOT,
  withAlpha,
  type BuildNetworkGraphOptionInput,
} from './network-graph-option'
import { clusterLayout, fitLayoutToViewport, NETWORK_VIEW_INSETS, networkViewBox, relaxForClearance } from './network-model'

const light = buildChartTheme('light')
const dark = buildChartTheme('dark')

const sections: Pick<NetworkOntologySection, 'id' | 'name'>[] = [
  { id: 1, name: '设备运维' },
  { id: 2, name: '质量追溯' },
]
const colors = new Map([[1, light.series[0]!,], [2, light.series[1]!]])

function makeNode(overrides: Partial<NetworkGraphNode>): NetworkGraphNode {
  return { id: 'o1:instance:i1', entity_id: 'i1', kind: 'instance', label: '节点', ontology_id: 1, ontology_name: '设备运维', ...overrides }
}

const nodes: NetworkGraphNode[] = [
  makeNode({ id: 'o1:type:t1', entity_id: 't1', kind: 'object_type', label: '设备', technical_name: 'device' }),
  makeNode({ id: 'o2:type:t2', entity_id: 't2', kind: 'object_type', label: '批次', ontology_id: 2, ontology_name: '质量追溯' }),
  makeNode({ id: 'o1:instance:i1', entity_id: 'i1', label: '1#泵', object_type_id: 't1', object_type_label: '设备' }),
  makeNode({ id: 'o1:instance:i2', entity_id: 'i2', label: '2#泵', object_type_id: 't1', object_type_label: '设备' }),
  makeNode({ id: 'o1:instance:i3', entity_id: 'i3', label: '孤立实例' }),
]
const edges: NetworkGraphEdge[] = [
  { id: 'o1:link:l1', kind: 'relation', source: 'o1:instance:i1', target: 'o1:instance:i2', label: '并行' },
  { id: 'o1:schema:s1', kind: 'schema_relation', source: 'o1:type:t1', target: 'o2:type:t2', label: '对齐' },
  { id: 'o1:contains:c2', kind: 'contains', source: 'o1:type:t1', target: 'o1:instance:i2', label: '实例' },
  { id: 'bridge:x', kind: 'bridge', source: 'o1:type:t1', target: 'o2:type:t2', label: '同名' },
]

type Series = {
  type: string
  layout: string
  zoom: number
  center?: [number, number]
  categories: { name: string }[]
  data: Record<string, unknown>[]
  links: Record<string, unknown>[]
  emphasis: { focus: string }
  blur: { itemStyle: { opacity: number } }
}

function build(overrides: Partial<BuildNetworkGraphOptionInput> = {}) {
  return buildNetworkGraphOption({ theme: light, nodes, edges, sections, colors, ...overrides })
}

function seriesOf(option: ReturnType<typeof build>): Series {
  return ((option as { series?: unknown[] }).series ?? [])[0] as Series
}

type Item = {
  id: string
  symbolSize: number
  itemStyle: { color: string; borderColor: string; borderWidth: number; borderType?: string; opacity: number }
  label: { position: string; fontSize: number; backgroundColor: string; borderWidth: number; opacity: number }
}

function nodeMap(series: Series) {
  return new Map(series.data.map((datum) => [String(datum.id), datum as unknown as Item]))
}

type Link = {
  id: string
  symbol: [string, string]
  lineStyle: { color: string; width: number; opacity: number; type: string | number[]; curveness: number }
  emphasis: { label: { show: boolean } }
}

function linkMap(series: Series) {
  return new Map(series.links.map((link) => [String(link.id), link as unknown as Link]))
}

describe('withAlpha / escapeHtml', () => {
  it('输出 rgba 字符串，非 6 位十六进制也能解析', () => {
    expect(withAlpha('#3b82f6', 0.5)).toBe('rgba(59,130,246,0.5)')
    expect(withAlpha('#fff', 1)).toBe('rgba(255,255,255,1)')
  })

  it('转义 tooltip 里的标签，防止业务数据注入 HTML', () => {
    expect(escapeHtml('<b>"1#泵" & 高压</b>')).toBe('&lt;b&gt;&quot;1#泵&quot; &amp; 高压&lt;/b&gt;')
  })
})

describe('网络 10 色', () => {
  it('前 8 色就是共享分类色，第 9、10 色只追加在后面', () => {
    for (const theme of [light, dark]) {
      expect(theme.series).toHaveLength(8)
      expect(theme.seriesExtended).toHaveLength(10)
      expect(theme.seriesExtended.slice(0, 8)).toEqual([...theme.series])
      expect(new Set(theme.seriesExtended).size).toBe(10)
    }
  })
})

describe('baseEdgeStyle', () => {
  it('schema_relation / relation 实线带箭头且有曲率', () => {
    for (const kind of ['relation', 'schema_relation'] as const) {
      const style = baseEdgeStyle(kind)
      expect(style.lineType).toBe('solid')
      expect(style.arrow).toBe(true)
      expect(style.curveness).toBeGreaterThan(0)
    }
  })

  it('contains / attribute 灰色点线，bridge 长虚线，都不带箭头', () => {
    for (const kind of ['contains', 'attribute'] as const) {
      const style = baseEdgeStyle(kind)
      expect(style.lineType).toEqual([2, 4])
      expect(style.arrow).toBe(false)
    }
    const bridge = baseEdgeStyle('bridge')
    expect(bridge.lineType).toEqual([6, 5])
    expect(bridge.arrow).toBe(false)
  })
})

describe('hasActiveAnalysis', () => {
  it('任一集合非空即激活', () => {
    expect(hasActiveAnalysis(undefined)).toBe(false)
    expect(hasActiveAnalysis({})).toBe(false)
    expect(hasActiveAnalysis({ changeNodeId: 'o1:instance:i1' })).toBe(true)
    expect(hasActiveAnalysis({ indirectImpactIds: new Set(['a']) })).toBe(true)
    expect(hasActiveAnalysis({ pathEdgeIds: new Set(['e']) })).toBe(false)
  })
})

describe('analysisColors', () => {
  it('路径蓝、变更紫取自分类色板紫槽、直接橙、间接红', () => {
    expect(analysisColors(light)).toEqual({
      path: light.status.info,
      change: light.series[VIOLET_SLOT],
      direct: light.status.warning,
      indirect: light.status.error,
    })
  })
})

describe('buildNetworkGraphOption', () => {
  it('graph series：layout=none，坐标直读，视图中心与缩放注入', () => {
    const series = seriesOf(build({ positions: new Map([['o1:type:t1', { x: 500, y: 300 }]]), center: [480, 310], zoom: 1.4 }))
    expect(series.type).toBe('graph')
    expect(series.layout).toBe('none')
    expect(series.zoom).toBe(1.4)
    expect(series.center).toEqual([480, 310])
    expect(series.categories.map((category) => category.name)).toEqual(['设备运维', '质量追溯'])
    const positioned = nodeMap(series).get('o1:type:t1')!
    expect([(positioned as unknown as { x: number }).x, (positioned as unknown as { y: number }).y]).toEqual([500, 300])
  })

  it('对象类型排在数据前面，让标签防重叠时类型优先占位', () => {
    const series = seriesOf(build())
    expect(series.data[0]!.id).toBe('o1:type:t1')
    expect(series.data[1]!.id).toBe('o2:type:t2')
    expect(series.data).toHaveLength(nodes.length)
  })

  it('节点按本体着色；超出色板的本体用主题灰', () => {
    const series = seriesOf(build())
    const byId = nodeMap(series)
    expect(byId.get('o1:type:t1')!.itemStyle.color).toBe(light.series[0])
    expect(byId.get('o2:type:t2')!.itemStyle.color).toBe(light.series[1])
    expect(byId.get('o1:instance:i3')!.itemStyle.color).toBe(light.series[0])

    const fallback = nodeMap(seriesOf(build({ colors: new Map() }))) as Map<string, Item>
    expect(fallback.get('o1:type:t1')!.itemStyle.color).toBe(light.muted)
  })

  it('尺寸：类型 30–50，实例 14–22，同度数下类型更大', () => {
    const byId = nodeMap(seriesOf(build()))
    const typeSize = byId.get('o1:type:t1')!.symbolSize
    const instanceSize = byId.get('o1:instance:i1')!.symbolSize
    expect(typeSize).toBeGreaterThanOrEqual(30)
    expect(typeSize).toBeLessThanOrEqual(50)
    expect(instanceSize).toBeGreaterThanOrEqual(14)
    expect(instanceSize).toBeLessThanOrEqual(22)
    expect(typeSize).toBeGreaterThan(instanceSize)
  })

  it('标签：类型胶囊、实例透明小字，都挂在节点下方', () => {
    const byId = nodeMap(seriesOf(build()))
    const typeLabel = byId.get('o1:type:t1')!.label
    const instanceLabel = byId.get('o1:instance:i1')!.label
    expect(typeLabel.position).toBe('bottom')
    expect(instanceLabel.position).toBe('bottom')
    expect(typeLabel.backgroundColor).toBe(light.tooltipBg)
    expect(typeLabel.borderWidth).toBeGreaterThanOrEqual(1)
    expect(instanceLabel.backgroundColor).toBe('transparent')
    expect(instanceLabel.borderWidth).toBe(0)
    expect(instanceLabel.fontSize).toBeLessThan(typeLabel.fontSize)
  })

  it('边：关系与结构边用源本体色、带箭头；contains 灰点线；bridge 紫虚线', () => {
    const links = linkMap(seriesOf(build()))
    const relation = links.get('o1:link:l1')!
    expect(relation.symbol).toEqual(['none', 'arrow'])
    expect(relation.lineStyle.color).toBe(light.series[0])
    expect(relation.lineStyle.type).toBe('solid')
    expect(relation.lineStyle.curveness).toBeGreaterThan(0)

    const schema = links.get('o1:schema:s1')!
    expect(schema.symbol).toEqual(['none', 'arrow'])
    expect(schema.lineStyle.color).toBe(light.series[0])

    const contains = links.get('o1:contains:c2')!
    expect(contains.symbol).toEqual(['none', 'none'])
    expect(contains.lineStyle.color).toBe(light.axis)
    expect(contains.lineStyle.type).toEqual([2, 4])

    const bridge = links.get('bridge:x')!
    expect(bridge.lineStyle.color).toBe(light.color(VIOLET_SLOT))
    expect(bridge.lineStyle.type).toEqual([6, 5])
  })

  it('只有实例关系边与桥接边悬停时显示标签（同参考）', () => {
    const links = linkMap(seriesOf(build()))
    expect(links.get('o1:link:l1')!.emphasis.label.show).toBe(true)
    expect(links.get('bridge:x')!.emphasis.label.show).toBe(true)
    expect(links.get('o1:schema:s1')!.emphasis.label.show).toBe(false)
    expect(links.get('o1:contains:c2')!.emphasis.label.show).toBe(false)
  })

  it('悬停联动用原生 adjacency，blur 淡出其余元素', () => {
    const series = seriesOf(build())
    expect(series.emphasis.focus).toBe('adjacency')
    expect(series.blur.itemStyle.opacity).toBeCloseTo(0.15)
  })

  it('路径高亮：路径节点蓝描边、路径边加粗为蓝，其余压暗，桥接边不压暗', () => {
    const series = seriesOf(build({
      highlight: { pathNodeIds: new Set(['o1:instance:i1']), pathEdgeIds: new Set(['o1:link:l1']) },
    }))
    const byId = nodeMap(series)
    expect(byId.get('o1:instance:i1')!.itemStyle.borderColor).toBe(light.status.info)
    expect(byId.get('o1:instance:i1')!.itemStyle.borderWidth).toBe(3)
    expect(byId.get('o1:instance:i2')!.itemStyle.opacity).toBe(0.12)
    const links = linkMap(series)
    expect(links.get('o1:link:l1')!.lineStyle.color).toBe(light.status.info)
    expect(links.get('o1:link:l1')!.lineStyle.width).toBe(3.2)
    expect(links.get('o1:contains:c2')!.lineStyle.opacity).toBe(0.06)
    expect(links.get('o1:schema:s1')!.lineStyle.opacity).toBe(0.06)
    expect(links.get('bridge:x')!.lineStyle.opacity).toBe(baseEdgeStyle('bridge').opacity)
    expect(series.emphasis.focus).toBe('none')
  })

  it('分析态下不在路径上的实例关系边一律染橙（路径模式也一样）', () => {
    const extra: NetworkGraphEdge = { id: 'o1:link:l2', kind: 'relation', source: 'o1:instance:i2', target: 'o1:instance:i3', label: '并行' }
    const links = linkMap(seriesOf(build({
      edges: [...edges, extra],
      highlight: { pathNodeIds: new Set(['o1:instance:i1']), pathEdgeIds: new Set(['o1:link:l1']) },
    })))
    expect(links.get('o1:link:l2')!.lineStyle.color).toBe(light.status.warning)
    expect(links.get('o1:link:l2')!.lineStyle.width).toBe(2.6)
  })

  it('推演高亮：变更紫、直接橙、间接红虚线，关系边橙', () => {
    const series = seriesOf(build({
      highlight: {
        changeNodeId: 'o1:instance:i1',
        directImpactIds: new Set(['o1:instance:i2']),
        indirectImpactIds: new Set(['o1:instance:i3']),
      },
    }))
    const byId = nodeMap(series)
    expect(byId.get('o1:instance:i1')!.itemStyle.borderColor).toBe(light.series[VIOLET_SLOT])
    expect(byId.get('o1:instance:i2')!.itemStyle.borderColor).toBe(light.status.warning)
    expect(byId.get('o1:instance:i3')!.itemStyle.borderColor).toBe(light.status.error)
    expect(byId.get('o1:instance:i3')!.itemStyle.borderType).toBe('dashed')
    expect(byId.get('o1:type:t1')!.itemStyle.opacity).toBe(0.12)
    expect(linkMap(series).get('o1:link:l1')!.lineStyle.color).toBe(light.status.warning)
  })

  it('选中节点用主题前景色加粗描边，即使处于分析态', () => {
    const series = seriesOf(build({
      selectedNodeId: 'o2:type:t2',
      highlight: { changeNodeId: 'o1:instance:i1' },
    }))
    const selected = nodeMap(series).get('o2:type:t2')!
    expect(selected.itemStyle.borderColor).toBe(light.text)
    expect(selected.itemStyle.borderWidth).toBe(2.6)
    expect(selected.itemStyle.opacity).toBe(0.12)
  })

  it('暗色主题换整套颜色', () => {
    const series = seriesOf(build({
      theme: dark,
      colors: new Map([[1, dark.series[0]!], [2, dark.series[1]!]]),
    }))
    const byId = nodeMap(series)
    expect(byId.get('o1:type:t1')!.itemStyle.color).toBe(dark.series[0])
    expect(byId.get('o1:type:t1')!.label.backgroundColor).toBe(dark.tooltipBg)
  })

  it('传入画布尺寸时追加两个不绘制的角点，把外接框锁成视图盒', () => {
    // 一行的三个类型：不外接框比视图盒扁得多，ECharts 会纵向拉伸 sy ≠ sx，圆变椭圆。
    const rowNodes = ['a', 'b', 'c'].map((id) => makeNode({
      id: `o1:type:${id}`, entity_id: id, kind: 'object_type', object_type_id: id, label: id,
    }))
    const viewSize = { width: 1200, height: 800 }
    const box = networkViewBox(viewSize.width, viewSize.height, NETWORK_VIEW_INSETS)
    const fitted = fitLayoutToViewport(clusterLayout(rowNodes, []), viewSize.width, viewSize.height)
    const relaxed = relaxForClearance(fitted.positions, rowNodes, [], { bounds: box })

    const scales = (points: Iterable<{ x: number; y: number }>) => {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const point of points) {
        minX = Math.min(minX, point.x)
        minY = Math.min(minY, point.y)
        maxX = Math.max(maxX, point.x)
        maxY = Math.max(maxY, point.y)
      }
      return { sx: box.w / (maxX - minX), sy: box.h / (maxY - minY) }
    }
    const bare = scales(relaxed.values())
    expect(Math.abs(bare.sy - bare.sx)).toBeGreaterThan(0.5)

    const series = seriesOf(buildNetworkGraphOption({
      theme: light, nodes: rowNodes, edges: [], sections: [sections[0]!], colors,
      positions: relaxed, center: fitted.center, viewSize, viewInsets: NETWORK_VIEW_INSETS,
    }))
    const pins = series.data.filter((datum) => isNetworkViewPin(String(datum.id)))
    expect(pins).toHaveLength(2)
    for (const pin of pins) expect(pin.symbol).toBe('none')
    expect(series.data.length).toBe(rowNodes.length + 2)

    const locked = scales(series.data.map((datum) => ({ x: Number(datum.x), y: Number(datum.y) })))
    expect(locked.sx).toBeCloseTo(1, 6)
    expect(locked.sy).toBeCloseTo(1, 6)
  })

  it('没有画布尺寸时不放角点', () => {
    const series = seriesOf(build())
    expect(series.data.some((datum) => isNetworkViewPin(String(datum.id)))).toBe(false)
  })

  it('视图盒角点 id 前缀稳定，能识别为不可交互元素', () => {
    expect(isNetworkViewPin(`${NETWORK_VIEW_PIN_ID_PREFIX}0`)).toBe(true)
    expect(isNetworkViewPin('o1:type:t1')).toBe(false)
    expect(isNetworkViewPin(undefined)).toBe(false)
  })

  it('空图安全且确定性', () => {
    const empty = seriesOf(buildNetworkGraphOption({ theme: light, nodes: [], edges: [], sections: [], colors: new Map() }))
    expect(empty.data).toHaveLength(0)
    expect(empty.links).toHaveLength(0)
    expect(JSON.stringify(build())).toBe(JSON.stringify(build()))
  })

  it('tooltip 转义标签并为角点返回空串', () => {
    const option = build() as { tooltip: { formatter: (params: { dataType?: string; data?: Record<string, unknown> }) => string } }
    expect(option.tooltip.formatter({ dataType: 'node', data: { nodeLabel: '<b>1#泵</b>', nodeOntologyName: '设备', nodeKindName: '实例' } }))
      .toBe('&lt;b&gt;1#泵&lt;/b&gt;<br/>设备 · 实例')
    expect(option.tooltip.formatter({ dataType: 'edge', data: { edgeLabel: '安装于' } })).toBe('安装于')
    expect(option.tooltip.formatter({ dataType: 'node', data: { id: `${NETWORK_VIEW_PIN_ID_PREFIX}0` } })).toBe('')
  })

  it('tooltip 的类型一栏：实例写「实例」，不写对象类型名（同参考）', () => {
    const byId = nodeMap(seriesOf(build())) as unknown as Map<string, { nodeKindName: string }>
    expect(byId.get('o1:instance:i1')!.nodeKindName).toBe('实例')
    expect(byId.get('o1:type:t1')!.nodeKindName).toBe('对象类型')
  })
})
