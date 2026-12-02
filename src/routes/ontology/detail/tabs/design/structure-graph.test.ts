import { describe, expect, it } from 'vitest'
import type {
  DynamicSentinel,
  LinkType,
  ObjectType,
  OntologyAction,
  OntologyFunction,
  OntologyProperty,
  Sentinel,
} from '@/interfaces/ontology/model'
import {
  NODE_SIZE,
  actionNodeId,
  buildSearchIndex,
  buildStructureGraph,
  decorateStructure,
  emptyHighlight,
  filterSearch,
  functionDependencyMeta,
  functionUsage,
  l2WritebackDivisor,
  mergeSentinels,
  nodeSelection,
  objectDisplayName,
  objectFunctions,
  objectSentinels,
  propertyNodeId,
  relationEdgeId,
  routeStructureEdges,
  selectionElementId,
  sentinelDependencyMeta,
  sentinelUsage,
  SEARCH_LIMIT,
  STRUCTURE_PANEL_RESERVED_WIDTH,
  computePanelYieldViewport,
  resyncSavedNodes,
  sameEdgeHandles,
  scaleAnchorsAboutCentroid,
  type StructureNode,
  type StructureSentinel,
} from './structure-graph'

const at = '2026-01-01T00:00:00.000Z'

function property(name: string, extra: Partial<OntologyProperty> = {}): OntologyProperty {
  return { id: `prop-${name}`, name, display_name: name.toUpperCase(), type: 'string', required: false, ...extra }
}

function objectType(id: string, properties: OntologyProperty[] = []): ObjectType {
  return {
    id,
    name: id,
    display_name: `${id} 名称`,
    primary_key: 'code',
    properties,
    created_at: at,
    updated_at: at,
  }
}

function link(id: string, source: string, target: string, extra: Partial<LinkType> = {}): LinkType {
  return {
    id,
    name: id,
    display_name: `${id} 关系`,
    source_object_type_id: source,
    target_object_type_id: target,
    cardinality: 'one-to-many',
    created_at: at,
    updated_at: at,
    ...extra,
  }
}

function action(id: string, objectTypeId: string, extra: Partial<OntologyAction> = {}): OntologyAction {
  return {
    id,
    name: id,
    display_name: `${id} 动作`,
    object_type_id: objectTypeId,
    parameters: [],
    rules: [],
    requires_approval: false,
    created_at: at,
    updated_at: at,
    ...extra,
  }
}

function fn(id: string, extra: Partial<OntologyFunction> = {}): OntologyFunction {
  return {
    id,
    name: id,
    display_name: `${id} 函数`,
    function_type: 'object',
    language: 'expression',
    parameters: [],
    return_type: 'number',
    body: '1 + 1',
    enabled: true,
    created_at: at,
    updated_at: at,
    ...extra,
  }
}

function sentinel(id: string, bindings: Sentinel['bindings'], extra: Partial<Sentinel> = {}): Sentinel {
  return {
    id,
    ontology_id: 1,
    name: id,
    display_name: `${id} 哨兵`,
    bindings,
    links: [],
    action_ids: [],
    on_change: true,
    on_schedule: false,
    scan_interval_seconds: 300,
    trigger_mode: 'on_enter',
    muted: false,
    enabled: true,
    status: 'online',
    origin: 'release_builtin',
    ...extra,
  }
}

const DEVICE = objectType('device', [property('code'), property('name'), property('health', { source: 'computed', function_id: 'fn-health' })])
const LINE = objectType('line', [property('code')])
const WORK_ORDER = objectType('work-order', [property('code')])

const LINKS = [link('lt-device-line', 'device', 'line'), link('lt-device-wo', 'device', 'work-order')]

function workspace(overrides: Record<string, unknown> = {}) {
  return {
    version: 'v3',
    versionId: 103,
    objectTypes: [DEVICE, LINE, WORK_ORDER],
    linkTypes: LINKS,
    actions: [action('act-stop', 'device', { requires_approval: true })],
    functions: [fn('fn-health', { target_object_type_id: 'device' })],
    sentinels: [],
    canvasLayout: {},
    ...overrides,
  }
}

