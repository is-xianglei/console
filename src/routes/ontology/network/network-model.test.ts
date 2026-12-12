import { describe, expect, it } from 'vitest'
import type { NetworkGraphEdge, NetworkGraphNode, NetworkOntologySection } from '@/interfaces/ontology/model'
import {
  clusterLayout,
  declutterLabels,
  degreeMap,
  labelBoxSize,
  fitLayoutToViewport,
  legendItems,
  maxDegreeOf,
  mergeOverlay,
  NETWORK_VIEW_INSETS,
  networkViewBox,
  nodeSize,
  ontologyColorMap,
  relaxForClearance,
} from './network-model'

const PALETTE = ['#111111', '#222222', '#333333']

function makeNode(overrides: Partial<NetworkGraphNode>): NetworkGraphNode {
  return {
    id: 'o1:instance:x',
    entity_id: 'x',
    kind: 'instance',
    label: '节点',
    ontology_id: 1,
    ontology_name: '本体一',
    ...overrides,
  }
}

const typeNode = (overrides: Partial<NetworkGraphNode>) =>
  makeNode({ kind: 'object_type', id: 'o1:type:a1', entity_id: 'a1', object_type_id: 'a1', label: '类型', ...overrides })

describe('ontologyColorMap', () => {
  it('按本体顺序取色板固定槽位', () => {
    const colors = ontologyColorMap([{ id: 1 }, { id: 2 }], PALETTE)
    expect(colors.get(1)).toBe(PALETTE[0])
    expect(colors.get(2)).toBe(PALETTE[1])
  })

  it('超出色板的本体从头循环取色（同参考）', () => {
    const colors = ontologyColorMap([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }], PALETTE)
    expect(colors.size).toBe(5)
    expect(colors.get(4)).toBe(PALETTE[0])
    expect(colors.get(5)).toBe(PALETTE[1])
  })

  it('颜色跟随本次返回的本体顺序', () => {
    expect(ontologyColorMap([{ id: 2 }, { id: 1 }], PALETTE).get(2)).toBe(PALETTE[0])
  })

  it('空色板不崩', () => {
    expect(ontologyColorMap([{ id: 1 }], []).size).toBe(0)
  })
})

describe('degreeMap / maxDegreeOf', () => {
  const edges: NetworkGraphEdge[] = [
    { id: 'e1', kind: 'relation', source: 'a', target: 'b', label: '关联' },
    { id: 'e2', kind: 'schema_relation', source: 'a', target: 'c', label: '结构' },
    { id: 'e3', kind: 'bridge', source: 'b', target: 'd', label: '同名' },
  ]

  it('统计无向度数，桥接边不计入', () => {
    const degrees = degreeMap(edges)
    expect(degrees.get('a')).toBe(2)
    expect(degrees.get('b')).toBe(1)
    expect(degrees.get('c')).toBe(1)
    expect(degrees.has('d')).toBe(false)
    expect(maxDegreeOf(edges)).toBe(2)
  })

  it('空边集安全', () => {
    expect(degreeMap([]).size).toBe(0)
    expect(maxDegreeOf([])).toBe(0)
  })
})

describe('nodeSize', () => {
  it('对象类型 30–50、实例 14–22，同度数下类型更大，随度数单调放大', () => {
    expect(nodeSize({ kind: 'object_type' }, 0, 4)).toBe(30)
    expect(nodeSize({ kind: 'object_type' }, 4, 4)).toBe(50)
    expect(nodeSize({ kind: 'instance' }, 0, 4)).toBe(14)
    expect(nodeSize({ kind: 'instance' }, 4, 4)).toBe(22)
    expect(nodeSize({ kind: 'object_type' }, 0, 4)).toBeGreaterThan(nodeSize({ kind: 'instance' }, 4, 4))
  })

  it('越界度数被夹紧，maxDegree=0 不退化为 NaN', () => {
    expect(nodeSize({ kind: 'object_type' }, 99, 4)).toBe(nodeSize({ kind: 'object_type' }, 4, 4))
    expect(Number.isFinite(nodeSize({ kind: 'instance' }, 0, 0))).toBe(true)
  })
})

