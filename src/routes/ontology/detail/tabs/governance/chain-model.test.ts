import { describe, expect, it } from 'vitest'
import {
  buildGovernanceChain,
  collectChainNeighborhood,
  fitChainViewport,
  INSTANCE_HUB_ID,
  layoutChain,
  LINK_MAPPINGS_ID,
  type BuildChainInput,
} from './chain-model'

function input(overrides: Partial<BuildChainInput> = {}): BuildChainInput {
  return {
    pending: [{ id: 'log-1', actionId: 'act-stop', actionName: '停机检修', objectTypeId: 'ot-device', objectInstanceId: 'dev-1', triggerSource: 'sentinel:sen-vib' }],
    firings: [{ id: 'f1', sentinelId: 'sen-vib', sentinelName: '振动超限', status: 'pending', matchCount: 2, actionResults: [{ logId: 'log-1' }] }],
    sentinels: [
      { id: 'sen-vib', displayName: '振动超限', condition: 's.v > 6', actionIds: ['act-stop'], enabled: true, muted: false },
      { id: 'sen-stock', displayName: '库存低', condition: 'p.q < 5', actionIds: ['act-replenish'], enabled: true, muted: true },
    ],
    actions: [{ id: 'act-stop', displayName: '停机检修' }, { id: 'act-replenish', displayName: '备件补货' }],
    autonomy: [
      { actionId: 'act-stop', level: 'L1', autoRuns: { total: 0, failed: 0 } },
      { actionId: 'act-replenish', level: 'L2', autoRuns: { total: 12, failed: 1 } },
    ],
    mappings: [
      { id: 'map-device', entityClass: 'equipment', curatedDatasetId: 'ds-device', targetObjectTypeId: 'ot-device', fieldMapping: { a: 'a', b: 'b', __primary_key__: 'a' } },
      { id: 'map-part', entityClass: 'spare_part', curatedDatasetId: 'ds-missing', targetObjectTypeId: null },
    ],
    linkMappings: [{ id: 'lm-1', srcDatasetId: 'ds-device', tgtDatasetId: 'ds-team', edgeDatasetId: null }],
    datasets: [
      { id: 'ds-device', name: '设备台账', rowCount: 120, qualityScore: 96.4, producerPipelineId: 'pl-1', reviewStatus: 'approved' },
      { id: 'ds-team', name: '班组名册', rowCount: 8, reviewStatus: null },
    ],
    pipelines: [{ id: 'pl-1', name: '主数据整理', engine: 'n8n', status: 'published', last_run_status: 'failed', enabled: true }],
    instanceTotal: 763,
    targetLabel: () => '设备 · 冲压机 01',
    objectTypeName: (id) => ({ 'ot-device': '设备' })[id] ?? id,
    ...overrides,
  }
}

