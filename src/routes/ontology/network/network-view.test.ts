import { describe, expect, it } from 'vitest'
import type { NetworkGraphNode, NetworkImpactResult, NetworkOntologySection, NetworkPathResult } from '@/interfaces/ontology/model'
import { persistableStorage } from './split-storage'
import {
  buildHighlight,
  DEFAULT_SELECTED_MAX,
  defaultSelection,
  detailFields,
  groupImpacts,
  instanceOptions,
  isSelectable,
  orderSelection,
  parseProposedValue,
  pathLabels,
  stringifyValue,
} from './network-view'

function section(overrides: Partial<NetworkOntologySection>): NetworkOntologySection {
  return {
    id: 'o1', name: '本体一', domain: '制造', published: true, releaseId: 'rel-1', version: 'v3',
    typeCount: 2, linkTypeCount: 1, instanceCount: 3, ...overrides,
  }
}

function node(overrides: Partial<NetworkGraphNode>): NetworkGraphNode {
  return { id: 'o1:instance:i1', entityId: 'i1', kind: 'instance', label: '实例', ontologyId: 'o1', ontologyName: '设备运维', ...overrides }
}

describe('数据范围', () => {
  const overview = [
    section({ id: 'o1' }),
    section({ id: 'o2', published: false, releaseId: null, version: null }),
    section({ id: 'o3', name: '本体三' }),
  ]

  it('未发布的本体不可选', () => {
    expect(isSelectable(overview[0]!)).toBe(true)
    expect(isSelectable(overview[1]!)).toBe(false)
  })

  it('默认勾选只取已发布本体', () => {
    expect(defaultSelection(overview)).toEqual(['o1', 'o3'])
  })

  it('默认勾选数量有上限', () => {
    const many = Array.from({ length: DEFAULT_SELECTED_MAX + 4 }, (_, index) => section({ id: `o${index}` }))
    expect(defaultSelection(many)).toHaveLength(DEFAULT_SELECTED_MAX)
  })

  it('已选 id 按总览顺序排列，剔除不可选与已删除的本体', () => {
    expect(orderSelection(overview, ['o3', 'o2', 'o1', 'gone'])).toEqual(['o1', 'o3'])
  })
})

describe('instanceOptions', () => {
  const nodes = [
    node({ id: 'o1:instance:b', entityId: 'b', label: '2#泵', objectTypeLabel: '设备' }),
    node({ id: 'o1:instance:a', entityId: 'a', label: '1#泵', objectTypeLabel: '设备' }),
    node({ id: 'o2:instance:c', entityId: 'c', label: '批次 A', ontologyId: 'o2', ontologyName: '质量追溯' }),
    node({ id: 'o1:type:t', entityId: 't', kind: 'object_type', label: '设备' }),
  ]

  it('只取实例，按名称排序，描述里带本体与类型', () => {
    const options = instanceOptions(nodes)
    expect(options.map((option) => option.label)).toEqual(['1#泵', '2#泵', '批次 A'])
    expect(options[0]).toEqual({ label: '1#泵', value: 'o1:instance:a', description: '设备运维 · 设备', ontologyId: 'o1' })
  })

  it('可以按本体过滤（路径终点限定同本体）', () => {
    expect(instanceOptions(nodes, 'o2').map((option) => option.value)).toEqual(['o2:instance:c'])
  })

  it('空列表安全', () => {
    expect(instanceOptions([])).toEqual([])
  })
})