describe('buildStructureGraph L1', () => {
  it('只出对象节点与关系边，关系边带标签', () => {
    const graph = buildStructureGraph(workspace(), 1)
    expect(graph.nodes).toHaveLength(3)
    expect(graph.nodes.every((node) => node.data?.kind === 'object')).toBe(true)
    expect(graph.edges.map((edge) => edge.id).sort()).toEqual(['link:lt-device-line', 'link:lt-device-wo'])
    expect(graph.edges[0].data?.label).toContain('关系')
  })

  it('对象节点副行是属性数与动作数，布局坐标互不重叠', () => {
    const graph = buildStructureGraph(workspace(), 1)
    const device = graph.nodes.find((node) => node.id === 'device')!
    expect(device.data?.technicalName).toBe('device')
    expect(device.data?.subtitle).toBe('3 个属性 · 1 个动作')
    expect(graph.nodes.find((node) => node.id === 'line')?.data?.subtitle).toBe('1 个属性 · 0 个动作')
    const boxes = graph.nodes.map((node) => ({ x: node.position.x, y: node.position.y }))
    expect(new Set(boxes.map((box) => `${box.x}:${box.y}`)).size).toBe(boxes.length)
  })

  it('已保存的 l1 坐标优先于生成布局', () => {
    const graph = buildStructureGraph(workspace({ canvasLayout: { 'l1:device': { x: 10, y: 20 } } }), 1)
    expect(graph.nodes.find((node) => node.id === 'device')?.position).toEqual({ x: 10, y: 20 })
  })

  it('坐标非有限值时回落到生成布局', () => {
    const graph = buildStructureGraph(workspace({ canvasLayout: { 'l1:device': { x: Number.NaN, y: 0 } } }), 1)
    const position = graph.nodes.find((node) => node.id === 'device')?.position
    expect(Number.isFinite(position?.x)).toBe(true)
    expect(position?.x).not.toBe(0)
  })

  it('自环与指向未知对象的关系不影响连通分量拆分', () => {
    const withLoop = workspace({ linkTypes: [...LINKS, link('lt-self', 'device', 'device'), link('lt-ghost', 'device', 'ghost')] })
    const graph = buildStructureGraph(withLoop, 1)
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(4)
  })
})