describe('clusterLayout', () => {
  const a1 = typeNode({})
  const a2 = typeNode({ id: 'o1:type:a2', entity_id: 'a2', object_type_id: 'a2', label: '下游' })
  const a3 = typeNode({ id: 'o1:type:a3', entity_id: 'a3', object_type_id: 'a3', label: '孤立' })
  const b1 = typeNode({ id: 'o2:type:b1', entity_id: 'b1', object_type_id: 'b1', ontology_id: 2, ontology_name: '本体二' })
  const i1 = makeNode({ id: 'o1:instance:i1', entity_id: 'i1', object_type_id: 'a1' })
  const nodes = [a1, a2, a3, b1, i1]
  const edges: NetworkGraphEdge[] = [{ id: 's1', kind: 'schema_relation', source: 'o1:type:a1', target: 'o1:type:a2', label: '下游' }]

  it('每个节点都有确定坐标，下游类型排在根右侧', () => {
    const first = clusterLayout(nodes, edges)
    const second = clusterLayout(nodes, edges)
    expect(first.positions.size).toBe(nodes.length)
    for (const [id, point] of first.positions) expect(second.positions.get(id)).toEqual(point)
    expect(first.positions.get('o1:type:a2')!.x).toBeGreaterThan(first.positions.get('o1:type:a1')!.x)
  })

  it('不同本体的簇外接框互不重叠，孤立类型留在自己簇内', () => {
    const { positions } = clusterLayout(nodes, edges)
    const ranges = (ontologyId: number) => {
      const points = [...positions.entries()]
        .filter(([id]) => nodes.find((node) => node.id === id)?.ontology_id === ontologyId)
        .map(([, point]) => point)
      return {
        minX: Math.min(...points.map((p) => p.x)),
        maxX: Math.max(...points.map((p) => p.x)),
        minY: Math.min(...points.map((p) => p.y)),
        maxY: Math.max(...points.map((p) => p.y)),
      }
    }
    const o1 = ranges(1)
    const o2 = ranges(2)
    const separated = o1.maxX < o2.minX || o2.maxX < o1.minX || o1.maxY < o2.minY || o2.maxY < o1.minY
    expect(separated).toBe(true)
    const isolated = positions.get('o1:type:a3')!
    expect(isolated.x).toBeGreaterThanOrEqual(o1.minX)
    expect(isolated.x).toBeLessThanOrEqual(o1.maxX)
    expect(isolated.y).toBeGreaterThanOrEqual(o1.minY)
    expect(isolated.y).toBeLessThanOrEqual(o1.maxY)
  })

  it('实例围绕所属类型成环', () => {
    const { positions } = clusterLayout(nodes, edges)
    const type = positions.get('o1:type:a1')!
    const instance = positions.get('o1:instance:i1')!
    const distance = Math.hypot(instance.x - type.x, instance.y - type.y)
    expect(distance).toBeGreaterThan(0)
    expect(distance).toBeLessThan(400)
  })

  it('类型 id 在不同本体重名时，实例挂到同本体同类型的锚点上', () => {
    const typeA = typeNode({ id: 'o1:type:t', entity_id: 't', object_type_id: 't' })
    const typeB = typeNode({ id: 'o2:type:t', entity_id: 't', object_type_id: 't', ontology_id: 2, ontology_name: '本体二' })
    const instanceB = makeNode({ id: 'o2:instance:x', entity_id: 'x', object_type_id: 't', ontology_id: 2, ontology_name: '本体二' })
    const { positions } = clusterLayout([typeA, typeB, instanceB], [])
    const distanceToB = Math.hypot(positions.get('o2:instance:x')!.x - positions.get('o2:type:t')!.x,
      positions.get('o2:instance:x')!.y - positions.get('o2:type:t')!.y)
    const distanceToA = Math.hypot(positions.get('o2:instance:x')!.x - positions.get('o1:type:t')!.x,
      positions.get('o2:instance:x')!.y - positions.get('o1:type:t')!.y)
    expect(distanceToB).toBeLessThan(distanceToA)
  })

  it('组件内 BFS 序与全局序错开时不能丢节点', () => {
    const nodes = [
      typeNode({ id: 'o1:type:a1', entity_id: 'a1', object_type_id: 'a1', label: '叶子一' }),
      typeNode({ id: 'o1:type:a2', entity_id: 'a2', object_type_id: 'a2', label: '叶子二' }),
      typeNode({ id: 'o1:type:a3', entity_id: 'a3', object_type_id: 'a3', label: '中间' }),
      typeNode({ id: 'o1:type:a4', entity_id: 'a4', object_type_id: 'a4', label: '枢纽' }),
    ]
    const edges: NetworkGraphEdge[] = [
      { id: 's1', kind: 'schema_relation', source: 'o1:type:a4', target: 'o1:type:a3', label: 'r' },
      { id: 's2', kind: 'schema_relation', source: 'o1:type:a3', target: 'o1:type:a1', label: 'r' },
      { id: 's3', kind: 'schema_relation', source: 'o1:type:a3', target: 'o1:type:a2', label: 'r' },
    ]
    const layout = clusterLayout(nodes, edges)
    expect(layout.positions.size).toBe(nodes.length)
    for (const node of nodes) expect(layout.positions.has(node.id)).toBe(true)
  })

  it('所属类型不在图里的实例也不能消失', () => {
    const orphan = makeNode({ id: 'o1:instance:orphan', entity_id: 'orphan', object_type_id: 'missing' })
    const { positions } = clusterLayout([orphan], [])
    expect(positions.has(orphan.id)).toBe(true)
  })

  it('空图返回宽度为 1 的外接框', () => {
    const layout = clusterLayout([], [])
    expect(layout.positions.size).toBe(0)
    expect(layout.bbox.width).toBe(1)
  })
})

