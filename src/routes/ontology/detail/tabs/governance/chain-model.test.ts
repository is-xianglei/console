import { describe, expect, it } from 'vitest'
import {
  buildGovernanceChain,
  collectChainNeighborhood,
  fitChainViewport,
  INSTANCE_HUB_ID,
  layoutChain,
  type BuildChainInput,
} from './chain-model'

function input(overrides: Partial<BuildChainInput> = {}): BuildChainInput {
  return {
    pending: [{ id: 101, action_id: 'act-stop', action_name: '停机检修', object_type_id: 'ot-device', object_instance_id: 'dev-1', trigger_source: 'sentinel:sen-vib' }],
    firings: [{ id: 201, sentinel_id: 'sen-vib', sentinel_name: '振动超限', status: 'pending', match_count: 2, action_results: [{ log_id: 101 }] }],
    sentinels: [
      { id: 'sen-vib', display_name: '振动超限', condition: 's.v > 6', action_ids: ['act-stop'], enabled: true, muted: false },
      { id: 'sen-stock', display_name: '库存低', condition: 'p.q < 5', action_ids: ['act-replenish'], enabled: true, muted: true },
    ],
    actions: [{ id: 'act-stop', display_name: '停机检修' }, { id: 'act-replenish', display_name: '备件补货' }],
    autonomy: [
      { action_id: 'act-stop', level: 'L1', auto_runs: { total: 0, failed: 0 } },
      { action_id: 'act-replenish', level: 'L2', auto_runs: { total: 12, failed: 1 } },
    ],
    mappings: [
      { id: 'map-device', entity_class: 'equipment', curated_dataset_id: 1, target_object_type_id: 'ot-device', field_mapping: { a: 'a', b: 'b', __primary_key__: 'a' } },
      { id: 'map-part', entity_class: 'spare_part', curated_dataset_id: 99, target_object_type_id: null },
      { id: 'map-roster', entity_class: '', curated_dataset_id: 2, target_object_type_id: 'ot-team' },
    ],
    linkMappings: [{ id: 'lm-1', relation_type: 'belongs_to', src_dataset_id: 1, tgt_dataset_id: 2, edge_dataset_id: null }],
    datasets: [
      { id: 1, name: '设备台账', rowCount: 120, qualityScore: 96.4, producerPipelineId: 7, reviewStatus: 'approved' },
      { id: 2, name: '班组名册', rowCount: 8, reviewStatus: null },
    ],
    pipelines: [{ id: 7, name: '主数据整理', engine: 'n8n', status: 'published', last_run_status: 'failed', enabled: true }],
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

  it('七列各自产出节点，副标题与文字徽标来自上游数据', () => {
    expect(node('pipe:7')).toMatchObject({ column: 0, sub: 'n8n 编排 · 已发布', badge: { text: '运行失败', tone: 'danger' } })
    expect(node('ds:1')).toMatchObject({ column: 1, sub: '120 行 · 质量 96%' })
    // 字段映射：标题是实体类名，副标题是绑定的对象实体
    expect(node('map:map-device')).toMatchObject({ column: 2, title: 'equipment', sub: '→ 设备', count: { value: 2, label: '字段' } })
    expect(node('map:map-part')).toMatchObject({ title: 'spare_part', sub: '未绑定对象实体' })
    // 没有实体类名时用数据集名
    expect(node('map:map-roster')).toMatchObject({ title: '班组名册', sub: '→ ot-team' })
    // 关系映射每条一个节点，标题是关系类型
    expect(node('map:lm-1')).toMatchObject({ column: 2, title: 'belongs_to', sub: '关系映射' })
    expect(node(INSTANCE_HUB_ID)).toMatchObject({ column: 3, sub: '共 763 个' })
    expect(node('inst:dev-1')).toMatchObject({ column: 3, title: '设备 · 冲压机 01', sub: '待审批目标', badge: { text: '命中', tone: 'danger' } })
    expect(node('sen:sen-vib')).toMatchObject({ column: 4, badge: { text: '在线', tone: 'ok' }, count: { value: 2 } })
    expect(node('sen:sen-stock')).toMatchObject({ badge: { text: '影子', tone: 'warn' }, count: { value: 0 } })
    expect(node('pend:101')).toMatchObject({ column: 5, refId: 101, badge: { text: '待裁决', tone: 'warn' } })
    expect(node('act:act-replenish')).toMatchObject({ column: 6, sub: 'L2 自动 · 自动执行 12 次', badge: { text: '自动', tone: 'ok' } })
    expect(node('act:act-stop')?.badge).toBeUndefined()
    // 表头计数 = 该列卡片数：本体实例列是枢纽 + 1 个热点实例
    expect(chain.columnCounts).toEqual([1, 2, 4, 2, 2, 1, 2])
  })

  it('连线：血缘、命中、审批到动作、无待审批时哨兵直连动作', () => {
    expect(edge('pipe:7', 'ds:1')?.kind).toBe('flow')
    expect(edge('ds:1', 'map:map-device')).toBeDefined()
    expect(edge('ds:99', 'map:map-part')).toBeUndefined()
    expect(edge('ds:1', 'map:lm-1')).toBeDefined()
    expect(edge('ds:2', 'map:lm-1')).toBeDefined()
    expect(edge('map:lm-1', INSTANCE_HUB_ID)).toBeDefined()
    expect(edge('map:map-device', 'inst:dev-1')).toBeDefined()
    expect(edge('inst:dev-1', 'pend:101')?.kind).toBe('hit')
    expect(edge('sen:sen-vib', 'pend:101')?.kind).toBe('hit')
    expect(edge('pend:101', 'act:act-stop')?.kind).toBe('flow')
    expect(edge('sen:sen-vib', 'act:act-stop')).toBeUndefined()
    expect(edge('sen:sen-stock', 'act:act-replenish')?.kind).toBe('auto')
    expect(new Set(chain.edges.map((item) => item.id)).size).toBe(chain.edges.length)
  })

  it('每条待审批生成一条导读', () => {
    expect(chain.guides).toEqual([{
      id: 'guide:101',
      title: '设备 · 冲压机 01 · 停滞于审批',
      sub: '哨兵「振动超限」命中后等待人工裁决',
      nodeIds: ['inst:dev-1', 'sen:sen-vib', 'pend:101', 'act:act-stop'],
      pendingLogId: 101,
    }])
  })

  it('管道停用时副标题写「已停用」、徽标「停用」，未知发布状态原样显示', () => {
    const disabled = buildGovernanceChain(input({ pipelines: [{ id: 7, name: '主数据整理', engine: 'python', status: 'published', enabled: false }] }))
    expect(disabled.nodes.find((item) => item.id === 'pipe:7')).toMatchObject({ sub: 'Python 脚本 · 已停用', badge: { text: '停用', tone: 'danger' } })
    const unknown = buildGovernanceChain(input({ pipelines: [{ id: 7, name: '主数据整理', status: 'paused' }] }))
    expect(unknown.nodes.find((item) => item.id === 'pipe:7')?.sub).toBe('paused')
  })

  it('上游缺失时对应列留空，实例总数未知不显示副标题', () => {
    const empty = buildGovernanceChain(input({ datasets: [], pipelines: [], mappings: [], linkMappings: [], instanceTotal: null }))
    expect(empty.nodes.filter((item) => item.column <= 2)).toHaveLength(0)
    expect(empty.nodes.find((item) => item.id === INSTANCE_HUB_ID)?.sub).toBeUndefined()
    // 目标类型找不到映射时，热点实例挂在枢纽下
    expect(empty.edges.some((item) => item.from === INSTANCE_HUB_ID && item.to === 'inst:dev-1')).toBe(true)
  })
})

describe('collectChainNeighborhood', () => {
  it('双向扩展，遇到枢纽停止', () => {
    const chain = buildGovernanceChain(input())
    const hub = new Set([INSTANCE_HUB_ID])
    const set = collectChainNeighborhood('pend:101', chain.edges, hub)
    expect(set.has('act:act-stop')).toBe(true)
    expect(set.has('pipe:7')).toBe(true)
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