describe('buildStructureGraph L2', () => {
  it('展开属性与动作节点，各配一条虚线归属边', () => {
    const graph = buildStructureGraph(workspace(), 2)
    const properties = graph.nodes.filter((node) => node.data?.kind === 'property')
    const actions = graph.nodes.filter((node) => node.data?.kind === 'action')
    expect(properties).toHaveLength(5)
    expect(actions).toHaveLength(1)
    expect(graph.edges.filter((edge) => edge.data?.kind === 'property')).toHaveLength(5)
    expect(graph.edges.filter((edge) => edge.data?.kind === 'action')).toHaveLength(1)
  })

  it('子节点 ID 组合了对象 id 与属性 id', () => {
    const graph = buildStructureGraph(workspace(), 2)
    expect(graph.nodes.some((node) => node.id === propertyNodeId('device', DEVICE.properties[0]))).toBe(true)
    expect(graph.nodes.some((node) => node.id === actionNodeId('act-stop'))).toBe(true)
  })

  it('L2 展开以全部锚点的质心为中心等比放大', () => {
    const anchors = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 1000, y: 200 }],
    ])
    const scaled = scaleAnchorsAboutCentroid(anchors)
    expect(scaled.get('a')).toEqual({ x: -300, y: -60 })
    expect(scaled.get('b')).toEqual({ x: 1300, y: 260 })
  })

  it('锚点重合时按 scale 拉不开，交给碰撞消除', () => {
    const scaled = scaleAnchorsAboutCentroid(new Map([['a', { x: 10, y: 10 }], ['b', { x: 10, y: 10 }]]))
    expect(scaled.get('a')).toEqual({ x: 10, y: 10 })
  })

  it('L2 的对象坐标仍来自共享锚点，不是 l1 原样', () => {
    const layout = { 'l1:device': { x: 0, y: 0 }, 'l1:line': { x: 900, y: 0 }, 'l1:work-order': { x: 1800, y: 0 } }
    const one = buildStructureGraph(workspace({ canvasLayout: layout }), 1)
    const two = buildStructureGraph(workspace({ canvasLayout: layout }), 2)
    // 居中的 line 是质心本身，放大后不动；两端的对象各向外推
    expect(two.nodes.find((node) => node.id === 'line')!.position.x).toBeCloseTo(900, 0)
    expect(two.nodes.find((node) => node.id === 'device')!.position.x).toBeLessThan(one.nodes.find((node) => node.id === 'device')!.position.x)
    expect(two.nodes.find((node) => node.id === 'work-order')!.position.x).toBeGreaterThan(one.nodes.find((node) => node.id === 'work-order')!.position.x)
  })

  it('l2 属性坐标覆盖生效，对象坐标忽略 l2 键', () => {
    const graph = buildStructureGraph(workspace({
      canvasLayout: {
        'l2:device': { x: 999, y: 999 },
        [`l2:property:device:prop-name`]: { x: 5, y: 6 },
      },
    }), 2)
    const device = graph.nodes.find((node) => node.id === 'device')!
    expect(device.position).not.toEqual({ x: 999, y: 999 })
    expect(graph.nodes.find((node) => node.id === 'property:device:prop-name')?.position).toEqual({ x: 5, y: 6 })
  })

  it('ignoreSaved 时完全走生成布局', () => {
    const graph = buildStructureGraph(workspace({ canvasLayout: { 'l1:device': { x: 10, y: 20 } } }), 1, { ignoreSaved: true })
    expect(graph.nodes.find((node) => node.id === 'device')?.position).not.toEqual({ x: 10, y: 20 })
  })

  it('同一对象对的多条关系按 offset 错开，单条关系 offset 为 0', () => {
    const graph = buildStructureGraph(workspace({
      linkTypes: [link('lt-a', 'device', 'line'), link('lt-b', 'device', 'line')],
    }), 1)
    const offsets = graph.edges.map((edge) => edge.data?.offset).sort((left, right) => (left ?? 0) - (right ?? 0))
    expect(offsets).toEqual([-17, 17])
  })

  it('关系边的连接点按两端相对位置挑选', () => {
    const nodes: StructureNode[] = [
      { id: 'a', type: 'structure', position: { x: 0, y: 0 }, data: { kind: 'object', entityId: 'a', label: 'a', technicalName: 'a', subtitle: '' } },
      { id: 'b', type: 'structure', position: { x: 600, y: 0 }, data: { kind: 'object', entityId: 'b', label: 'b', technicalName: 'b', subtitle: '' } },
    ]
    const [edge] = routeStructureEdges([
      { id: 'e', source: 'a', target: 'b', type: 'structure', data: { kind: 'relation', offset: 0 } },
    ], nodes)
    expect(edge.sourceHandle).toBe('source-right')
    expect(edge.targetHandle).toBe('target-left')
  })

  it('节点尺寸常量与渲染卡片一致', () => {
    expect(NODE_SIZE.object).toEqual({ width: 224, height: 80 })
    expect(NODE_SIZE.property.width).toBe(188)
    expect(NODE_SIZE.action.width).toBe(196)
  })
})

describe('l2WritebackDivisor', () => {
  it('对象越多，位移折回的除数越接近放大倍数', () => {
    expect(l2WritebackDivisor(1)).toBeCloseTo(1)
    expect(l2WritebackDivisor(2)).toBeCloseTo(1.3)
    expect(l2WritebackDivisor(1000)).toBeCloseTo(1.6, 2)
  })

  it('对象数为 0 时按 1 处理，不产生除零', () => {
    expect(Number.isFinite(l2WritebackDivisor(0))).toBe(true)
  })
})

describe('functionUsage', () => {
  it('命中目标对象、派生属性与动作', () => {
    const data = workspace({
      actions: [action('act-check', 'device', { validation_function_id: 'fn-health' })],
    })
    const usage = functionUsage(data, 'fn-health')
    expect(usage.nodes.has('device')).toBe(true)
    expect(usage.nodes.has('property:device:prop-health')).toBe(true)
    expect(usage.nodes.has('action:act-check')).toBe(true)
    expect(usage.contextNodes.has('device')).toBe(true)
    expect(usage.edges.has('owns:property:device:prop-health')).toBe(true)
    expect(usage.summary).toContain('1 个对象')
  })

  it('规则里引用函数 id 也算使用', () => {
    const data = workspace({
      actions: [action('act-x', 'line', {
        rules: [{
          id: 'rule-1',
          type: 'function',
          name: '调用',
          enabled: true,
          order: 1,
          config: { type: 'function', function_id: 'fn-health', parameter_mappings: [] },
        }],
      })],
    })
    expect(functionUsage(data, 'fn-health').nodes.has('action:act-x')).toBe(true)
  })

  it('函数不存在时返回空高亮', () => {
    const usage = functionUsage(workspace(), 'missing')
    expect(usage.nodes.size).toBe(0)
    expect(usage.summary).toBe('')
  })
})

