import { describe, expect, it } from 'vitest'
import type { NetworkGraphNode, NetworkImpactResult, NetworkOntologySection, NetworkPathResult } from '@/interfaces/ontology/model'
import { persistableStorage } from './split-storage'
import {
  buildHighlight,
  DEFAULT_SELECTED_MAX,
  DIRECTION_OPTIONS,
  IMPACT_DEPTH_OPTIONS,
  defaultSelection,
  detailFields,
  groupImpacts,
  impactTargetText,
  instanceOptions,
  isSelectable,
  orderSelection,
  parseProposedValue,
  pathLabels,
  stringifyValue,
} from './network-view'

function section(overrides: Partial<NetworkOntologySection>): NetworkOntologySection {
  return {
    id: 1, name: '本体一', domain: '制造', published: true, release_id: 101, version: 'v3',
    type_count: 2, link_type_count: 1, instance_count: 3, ...overrides,
  }
}

function node(overrides: Partial<NetworkGraphNode>): NetworkGraphNode {
  return { id: 'o1:instance:i1', entity_id: 'i1', kind: 'instance', label: '实例', ontology_id: 1, ontology_name: '设备运维', ...overrides }
}

describe('数据范围', () => {
  const overview = [
    section({ id: 1 }),
    section({ id: 2, published: false, release_id: null, version: null }),
    section({ id: 3, name: '本体三' }),
  ]

  it('未发布的本体不可选', () => {
    expect(isSelectable(overview[0]!)).toBe(true)
    expect(isSelectable(overview[1]!)).toBe(false)
  })

  it('默认勾选只取已发布本体', () => {
    expect(defaultSelection(overview)).toEqual([1, 3])
  })

  it('默认勾选数量有上限', () => {
    const many = Array.from({ length: DEFAULT_SELECTED_MAX + 4 }, (_, index) => section({ id: index + 10 }))
    expect(defaultSelection(many)).toHaveLength(DEFAULT_SELECTED_MAX)
  })

  it('已选 id 按总览顺序排列，剔除不可选与已删除的本体', () => {
    expect(orderSelection(overview, [3, 2, 1, 999])).toEqual([1, 3])
  })
})

describe('instanceOptions', () => {
  const nodes = [
    node({ id: 'o1:instance:b', entity_id: 'b', label: '2#泵', object_type_label: '设备' }),
    node({ id: 'o1:instance:a', entity_id: 'a', label: '1#泵', object_type_label: '设备' }),
    node({ id: 'o2:instance:c', entity_id: 'c', label: '批次 A', ontology_id: 2, ontology_name: '质量追溯' }),
    node({ id: 'o1:type:t', entity_id: 't', kind: 'object_type', label: '设备' }),
  ]

  it('只取实例，按实例名称排序，选项写「[本体] 类型 · 名称」（同参考）', () => {
    const options = instanceOptions(nodes)
    expect(options.map((option) => option.value)).toEqual(['o1:instance:a', 'o1:instance:b', 'o2:instance:c'])
    expect(options[0]).toEqual({ label: '[设备运维] 设备 · 1#泵', value: 'o1:instance:a', ontologyId: 1 })
    expect(options[2]!.label).toBe('[质量追溯] 批次 A')
  })

  it('可以按本体过滤（路径终点限定同本体）', () => {
    expect(instanceOptions(nodes, 2).map((option) => option.value)).toEqual(['o2:instance:c'])
  })

  it('空列表安全', () => {
    expect(instanceOptions([])).toEqual([])
  })
})

describe('buildHighlight', () => {
  const pathResult = {
    kind: 'path',
    source_instance_id: 'a',
    target_instance_id: 'b',
    source_label: 'A',
    target_label: 'B',
    direction: 'both',
    max_depth: 5,
    paths: [
      { node_ids: ['o1:instance:a', 'o1:instance:b'], edge_ids: ['o1:link:l1'], hops: 1 },
      { node_ids: ['o1:instance:a', 'o1:instance:c', 'o1:instance:b'], edge_ids: ['o1:link:l2', 'o1:link:l3'], hops: 2 },
    ],
    nodes: [],
    edges: [],
    found: true,
    truncated: false,
  } satisfies NetworkPathResult

  const impactResult = {
    kind: 'impact',
    mode: 'reachability',
    change: { instance_id: 'a', instance_label: 'A', object_type: '设备', property: 'status', property_label: '状态' },
    direction: 'both',
    max_depth: 3,
    summary: { related: 2, direct: 1, indirect: 1 },
    impacts: [
      { instance_id: 'a', node_id: 'o1:instance:a', label: 'A', object_type: '设备', depth: 0, classification: 'changed' as const, certainty: 'high' },
      { instance_id: 'b', node_id: 'o1:instance:b', label: 'B', object_type: '设备', depth: 1, classification: 'direct' as const, certainty: 'high' },
      { instance_id: 'c', node_id: 'o1:instance:c', label: 'C', object_type: '工单', depth: 2, classification: 'indirect' as const, certainty: 'medium' },
    ],
    nodes: [],
    edges: [{ id: 'o1:link:l1', kind: 'relation' as const, source: 'o1:instance:a', target: 'o1:instance:b', label: '关联' }],
    truncated: false,
    disclaimer: '仅供参考',
  } satisfies NetworkImpactResult

  it('没有结果时不高亮', () => {
    expect(buildHighlight(null, 0, null)).toEqual({})
  })

  it('路径结果只高亮选中的那条路径', () => {
    expect(buildHighlight(pathResult, 1, null)).toEqual({
      pathNodeIds: new Set(['o1:instance:a', 'o1:instance:c', 'o1:instance:b']),
      pathEdgeIds: new Set(['o1:link:l2', 'o1:link:l3']),
    })
  })

  it('路径索引越界时不高亮（结果刚被清空、索引还没重置）', () => {
    expect(buildHighlight(pathResult, 5, null)).toEqual({})
  })

  it('推演结果按分类分组高亮', () => {
    const highlight = buildHighlight(null, 0, impactResult)
    expect(highlight.changeNodeId).toBe('o1:instance:a')
    expect([...(highlight.directImpactIds ?? [])]).toEqual(['o1:instance:b'])
    expect([...(highlight.indirectImpactIds ?? [])]).toEqual(['o1:instance:c'])
  })
})