describe('buildGovernanceChain', () => {
  const chain = buildGovernanceChain(input())
  const node = (id: string) => chain.nodes.find((item) => item.id === id)
  const edge = (from: string, to: string) => chain.edges.find((item) => item.from === from && item.to === to)

  it('七列各自产出节点，计数与状态来自上游数据', () => {
    expect(node('pipe:pl-1')).toMatchObject({ column: 0, sub: 'n8n 编排', status: { tone: 'danger' } })
    expect(node('ds:ds-device')).toMatchObject({ column: 1, sub: '质量 96%', count: { value: 120 } })
    expect(node('map:map-device')).toMatchObject({ column: 2, title: '设备', sub: '设备台账', count: { value: 2, label: '字段' } })
    // 数据集不在资产湖列表里时退回数据集 ID，至少能看出血缘
    expect(node('map:map-part')).toMatchObject({ title: 'spare_part', sub: 'ds-missing' })
    expect(node(LINK_MAPPINGS_ID)).toMatchObject({ column: 2, count: { value: 1 } })
    expect(node(INSTANCE_HUB_ID)).toMatchObject({ column: 3, count: { value: 763 } })
    expect(node('inst:dev-1')).toMatchObject({ column: 3, title: '设备 · 冲压机 01', sub: '设备' })
    expect(node('sen:sen-vib')).toMatchObject({ column: 4, status: { text: '在线', tone: 'ok' }, count: { value: 2 } })
    expect(node('sen:sen-stock')).toMatchObject({ status: { text: '影子', tone: 'warn' }, count: { value: 0 } })
    expect(node('pend:log-1')).toMatchObject({ column: 5, refId: 'log-1', status: { tone: 'warn' } })
    expect(node('act:act-replenish')).toMatchObject({ column: 6, sub: 'L2 自动', count: { value: 12 } })
    expect(chain.columnCounts).toEqual([1, 2, 3, 763, 2, 1, 2])
  })

  it('连线：血缘、命中、审批到动作、无待审批时哨兵直连动作', () => {
    expect(edge('pipe:pl-1', 'ds:ds-device')?.kind).toBe('flow')
    expect(edge('ds:ds-device', 'map:map-device')).toBeDefined()
    expect(edge('ds:ds-missing', 'map:map-part')).toBeUndefined()
    expect(edge('ds:ds-team', LINK_MAPPINGS_ID)).toBeDefined()
    expect(edge('map:map-device', 'inst:dev-1')).toBeDefined()
    expect(edge('inst:dev-1', 'pend:log-1')?.kind).toBe('hit')
    expect(edge('sen:sen-vib', 'pend:log-1')?.kind).toBe('hit')
    expect(edge('pend:log-1', 'act:act-stop')?.kind).toBe('flow')
    expect(edge('sen:sen-vib', 'act:act-stop')).toBeUndefined()
    expect(edge('sen:sen-stock', 'act:act-replenish')?.kind).toBe('auto')
    expect(new Set(chain.edges.map((item) => item.id)).size).toBe(chain.edges.length)
  })

  it('每条待审批生成一条导读', () => {
    expect(chain.guides).toEqual([{
      id: 'guide:log-1',
      title: '设备 · 冲压机 01 · 停在审批',
      sub: '哨兵「振动超限」命中后等待人工裁决',
      nodeIds: ['inst:dev-1', 'sen:sen-vib', 'pend:log-1', 'act:act-stop'],
      pendingLogId: 'log-1',
    }])
  })

  it('上游缺失时对应列留空，实例总数未知不显示计数', () => {
    const empty = buildGovernanceChain(input({ datasets: [], pipelines: [], mappings: [], linkMappings: [], instanceTotal: null }))
    expect(empty.nodes.filter((item) => item.column <= 2)).toHaveLength(0)
    expect(empty.nodes.find((item) => item.id === INSTANCE_HUB_ID)?.count).toBeUndefined()
    // 目标类型找不到映射时，热点实例挂在枢纽下
    expect(empty.edges.some((item) => item.from === INSTANCE_HUB_ID && item.to === 'inst:dev-1')).toBe(true)
  })
})

describe('collectChainNeighborhood', () => {
  it('双向扩展，遇到枢纽停止', () => {
    const chain = buildGovernanceChain(input())
    const hub = new Set([INSTANCE_HUB_ID])
    const set = collectChainNeighborhood('pend:log-1', chain.edges, hub)
    expect(set.has('act:act-stop')).toBe(true)
    expect(set.has('pipe:pl-1')).toBe(true)
    expect(set.has(INSTANCE_HUB_ID)).toBe(true)
    // 不穿过枢纽扩散到别的哨兵
    expect(set.has('sen:sen-stock')).toBe(false)
  })
})

describe('layoutChain / fitChainViewport', () => {
  it('同列竖排，矮列相对最高列居中', () => {
    const layout = layoutChain([
      { id: 'a', column: 0, kind: 'pipeline', title: 'a' },
      { id: 'b', column: 1, kind: 'dataset', title: 'b' },
      { id: 'c', column: 1, kind: 'dataset', title: 'c' },
      { id: 'd', column: 1, kind: 'dataset', title: 'd' },
    ])
    const a = layout.positions.get('a')!
    const b = layout.positions.get('b')!
    const d = layout.positions.get('d')!
    expect(a.x).toBe(0)
    expect(b.x).toBeGreaterThan(a.x)
    expect(a.y).toBeCloseTo((b.y + d.y) / 2)
    expect(layout.headers).toHaveLength(7)
    expect(layout.bbox.height).toBeGreaterThan(d.y)
  })

  it('按宽度贴合、封顶 1×、不低于最小缩放，高度跟随内容', () => {
    const bbox = { width: 1000, height: 400 }
    expect(fitChainViewport(bbox, 2000)).toMatchObject({ zoom: 1, y: 16, height: 432 })
    const half = fitChainViewport(bbox, 532)
    expect(half.zoom).toBeCloseTo(0.5)
    expect(fitChainViewport(bbox, 300).zoom).toBe(0.45)
    expect(fitChainViewport(bbox, 300).x).toBe(16)
    expect(fitChainViewport(bbox, 0).zoom).toBe(1)
  })
})