describe('buildHighlight', () => {
  const pathResult = {
    kind: 'path',
    sourceInstanceId: 'a',
    targetInstanceId: 'b',
    sourceLabel: 'A',
    targetLabel: 'B',
    direction: 'both',
    maxDepth: 5,
    paths: [
      { nodeIds: ['o1:instance:a', 'o1:instance:b'], edgeIds: ['o1:link:l1'], hops: 1 },
      { nodeIds: ['o1:instance:a', 'o1:instance:c', 'o1:instance:b'], edgeIds: ['o1:link:l2', 'o1:link:l3'], hops: 2 },
    ],
    nodes: [],
    edges: [],
    found: true,
    truncated: false,
  } satisfies NetworkPathResult

  const impactResult = {
    kind: 'impact',
    mode: 'reachability',
    change: { instanceId: 'a', instanceLabel: 'A', objectType: '设备', property: 'status', propertyLabel: '状态' },
    direction: 'both',
    maxDepth: 3,
    summary: { related: 2, direct: 1, indirect: 1 },
    impacts: [
      { instanceId: 'a', nodeId: 'o1:instance:a', label: 'A', objectType: '设备', depth: 0, classification: 'changed' as const, certainty: 'high' },
      { instanceId: 'b', nodeId: 'o1:instance:b', label: 'B', objectType: '设备', depth: 1, classification: 'direct' as const, certainty: 'high' },
      { instanceId: 'c', nodeId: 'o1:instance:c', label: 'C', objectType: '工单', depth: 2, classification: 'indirect' as const, certainty: 'medium' },
    ],
    nodes: [],
    edges: [{ id: 'o1:link:l1', kind: 'relation' as const, source: 'o1:instance:a', target: 'o1:instance:b', label: '关联' }],
    truncated: false,
    disclaimer: '仅供参考',
  } satisfies NetworkImpactResult

  it('浏览模式不给任何高亮', () => {
    expect(buildHighlight('browse', pathResult, 0, impactResult)).toEqual({})
  })

  it('路径模式只高亮选中的那条路径', () => {
    expect(buildHighlight('path', pathResult, 1, null)).toEqual({
      pathNodeIds: new Set(['o1:instance:a', 'o1:instance:c', 'o1:instance:b']),
      pathEdgeIds: new Set(['o1:link:l2', 'o1:link:l3']),
    })
  })

  it('路径索引越界时不高亮（结果刚被清空、索引还没重置）', () => {
    expect(buildHighlight('path', pathResult, 5, null)).toEqual({})
  })

  it('推演模式按分类分组高亮，结果边全部标为影响边', () => {
    const highlight = buildHighlight('impact', null, 0, impactResult)
    expect(highlight.changeNodeId).toBe('o1:instance:a')
    expect([...(highlight.directImpactIds ?? [])]).toEqual(['o1:instance:b'])
    expect([...(highlight.indirectImpactIds ?? [])]).toEqual(['o1:instance:c'])
    expect([...(highlight.impactEdgeIds ?? [])]).toEqual(['o1:link:l1'])
  })

  it('该模式没有结果时退回空高亮', () => {
    expect(buildHighlight('path', null, 0, impactResult)).toEqual({})
    expect(buildHighlight('impact', pathResult, 0, null)).toEqual({})
  })
})

describe('pathLabels', () => {
  const result = {
    paths: [{ nodeIds: ['o1:instance:a', 'o1:instance:missing'], edgeIds: [], hops: 1 }],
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
      { instanceId: 'c', nodeId: 'n3', label: '丙', objectType: '工单', depth: 3, classification: 'indirect', certainty: 'low' },
      { instanceId: 'a', nodeId: 'n1', label: '甲', objectType: '设备', depth: 0, classification: 'changed', certainty: 'high' },
      { instanceId: 'b', nodeId: 'n2', label: '乙', objectType: '设备', depth: 1, classification: 'direct', certainty: 'high' },
      { instanceId: 'd', nodeId: 'n4', label: '丁', objectType: '工单', depth: 2, classification: 'indirect', certainty: 'medium' },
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
  it('空值显示破折号，对象转 JSON，其余转字符串', () => {
    expect(stringifyValue(null)).toBe('—')
    expect(stringifyValue(undefined)).toBe('—')
    expect(stringifyValue('')).toBe('—')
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
      objectType: { properties: [{ name: 'code', displayName: '编号' }, { name: 'status' }] },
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