describe('fitLayoutToViewport', () => {
  it('填满视图盒：中心即盒中心，节点都在留白内，结果确定', () => {
    const nodes = [typeNode({}), typeNode({ id: 'o2:type:b1', entity_id: 'b1', object_type_id: 'b1', ontology_id: 2, ontology_name: '本体二' })]
    const layout = clusterLayout(nodes, [])
    const width = 800
    const height = 600
    const fitted = fitLayoutToViewport(layout, width, height)
    const { top, right, bottom, left } = NETWORK_VIEW_INSETS
    expect(fitted.center).toEqual([left + (width - left - right) / 2, top + (height - top - bottom) / 2])
    for (const point of fitted.positions.values()) {
      expect(point.x).toBeGreaterThanOrEqual(left)
      expect(point.x).toBeLessThanOrEqual(width - right)
      expect(point.y).toBeGreaterThanOrEqual(top)
      expect(point.y).toBeLessThanOrEqual(height - bottom)
    }
    expect([...fitLayoutToViewport(layout, width, height).positions]).toEqual([...fitted.positions])
  })

  it('单行布局放到视图盒中线而不是贴上沿', () => {
    const nodes = ['a', 'b', 'c'].map((id) => typeNode({ id: `o1:type:${id}`, entity_id: id, object_type_id: id, label: id }))
    const width = 1200
    const height = 800
    const box = networkViewBox(width, height)
    const fitted = fitLayoutToViewport(clusterLayout(nodes, []), width, height)
    const points = [...fitted.positions.values()]
    for (const point of points) expect(Math.abs(point.y - (box.y + box.h / 2))).toBeLessThan(1e-6)
    const xs = points.map((point) => point.x).sort((a, b) => a - b)
    expect(xs[2]! - xs[0]!).toBeGreaterThan(box.w * 0.5)
  })

  it('视图盒扣掉留白后不为负', () => {
    const box = networkViewBox(20, 20)
    expect(box.w).toBeGreaterThan(0)
    expect(box.h).toBeGreaterThan(0)
  })
})