describe('sentinelUsage', () => {
  const CONDITION_SENTINEL = sentinel('sen-1', [
    { alias: 'd', object_type_id: 'device' },
    { alias: 'l', object_type_id: 'line' },
  ], {
    links: [{ from: 'd', link_type_id: 'lt-device-line', to: 'l' }],
    primary_alias: 'd',
    condition: 'd.code > 10 && d.health < 60',
    condition_rows: [{ left_alias: 'd', left_prop: 'code', op: '>', right_kind: 'value', right_value: 10 }],
    action_ids: ['act-stop'],
    action_parameters: { 'act-stop': { reason: '{{d.name}}' } },
  })

  it('绑定对象、连接关系、条件属性与动作都进高亮', () => {
    const usage = sentinelUsage(workspace({ sentinels: [CONDITION_SENTINEL] }), 'sen-1')
    expect(usage.nodes.has('device')).toBe(true)
    expect(usage.nodes.has('line')).toBe(true)
    expect(usage.primaryNodes.has('device')).toBe(true)
    expect(usage.primaryNodes.has('line')).toBe(false)
    expect(usage.edges.has('link:lt-device-line')).toBe(true)
    expect(usage.nodes.has('property:device:prop-code')).toBe(true)
    expect(usage.nodes.has('property:device:prop-health')).toBe(true)
    expect(usage.nodes.has('action:act-stop')).toBe(true)
    expect(usage.summary).toContain('2 个对象')
  })

  it('条件行里的属性也算条件属性', () => {
    const onlyRow = sentinel('sen-2', [{ alias: 'd', object_type_id: 'device' }], {
      condition_rows: [{ left_alias: 'd', left_prop: 'name', op: 'contains', right_kind: 'value', right_value: '泵' }],
    })
    expect(sentinelUsage(workspace({ sentinels: [onlyRow] }), 'sen-2').nodes.has('property:device:prop-name')).toBe(true)
  })

  it('未知哨兵返回空高亮', () => {
    expect(sentinelUsage(workspace(), 'nope').nodes.size).toBe(0)
  })
})

describe('decorateStructure', () => {
  const edgeList = [
    { id: 'link:a', source: 'device', target: 'line' },
    { id: 'link:b', source: 'line', target: 'work-order' },
  ]

  it('无高亮时不压暗任何元素', () => {
    const decor = decorateStructure(null, null, edgeList)
    expect(decor.active).toBe(false)
    expect(decor.nodes.size).toBe(0)
  })

  it('依赖高亮里未命中节点被压暗（由 active 标记）', () => {
    const dependency = emptyHighlight()
    dependency.nodes.add('device')
    dependency.contextNodes.add('line')
    const decor = decorateStructure(dependency, null, edgeList)
    expect(decor.active).toBe(true)
    expect(decor.nodes.get('device')).toBe('dependency')
    expect(decor.nodes.get('line')).toBe('context')
    expect(decor.nodes.has('work-order')).toBe(false)
  })

  it('搜索对象时相连关系不被压暗', () => {
    const decor = decorateStructure(null, { type: 'node', id: 'device', context: [] }, edgeList)
    expect(decor.nodes.get('device')).toBe('search')
    expect(decor.keepEdges.has('link:a')).toBe(true)
    expect(decor.keepEdges.has('link:b')).toBe(false)
  })

  it('搜索边时只强调该边', () => {
    const decor = decorateStructure(null, { type: 'edge', id: 'link:b', context: ['line', 'work-order'] }, edgeList)
    expect(decor.edges.get('link:b')).toBe('search')
    expect(decor.nodes.get('line')).toBe('context')
  })
})

describe('mergeSentinels', () => {
  it('发布哨兵在前，动态哨兵在后，同 id 以发布为准', () => {
    const release = [sentinel('sen-a', []), sentinel('sen-b', [])]
    const dynamic = [{ ...sentinel('sen-b', []), origin: 'assistant_dynamic' as const, bound_release_id: 103, definition_revision: 1, trial_current: true, can_enable: true } as DynamicSentinel, {
      ...sentinel('sen-c', []), origin: 'assistant_dynamic' as const, bound_release_id: 103, definition_revision: 1, trial_current: true, can_enable: true,
    } as DynamicSentinel]
    const merged = mergeSentinels(release, dynamic)
    expect(merged.map((item) => item.id)).toEqual(['sen-a', 'sen-b', 'sen-c'])
    expect(merged[0].origin).toBe('release_builtin')
    expect(merged[2].origin).toBe('assistant_dynamic')
  })
})