describe('impactTargetText', () => {
  it('「[本体] 类型 · 名称」，缺类型或本体时省掉对应部分', () => {
    expect(impactTargetText(node({ label: '1#泵', object_type_label: '设备' }))).toBe('[设备运维] 设备 · 1#泵')
    expect(impactTargetText(node({ label: '1#泵', ontology_name: '' }))).toBe('1#泵')
  })
})

describe('pathLabels', () => {
  const result = {
    paths: [{ node_ids: ['o1:instance:a', 'o1:instance:missing'], edge_ids: [], hops: 1 }],
    nodes: [node({ id: 'o1:instance:a', label: '1#泵' })],
  } as unknown as NetworkPathResult

  it('按路径顺序给出名称，查不到的退回节点 id', () => {
    expect(pathLabels(result, 0)).toEqual(['1#泵', 'o1:instance:missing'])
    expect(pathLabels(result, 3)).toEqual([])
  })
})

describe('groupImpacts', () => {
  const impactResult = {
    impacts: [
      { instance_id: 'c', node_id: 'n3', label: '丙', object_type: '工单', depth: 3, classification: 'indirect', certainty: 'low' },
      { instance_id: 'a', node_id: 'n1', label: '甲', object_type: '设备', depth: 0, classification: 'changed', certainty: 'high' },
      { instance_id: 'b', node_id: 'n2', label: '乙', object_type: '设备', depth: 1, classification: 'direct', certainty: 'high' },
      { instance_id: 'd', node_id: 'n4', label: '丁', object_type: '工单', depth: 2, classification: 'indirect', certainty: 'medium' },
    ],
  } as unknown as NetworkImpactResult

  it('按变更 / 直接 / 间接分组，组内按跳数排序', () => {
    const groups = groupImpacts(impactResult)
    expect(groups.map((group) => group.key)).toEqual(['changed', 'direct', 'indirect'])
    expect(groups[2]!.items.map((item) => item.label)).toEqual(['丁', '丙'])
  })

  it('空组不返回', () => {
    const onlyChanged = { impacts: [impactResult.impacts[1]!] } as NetworkImpactResult
    expect(groupImpacts(onlyChanged).map((group) => group.key)).toEqual(['changed'])
  })
})

describe('stringifyValue', () => {
  it('null / undefined 显示「空值」（同参考），对象转 JSON，其余转字符串', () => {
    expect(stringifyValue(null)).toBe('空值')
    expect(stringifyValue(undefined)).toBe('空值')
    expect(stringifyValue('')).toBe('')
    expect(stringifyValue({ a: 1 })).toBe('{"a":1}')
    expect(stringifyValue(0)).toBe('0')
    expect(stringifyValue(false)).toBe('false')
  })
})

describe('parseProposedValue', () => {
  it('按属性类型解析数字与布尔', () => {
    expect(parseProposedValue(' 42 ', 'number')).toBe(42)
    expect(parseProposedValue('4.5', 'number')).toBe(4.5)
    expect(parseProposedValue('true', 'boolean')).toBe(true)
    expect(parseProposedValue('否', 'boolean')).toBe(false)
  })

  it('解析不了的数字原样提交，便于后端报错', () => {
    expect(parseProposedValue('六点八', 'number')).toBe('六点八')
  })

  it('null 关键字转空值，其余按字符串', () => {
    expect(parseProposedValue('null', 'string')).toBeNull()
    expect(parseProposedValue(' 运行 ', 'string')).toBe('运行')
  })
})

describe('detailFields', () => {
  it('先属性后派生值，名称用对象类型里的显示名', () => {
    const fields = detailFields({
      object_type: { properties: [{ name: 'code', display_name: '编号' }, { name: 'status' }] },
      properties: { code: 'E-01', status: '运行' },
      computed: { uptime: 12 },
    })
    expect(fields).toEqual([
      { name: 'code', label: '编号', value: 'E-01' },
      { name: 'status', label: 'status', value: '运行' },
      { name: 'uptime', label: 'uptime', value: '12' },
    ])
  })
})

describe('分析选项', () => {
  it('方向三选一，文案同参考', () => {
    expect(DIRECTION_OPTIONS).toEqual([
      { label: '双向关系', value: 'both' },
      { label: '仅正向', value: 'outgoing' },
      { label: '仅反向', value: 'incoming' },
    ])
  })

  it('传播深度 1–4 跳', () => {
    expect(IMPACT_DEPTH_OPTIONS.map((item) => item.value)).toEqual([1, 2, 3, 4])
    expect(IMPACT_DEPTH_OPTIONS[0]!.label).toBe('1 跳')
  })
})

describe('persistableStorage', () => {
  it(' localStorage 抛错时读写都不崩', () => {
    const storage = persistableStorage()
    storage.setItem('k', 'v')
    expect(storage.getItem('k')).toBe('v')

    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('SecurityError') },
    })
    try {
      expect(storage.getItem('k')).toBeNull()
      expect(() => storage.setItem('k', 'v')).not.toThrow()
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original)
    }
  })
})