describe('relaxForClearance', () => {
  const bounds = { x: 28, y: 40, w: 924, h: 479 }

  function boxes(nodes: NetworkGraphNode[], positions: Map<string, { x: number; y: number }>) {
    return nodes.map((node) => {
      const point = positions.get(node.id)!
      const radius = nodeSize(node, 0, 0) / 2
      const label = labelBoxSize(node)
      const halfW = Math.max(radius * 2, label.width) / 2
      return {
        x1: point.x - halfW,
        x2: point.x + halfW,
        y1: point.y - radius,
        y2: point.y + radius + 4 + label.height,
      }
    })
  }

  function overlapping(nodes: NetworkGraphNode[], positions: Map<string, { x: number; y: number }>) {
    const list = boxes(nodes, positions)
    let count = 0
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!
        const b = list[j]!
        const ox = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)
        const oy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)
        if (ox > -8 && oy > -8) count += 1
      }
    }
    return count
  }

  const crowdedNodes = [
    typeNode({ id: 'o1:type:a1', entity_id: 'a1', object_type_id: 'a1', label: '客户' }),
    typeNode({ id: 'o1:type:a2', entity_id: 'a2', object_type_id: 'a2', label: '订单' }),
    makeNode({ id: 'o1:instance:i1', entity_id: 'i1', object_type_id: 'a1', label: '华东制造' }),
    makeNode({ id: 'o1:instance:i2', entity_id: 'i2', object_type_id: 'a1', label: '华南贸易' }),
  ]

  it('重叠输入消解后占位盒互不侵入', () => {
    const crowded = new Map(crowdedNodes.map((node) => [node.id, { x: 500, y: 300 }]))
    expect(overlapping(crowdedNodes, crowded)).toBeGreaterThan(0)
    const relaxed = relaxForClearance(crowded, crowdedNodes, [], { iterations: 120 })
    expect(overlapping(crowdedNodes, relaxed)).toBe(0)
  })

  it('节点锁在边界盒内', () => {
    const crowded = new Map(crowdedNodes.map((node) => [node.id, { x: bounds.x + 13, y: bounds.y + 13 }]))
    const relaxed = relaxForClearance(crowded, crowdedNodes, [], { bounds, iterations: 60 })
    for (const point of relaxed.values()) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.x)
      expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.w)
      expect(point.y).toBeGreaterThanOrEqual(bounds.y)
      expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.h)
    }
  })

  it('同一输入永远得到同一输出', () => {
    const crowded = new Map(crowdedNodes.map((node) => [node.id, { x: 480, y: 300 }]))
    expect([...relaxForClearance(crowded, crowdedNodes, [], { bounds, iterations: 60 })])
      .toEqual([...relaxForClearance(crowded, crowdedNodes, [], { bounds, iterations: 60 })])
  })

  it('不改变输入 Map，空图与缺元数据安全', () => {
    const crowded = new Map(crowdedNodes.map((node) => [node.id, { x: 480, y: 300 }]))
    relaxForClearance(crowded, crowdedNodes, [], { bounds })
    for (const point of crowded.values()) expect(point).toEqual({ x: 480, y: 300 })

    expect(relaxForClearance(new Map(), [], []).size).toBe(0)
    const single = relaxForClearance(new Map([['o1:instance:i1', { x: 500, y: 300 }]]), [crowdedNodes[2]!], [], { bounds })
    expect(single.get('o1:instance:i1')).toEqual({ x: 500, y: 300 })
  })

  it('节点很多时仍能消解（走网格粗筛分支）', () => {
    const many = Array.from({ length: 200 }, (_, index) =>
      makeNode({ id: `o1:instance:i${index}`, entity_id: `i${index}`, object_type_id: 'a1', label: `实例${index}` }))
    const crowded = new Map(many.map((node, index) => [node.id, { x: 200 + (index % 5) * 6, y: 200 + Math.floor(index / 5) * 4 }]))
    const relaxed = relaxForClearance(crowded, many, [], { bounds, iterations: 20 })
    expect(relaxed.size).toBe(many.length)
    expect(overlapping(many, relaxed)).toBeLessThan(overlapping(many, crowded))
  })
})