describe('搜索索引', () => {
  it('L1 只索引对象与关系', () => {
    const index = buildSearchIndex(workspace(), 1)
    expect(index.some((item) => item.kind === 'property')).toBe(false)
    expect(index.filter((item) => item.kind === 'relation')).toHaveLength(2)
  })

  it('L2 追加属性与动作，关系候选带两端对象', () => {
    const index = buildSearchIndex(workspace(), 2)
    expect(index.some((item) => item.kind === 'property')).toBe(true)
    expect(index.some((item) => item.kind === 'action')).toBe(true)
    expect(index.find((item) => item.kind === 'relation')?.context).toBe('device 名称 → line 名称')
  })

  it('空查询返回空列表', () => {
    expect(filterSearch(buildSearchIndex(workspace(), 2), '   ')).toEqual([])
  })

  it('匹配显示名、技术名与上下文，最多 8 条', () => {
    const many = Array.from({ length: 12 }, (_, index) => objectType(`obj-${index}`))
    const index = buildSearchIndex(workspace({ objectTypes: many }), 1)
    expect(filterSearch(index, 'obj-')).toHaveLength(SEARCH_LIMIT)
    expect(filterSearch(index, '名称')).toHaveLength(SEARCH_LIMIT)
    expect(filterSearch(buildSearchIndex(workspace(), 1), 'DEVICE 名称')[0].id).toBe('device')
  })
})

describe('对象依赖', () => {
  it('objectFunctions 覆盖派生、校验与目标动作', () => {
    const data = workspace({ actions: [action('act-check', 'device', { validation_function_id: 'fn-check' })], functions: [fn('fn-health', { target_object_type_id: 'device' }), fn('fn-check')] })
    expect(objectFunctions(data, 'device').map((item) => item.id).sort()).toEqual(['fn-check', 'fn-health'])
  })

  it('objectSentinels 只取绑定该对象的哨兵', () => {
    const data = workspace({
      sentinels: [
        sentinel('sen-a', [{ alias: 'd', object_type_id: 'device' }]),
        sentinel('sen-b', [{ alias: 'l', object_type_id: 'line' }]),
      ] as StructureSentinel[],
    })
    expect(objectSentinels(data, 'device').map((item) => item.id)).toEqual(['sen-a'])
  })
})

describe('选择映射', () => {
  it('节点数据转详情选择，属性保留父对象', () => {
    expect(nodeSelection({ kind: 'object', entityId: 'device' })).toEqual({ kind: 'object', id: 'device' })
    expect(nodeSelection({ kind: 'property', entityId: 'prop-name', parentObjectId: 'device' }))
      .toEqual({ kind: 'property', id: 'prop-name', parentObjectId: 'device' })
  })

  it('关系选择对应边 id，属性选择对应节点 id', () => {
    expect(selectionElementId({ kind: 'relation', id: 'lt-device-line' })).toEqual({ nodeId: null, edgeId: relationEdgeId('lt-device-line') })
    expect(selectionElementId({ kind: 'property', id: 'prop-name', parentObjectId: 'device' })).toEqual({ nodeId: 'property:device:prop-name', edgeId: null })
    expect(selectionElementId({ kind: 'action', id: 'act-stop' })).toEqual({ nodeId: 'action:act-stop', edgeId: null })
    expect(selectionElementId(null)).toEqual({ nodeId: null, edgeId: null })
  })

  it('objectDisplayName 缺省回落到技术名或 id', () => {
    expect(objectDisplayName(workspace(), 'device')).toBe('device 名称')
    expect(objectDisplayName(workspace(), 'ghost')).toBe('ghost')
  })
})

describe('保存后吸附', () => {
  it('只把本批键对应的节点吸到重建位置，其余保持屏幕位置', () => {
    const current = buildStructureGraph(workspace(), 2).nodes.map((node) => ({ ...node, position: { x: 1, y: 1 } }))
    const built = buildStructureGraph(workspace(), 2).nodes
    const childId = propertyNodeId('device', DEVICE.properties[0])
    const next = resyncSavedNodes(current, built, ['l1:device', `l2:${childId}`])
    const byId = new Map(next.map((node) => [node.id, node.position]))
    const builtById = new Map(built.map((node) => [node.id, node.position]))
    expect(byId.get('device')).toEqual(builtById.get('device'))
    expect(byId.get(childId)).toEqual(builtById.get(childId))
    expect(byId.get('line')).toEqual({ x: 1, y: 1 })
  })

  it('重建结果里没有的节点保持原样', () => {
    const current = buildStructureGraph(workspace(), 1).nodes
    expect(resyncSavedNodes(current, [], ['l1:device'])).toEqual(current)
  })
})