describe('declutterLabels（标签防重叠）', () => {
  const mk = (id: string, label: string, kind: NetworkGraphNode['kind'] = 'instance') =>
    makeNode({ id, entity_id: id, label, kind, object_type_id: kind === 'object_type' ? id : 't' })

  it('标签盒互不相交，也不压在别的节点圆上', () => {
    const nodes = [
      mk('t', '设备', 'object_type'),
      mk('a', '换模台车 01'),
      mk('b', '换模台车 02'),
      mk('c', '换模台车 03'),
    ]
    // 三个实例挤在类型下方同一行：标签必然互相重叠
    const positions = new Map([
      ['t', { x: 100, y: 100 }],
      ['a', { x: 60, y: 180 }],
      ['b', { x: 100, y: 180 }],
      ['c', { x: 140, y: 180 }],
    ])
    const visible = declutterLabels(nodes, [], positions)
    expect(visible.has('t')).toBe(true)
    expect(visible.size).toBeGreaterThan(1)
    expect(visible.size).toBeLessThan(nodes.length)

    const boxes = [...visible].map((id) => {
      const node = nodes.find((item) => item.id === id)!
      const point = positions.get(id)!
      const radius = nodeSize(node, 0, 0) / 2
      const size = labelBoxSize(node)
      return {
        x1: point.x - size.width / 2,
        x2: point.x + size.width / 2,
        y1: point.y + radius + (node.kind === 'object_type' ? 6 : 4),
        y2: point.y + radius + (node.kind === 'object_type' ? 6 : 4) + size.height,
      }
    })
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!
        const b = boxes[j]!
        const overlap = a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2
        expect(overlap).toBe(false)
      }
    }
  })

  it('类型标签优先占位，不会被环绕的实例挡掉', () => {
    const nodes = [
      mk('t', '设备', 'object_type'),
      ...Array.from({ length: 6 }, (_, index) => mk(`i${index}`, `实例 ${index}`)),
    ]
    const positions = new Map<string, { x: number; y: number }>([['t', { x: 200, y: 200 }]])
    nodes.slice(1).forEach((node, index) => {
      const angle = (index / 6) * Math.PI * 2
      positions.set(node.id, { x: 200 + Math.cos(angle) * 40, y: 200 + Math.sin(angle) * 40 })
    })
    const visible = declutterLabels(nodes, [], positions)
    expect(visible.has('t')).toBe(true)
  })

  it('相距很远的节点标签全部保留，结果确定', () => {
    const nodes = [mk('a', '甲'), mk('b', '乙'), mk('c', '丙')]
    const positions = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 400, y: 0 }],
      ['c', { x: 0, y: 400 }],
    ])
    const visible = declutterLabels(nodes, [], positions)
    expect(visible.size).toBe(3)
    expect([...declutterLabels(nodes, [], positions)].sort()).toEqual([...visible].sort())
  })

  it('没有坐标的节点不参与', () => {
    const nodes = [mk('a', '甲')]
    expect(declutterLabels(nodes, [], new Map()).size).toBe(0)
  })

  it('度数高的节点优先拿到标签', () => {
    const nodes = [mk('hub', '枢纽', 'object_type'), mk('leaf', '叶子')]
    const edges: NetworkGraphEdge[] = [
      { id: 'e1', kind: 'relation', source: 'hub', target: 'leaf', label: '关联' },
    ]
    const positions = new Map([
      ['hub', { x: 100, y: 100 }],
      ['leaf', { x: 100, y: 120 }],
    ])
    const visible = declutterLabels(nodes, edges, positions)
    expect(visible.has('hub')).toBe(true)
    expect(visible.has('leaf')).toBe(false)
  })
})

describe('mergeOverlay', () => {
  const base = { nodes: [makeNode({ id: 'o1:instance:i1', entity_id: 'i1' })], edges: [] as NetworkGraphEdge[] }

  it('覆盖同 id 节点、补本体归属、边去重', () => {
    const nodes = [
      makeNode({ id: 'o1:instance:i1', entity_id: 'i1', label: '新标签' }),
      makeNode({ id: 'o1:instance:i9', entity_id: 'i9', label: '窗口外', ontology_id: 0 }),
    ]
    const edges: NetworkGraphEdge[] = [{ id: 'o1:link:l9', kind: 'relation', source: 'o1:instance:i9', target: 'o1:instance:i1', label: '关联' }]
    const merged = mergeOverlay(base, nodes, edges, 1)
    expect(merged.nodes.find((node) => node.id === 'o1:instance:i1')!.label).toBe('新标签')
    expect(merged.nodes.find((node) => node.id === 'o1:instance:i9')!.ontology_id).toBe(1)
    expect(merged.edges).toHaveLength(1)
    expect(mergeOverlay(base, nodes, edges).edges).toHaveLength(1)
  })

  it('没有叠加数据时原样返回基础图（保留引用，避免无谓重算）', () => {
    const merged = mergeOverlay(base, [], [])
    expect(merged.nodes).toBe(base.nodes)
    expect(merged.edges).toBe(base.edges)
  })
})

describe('legendItems', () => {
  const sections: Pick<NetworkOntologySection, 'id' | 'name' | 'published'>[] = [
    { id: 1, name: '甲', published: true },
    { id: 2, name: '乙', published: true },
    { id: 3, name: '丙', published: false },
  ]

  it('每个本体一条，颜色同画布；没取到色的用兜底色；带发布状态', () => {
    const items = legendItems(sections, new Map([[1, '#111111'], [2, '#222222']]), '#999999')
    expect(items).toEqual([
      { id: 1, label: '甲', color: '#111111', published: true },
      { id: 2, label: '乙', color: '#222222', published: true },
      { id: 3, label: '丙', color: '#999999', published: false },
    ])
  })

  it('超出色板也逐个列出，不合并成「其他」', () => {
    const many = [...sections, { id: 4, name: '丁', published: true }]
    const items = legendItems(many, ontologyColorMap(many, PALETTE), '#999999')
    expect(items.map((item) => item.label)).toEqual(['甲', '乙', '丙', '丁'])
    expect(items[3]!.color).toBe(PALETTE[0])
  })
})