describe('sameEdgeHandles', () => {
  it('连接点全部一致才算相同', () => {
    const { nodes, edges } = buildStructureGraph(workspace(), 1)
    expect(sameEdgeHandles(edges, routeStructureEdges(edges, nodes))).toBe(true)
    const moved = nodes.map((node) => (node.id === 'line' ? { ...node, position: { x: -5000, y: node.position.y } } : node))
    const routed = routeStructureEdges(edges, moved)
    expect(sameEdgeHandles(edges, routed)).toBe(false)
    expect(sameEdgeHandles(edges, edges.slice(1))).toBe(false)
  })
})

describe('computePanelYieldViewport', () => {
  const base = { canvasWidth: 1200, canvasHeight: 800, viewX: 0, zoom: 1 }

  it('没被面板挡住时不平移', () => {
    expect(computePanelYieldViewport({ ...base, boxes: [{ x: 100, y: 100, width: 200, height: 80 }] })).toBeNull()
  })

  it('被挡住时保持缩放，把元素中心移到面板左侧可视区中心', () => {
    const result = computePanelYieldViewport({ ...base, zoom: 0.5, boxes: [{ x: 2000, y: 400, width: 200, height: 80 }] })
    const panelLeft = 1200 - STRUCTURE_PANEL_RESERVED_WIDTH
    expect(result).toEqual({ x: panelLeft / 2 - 2100 * 0.5, y: 400 - 440 * 0.5, zoom: 0.5 })
  })

  it('多个元素取中心包围盒的中点', () => {
    const result = computePanelYieldViewport({
      ...base,
      boxes: [{ x: 0, y: 0, width: 100, height: 100 }, { x: 1100, y: 200, width: 100, height: 100 }],
    })
    expect(result).toEqual({ x: (1200 - STRUCTURE_PANEL_RESERVED_WIDTH) / 2 - 600, y: 400 - 150, zoom: 1 })
  })

  it('窄画布最多预留一半宽度；尺寸或缩放无效时不处理', () => {
    const narrow = computePanelYieldViewport({ canvasWidth: 500, canvasHeight: 400, viewX: 0, zoom: 1, boxes: [{ x: 300, y: 0, width: 100, height: 100 }] })
    expect(narrow?.x).toBe(125 - 350)
    expect(computePanelYieldViewport({ ...base, canvasWidth: 0, boxes: [{ x: 2000, y: 0, width: 1, height: 1 }] })).toBeNull()
    expect(computePanelYieldViewport({ ...base, zoom: 0, boxes: [{ x: 2000, y: 0, width: 1, height: 1 }] })).toBeNull()
    expect(computePanelYieldViewport({ ...base, boxes: [] })).toBeNull()
  })
})

describe('选择器元信息', () => {
  it('函数：布尔表达式是校验，其余是派生；停用或空体标未启用', () => {
    expect(functionDependencyMeta(fn('a', { return_type: 'boolean' }))).toBe('校验表达式')
    expect(functionDependencyMeta(fn('b'))).toBe('派生表达式')
    expect(functionDependencyMeta(fn('c', { enabled: false }))).toBe('派生表达式 · 未启用')
    expect(functionDependencyMeta(fn('d', { body: '  ' }))).toBe('派生表达式 · 未启用')
  })

  it('哨兵：内置启用不报状态，动态哨兵先看兼容与试跑；触发方式定时优先', () => {
    const builtin = mergeSentinels([sentinel('s1', [])], [])[0]
    expect(sentinelDependencyMeta(builtin)).toBe('变更触发')
    expect(sentinelDependencyMeta({ ...builtin, enabled: false, on_change: false })).toBe('已停用 · 规则触发')
    expect(sentinelDependencyMeta({ ...builtin, origin: 'assistant_dynamic', on_schedule: true })).toBe('已启用 · 定时扫描')
    expect(sentinelDependencyMeta({ ...builtin, origin: 'assistant_dynamic', trial_current: false })).toBe('待试跑 · 变更触发')
  })
})
