import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import * as networkApi from '@/http/ontology/network'
import type { NetworkGraphParams, NetworkImpactPayload, NetworkPathPayload } from '@/interfaces/ontology/api'
import type {
  NetworkGraphData,
  NetworkGraphEdge,
  NetworkGraphNode,
  NetworkImpactResult,
  NetworkInstanceDetail,
  NetworkOntologySection,
  NetworkPathResult,
} from '@/interfaces/ontology/model'
import { createNetworkExplorer } from './use-network-explorer'

// 网络接口打桩：三个已发布本体 + 一个未发布本体，设备本体里的实例都挂在产线上，任意两台设备之间都有路径。
const EQUIPMENT_ID = 1
const QUALITY_ID = 2
const ENERGY_ID = 3
const SCHEDULING_ID = 4

vi.mock('@/http/ontology/network', async () => {
  const { ApiError } = await import('@/http')

  interface FakeType { id: string; name: string; label: string; properties: Array<{ name: string; display_name: string; type: string }> }
  interface FakeInstance { id: string; type: string; label: string; properties: Record<string, unknown> }
  interface FakeLink { id: string; source: string; target: string; label: string }
  interface FakeOntology { section: NetworkOntologySection; types: FakeType[]; instances: FakeInstance[]; links: FakeLink[] }

  const props = [{ name: 'status', display_name: '状态', type: 'string' }, { name: 'name', display_name: '名称', type: 'string' }]
  const section = (id: number, name: string, published: boolean): NetworkOntologySection => ({
    id, name, domain: '制造', published, release_id: published ? id * 100 + 1 : null, version: published ? 'v1' : null,
    type_count: 2, link_type_count: 1, instance_count: published ? 3 : 0,
  })
  const ontologies: FakeOntology[] = [
    {
      section: section(1, '设备运维本体', true),
      types: [{ id: 'ot-line', name: 'production_line', label: '产线', properties: props }, { id: 'ot-device', name: 'equipment', label: '设备', properties: props }],
      instances: [
        { id: 'oi_line01', type: 'ot-line', label: '冲压一线', properties: { status: '运行', name: '冲压一线' } },
        { id: 'oi_dev01', type: 'ot-device', label: '冲压机 01', properties: { status: '运行', name: '冲压机 01' } },
        { id: 'oi_dev02', type: 'ot-device', label: '冲压机 02', properties: { status: '维修', name: '冲压机 02' } },
        { id: 'oi_dev03', type: 'ot-device', label: '换模台车 01', properties: { status: '运行', name: '换模台车 01' } },
      ],
      links: ['oi_dev01', 'oi_dev02', 'oi_dev03'].map((device, index) => ({ id: `li_${index + 1}`, source: 'oi_line01', target: device, label: '包含设备' })),
    },
    {
      section: section(2, '质量追溯本体', true),
      types: [{ id: 'ot-batch', name: 'batch', label: '批次', properties: props }],
      instances: [{ id: 'oi_batch01', type: 'ot-batch', label: '批次 B-001', properties: { status: '放行' } }],
      links: [],
    },
    {
      section: section(3, '能源调度本体', true),
      types: [{ id: 'ot-meter', name: 'meter', label: '电表', properties: props }],
      instances: [{ id: 'oi_meter01', type: 'ot-meter', label: '电表 EM-001', properties: { status: '在线' } }],
      links: [],
    },
    { section: section(4, '生产排程本体', false), types: [{ id: 'ot-order', name: 'order', label: '订单', properties: props }], instances: [], links: [] },
  ]

  const find = (id: number) => ontologies.find((item) => item.section.id === id)!
  const typeNodeId = (oid: number, typeId: string) => `${oid}:type:${typeId}`
  const instanceNodeId = (oid: number, instanceId: string) => `${oid}:instance:${instanceId}`
  const linkEdgeId = (oid: number, linkId: string) => `${oid}:link:${linkId}`
  const instanceNode = (item: FakeOntology, instance: FakeInstance): NetworkGraphNode => ({
    id: instanceNodeId(item.section.id, instance.id), entity_id: instance.id, kind: 'instance', label: instance.label,
    object_type_id: instance.type, object_type_label: item.types.find((type) => type.id === instance.type)?.label,
    ontology_id: item.section.id, ontology_name: item.section.name,
  })
  const relationEdge = (item: FakeOntology, link: FakeLink): NetworkGraphEdge => ({
    id: linkEdgeId(item.section.id, link.id), entity_id: link.id, kind: 'relation', label: link.label,
    source: instanceNodeId(item.section.id, link.source), target: instanceNodeId(item.section.id, link.target),
    ontology_id: item.section.id, ontology_name: item.section.name,
  })
  const findInstance = (item: FakeOntology, instanceId: string) => {
    const instance = item.instances.find((entry) => entry.id === instanceId)
    if (!instance) throw new ApiError('实例不存在', 'instance_not_found', 404)
    return instance
  }

  function graph(params: NetworkGraphParams): NetworkGraphData {
    const selected = params.ontology_ids.map(find)
    const query = params.query?.trim() || null
    const nodes: NetworkGraphNode[] = []
    const edges: NetworkGraphEdge[] = []
    for (const item of selected) {
      const oid = item.section.id
      for (const type of item.types) {
        nodes.push({ id: typeNodeId(oid, type.id), entity_id: type.id, kind: 'object_type', label: type.label, technical_name: type.name, object_type_id: type.id, ontology_id: oid, ontology_name: item.section.name })
      }
      if (params.level !== 2) continue
      const instances = item.instances.filter((instance) => !query || instance.label.includes(query) || instance.id.includes(query))
      for (const instance of instances) {
        nodes.push(instanceNode(item, instance))
        edges.push({ id: `${oid}:contains:${instance.id}`, kind: 'contains', source: typeNodeId(oid, instance.type), target: instanceNodeId(oid, instance.id), label: '实例', ontology_id: oid, ontology_name: item.section.name })
      }
      const included = new Set(instances.map((instance) => instance.id))
      for (const link of item.links) if (included.has(link.source) && included.has(link.target)) edges.push(relationEdge(item, link))
    }
    return {
      level: params.level, query, limit_per_type: params.limit_per_type ?? 20,
      ontologies: selected.map((item) => item.section), errors: [], nodes, edges,
      bridges: { enabled: params.bridge_same_name ?? true, groups: [] },
      meta: { node_budget: 800, edge_budget: 2000, truncated: false, dropped_edges: 0, node_count: nodes.length, edge_count: edges.length, selected_ontologies: selected.length, total_instances: 0 },
    }
  }

  function detail(oid: number, instanceId: string): NetworkInstanceDetail {
    const item = find(oid)
    const instance = findInstance(item, instanceId)
    const type = item.types.find((entry) => entry.id === instance.type)!
    return {
      id: instance.id, label: instance.label,
      object_type: { id: type.id, name: type.name, display_name: type.label, primary_key: 'name', properties: type.properties },
      properties: instance.properties, computed: {}, source: 'pipeline', external_id: null,
    }
  }

  function paths(oid: number, body: NetworkPathPayload): NetworkPathResult {
    const item = find(oid)
    const source = findInstance(item, body.source_instance_id)
    const target = findInstance(item, body.target_instance_id)
    // 设备都挂在产线上：直连或经产线中转
    const direct = item.links.find((link) => [link.source, link.target].includes(source.id) && [link.source, link.target].includes(target.id))
    const via = direct ? [] : item.links.filter((link) => link.target === source.id || link.target === target.id)
    const used = direct ? [direct] : via
    const nodeIds = direct ? [source.id, target.id] : [source.id, 'oi_line01', target.id]
    const found = used.length > 0
    return {
      kind: 'path', source_instance_id: source.id, target_instance_id: target.id, source_label: source.label, target_label: target.label,
      direction: body.direction ?? 'both', max_depth: body.max_depth ?? 5,
      paths: found ? [{ node_ids: nodeIds.map((id) => instanceNodeId(oid, id)), edge_ids: used.map((link) => linkEdgeId(oid, link.id)), hops: used.length }] : [],
      nodes: found ? nodeIds.map((id) => instanceNode(item, findInstance(item, id))) : [],
      edges: used.map((link) => relationEdge(item, link)),
      found, truncated: false,
    }
  }

  function impact(oid: number, body: NetworkImpactPayload): NetworkImpactResult {
    const item = find(oid)
    const origin = findInstance(item, body.instance_id)
    const type = item.types.find((entry) => entry.id === origin.type)!
    if (!type.properties.some((property) => property.name === body.property)) {
      throw new ApiError(`属性 ${body.property} 不属于该实例的对象类型`, 'validation_failed', 422)
    }
    const links = item.links.filter((link) => link.source === origin.id || link.target === origin.id)
    const neighbors = links.map((link) => findInstance(item, link.source === origin.id ? link.target : link.source))
    const entry = (instance: FakeInstance, depth: number, classification: 'changed' | 'direct') => ({
      instance_id: instance.id, node_id: instanceNodeId(oid, instance.id), label: instance.label, object_type: type.label, depth, classification, certainty: 'high',
    })
    return {
      kind: 'impact', mode: 'reachability',
      change: { instance_id: origin.id, instance_label: origin.label, object_type: type.label, property: body.property, property_label: body.property, proposed_value: body.proposed_value },
      direction: body.direction ?? 'both', max_depth: body.max_depth ?? 3,
      summary: { related: neighbors.length, direct: neighbors.length, indirect: 0 },
      impacts: [entry(origin, 0, 'changed'), ...neighbors.map((instance) => entry(instance, 1, 'direct'))],
      nodes: [origin, ...neighbors].map((instance) => instanceNode(item, instance)),
      edges: links.map((link) => relationEdge(item, link)),
      truncated: false,
      disclaimer: '只按关系可达性试算，不代表业务规则一定会触发。',
    }
  }

  return {
    getOverview: vi.fn(async () => structuredClone(ontologies.map((item) => item.section))),
    getGraph: vi.fn(async (params: NetworkGraphParams) => graph(params)),
    getInstanceDetail: vi.fn(async (oid: number, instanceId: string) => detail(oid, instanceId)),
    findPaths: vi.fn(async (oid: number, body: NetworkPathPayload) => paths(oid, body)),
    analyzeImpact: vi.fn(async (oid: number, body: NetworkImpactPayload) => impact(oid, body)),
  }
})

/** 页面状态机直接跑在 effect scope 里，不需要挂载组件；网络接口已打桩，等待只为让防抖与异步链走完。 */
function setup() {
  const scope = effectScope()
  const explorer = scope.run(() => createNetworkExplorer())!
  return { explorer, dispose: () => scope.stop() }
}

const settle = (ms = 420) => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
})

/** 已加载 L2 全局图的页面状态。 */
async function loadL2() {
  const { explorer, dispose } = setup()
  await explorer.loadOverview()
  explorer.level.value = 2
  explorer.loadGraph()
  await settle()
  return { explorer, dispose }
}

/** 设备本体里的实例选项（都挂在产线上，任意两个之间有路径）。 */
function devicesOf(explorer: ReturnType<typeof setup>['explorer']) {
  return explorer.allInstanceOptions.value.filter((item) => item.ontologyId === EQUIPMENT_ID)
}

/** 选中一个实例并等详情加载完：推演对象就是它。 */
async function selectInstance(explorer: ReturnType<typeof setup>['explorer'], nodeId: string) {
  explorer.selectedNodeId.value = nodeId
  await settle(50)
}

async function runSomePath(explorer: ReturnType<typeof setup>['explorer']) {
  const devices = devicesOf(explorer)
  explorer.setPathSource(devices[0]!.value)
  explorer.setPathTarget(devices[1]!.value)
  await explorer.runPath()
}

async function runSomeImpact(explorer: ReturnType<typeof setup>['explorer']) {
  await selectInstance(explorer, devicesOf(explorer)[0]!.value)
  explorer.impactProperty.value = 'status'
  explorer.proposedValue.value = '停机'
  await explorer.runImpact()
}

describe('数据范围与全局图', () => {
  it('首次加载只勾选已发布本体，并按参数请求全局图', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    expect(explorer.overview.value.map((item) => item.id)).toEqual([
      EQUIPMENT_ID, QUALITY_ID, ENERGY_ID, SCHEDULING_ID,
    ])
    expect(explorer.orderedSelection.value).toEqual([EQUIPMENT_ID, QUALITY_ID, ENERGY_ID])

    explorer.loadGraph()
    await settle()
    const graph = explorer.graph.value!
    expect(graph.level).toBe(1)
    expect(graph.ontologies.map((item) => item.id)).toEqual([EQUIPMENT_ID, QUALITY_ID, ENERGY_ID])
    expect(graph.nodes.every((node) => node.kind === 'object_type')).toBe(true)
    expect(explorer.graphError.value).toBeNull()
    dispose()
  })

  it('取消全部勾选后不发请求，保留空图状态', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.clearSelection()
    await settle()
    expect(explorer.orderedSelection.value).toEqual([])
    expect(explorer.graph.value).toBeNull()
    expect(explorer.graphLoading.value).toBe(false)
    dispose()
  })

  it('范围变化后重新取图，连续变化只发最后一次', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.loadGraph()
    await settle()

    vi.mocked(networkApi.getGraph).mockClear()
    explorer.toggleOntology(ENERGY_ID, false)
    explorer.toggleOntology(QUALITY_ID, false)
    await settle(900)
    expect(explorer.orderedSelection.value).toEqual([EQUIPMENT_ID])
    expect(explorer.graph.value!.ontologies.map((item) => item.id)).toEqual([EQUIPMENT_ID])
    expect(networkApi.getGraph).toHaveBeenCalledTimes(1)
    expect(vi.mocked(networkApi.getGraph).mock.calls[0]![0]).toMatchObject({ ontology_ids: [EQUIPMENT_ID], level: 1 })
    dispose()
  })

  it('搜索回车提交才生效，L1 也带上搜索词（同参考）', async () => {
    const { explorer, dispose } = await loadL2()
    vi.mocked(networkApi.getGraph).mockClear()
    explorer.queryInput.value = '  换模  '
    await settle()
    expect(networkApi.getGraph).not.toHaveBeenCalled()

    explorer.submitSearch()
    await settle()
    const graph = explorer.graph.value!
    expect(graph.query).toBe('换模')
    const instances = graph.nodes.filter((node) => node.kind === 'instance')
    expect(instances.length).toBeGreaterThan(0)
    expect(instances.every((node) => node.label.includes('换模') || node.entity_id.includes('换模'))).toBe(true)

    explorer.level.value = 1
    await settle()
    expect(vi.mocked(networkApi.getGraph).mock.calls.at(-1)![0]).toMatchObject({ level: 1, query: '换模' })

    explorer.clearSearch()
    expect(explorer.queryInput.value).toBe('')
    await settle()
    expect(explorer.graph.value!.query).toBeNull()
    dispose()
  })

  it('同一组参数 30 秒内切回来直接用上次的图，不重新请求', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.loadGraph()
    await settle()
    const first = explorer.graph.value
    explorer.toggleOntology(ENERGY_ID, false)
    await settle()
    expect(explorer.graph.value!.ontologies).toHaveLength(2)

    vi.mocked(networkApi.getGraph).mockClear()
    explorer.toggleOntology(ENERGY_ID, true)
    await nextTick()
    expect(explorer.graph.value).toBe(first)
    expect(networkApi.getGraph).not.toHaveBeenCalled()

    // 超过 30 秒的缓存作废
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 31_000)
    explorer.toggleOntology(ENERGY_ID, false)
    await settle()
    expect(networkApi.getGraph).toHaveBeenCalledTimes(1)
    clock.mockRestore()
    dispose()
  })

  it('刷新后 3 秒内的清单和建图请求带 fresh=true，之后不带', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.loadGraph()
    await settle()
    expect(vi.mocked(networkApi.getOverview).mock.calls[0]![0]).toEqual({ fresh: false })
    expect(vi.mocked(networkApi.getGraph).mock.calls[0]![1]).toEqual({ fresh: false })

    vi.mocked(networkApi.getOverview).mockClear()
    vi.mocked(networkApi.getGraph).mockClear()
    explorer.refresh()
    await settle()
    expect(vi.mocked(networkApi.getOverview).mock.calls[0]![0]).toEqual({ fresh: true })
    expect(vi.mocked(networkApi.getGraph).mock.calls[0]![1]).toEqual({ fresh: true })

    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 3_100)
    explorer.toggleOntology(ENERGY_ID, false)
    await settle()
    expect(vi.mocked(networkApi.getGraph).mock.calls.at(-1)![1]).toEqual({ fresh: false })
    clock.mockRestore()
    dispose()
  })

  it('刷新会作废缓存，重新拉清单和图', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.loadGraph()
    await settle()
    const before = explorer.graph.value
    explorer.refresh()
    await settle()
    expect(explorer.graph.value).not.toBe(before)
    dispose()
  })

  it('建图失败：错误交给操作区顶部，画布按空图显示', async () => {
    const { explorer, dispose } = await loadL2()
    const { ApiError } = await import('@/http')
    vi.mocked(networkApi.getGraph).mockRejectedValueOnce(new ApiError('一次最多同时查看 12 个本体', 'validation_failed', 422))
    explorer.toggleOntology(ENERGY_ID, false)
    await settle()
    expect(explorer.graphError.value).toBe('一次最多同时查看 12 个本体')
    expect(explorer.graph.value).toBeNull()
    expect(explorer.displayGraph.value.nodes).toEqual([])

    explorer.loadGraph()
    await settle(50)
    expect(explorer.graphError.value).toBeNull()
    expect(explorer.graph.value!.ontologies.map((item) => item.id)).toEqual([EQUIPMENT_ID, QUALITY_ID])
    dispose()
  })

  it('配色按本次返回的本体顺序取色（同参考）', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.loadGraph()
    await settle()
    const first = explorer.colors.value.get(EQUIPMENT_ID)
    expect(explorer.legend.value.map((item) => item.id)).toEqual([EQUIPMENT_ID, QUALITY_ID, ENERGY_ID])

    explorer.toggleOntology(EQUIPMENT_ID, false)
    await settle()
    expect(explorer.colors.value.get(QUALITY_ID)).toBe(first)
    expect(explorer.colors.value.has(EQUIPMENT_ID)).toBe(false)
    dispose()
  })

  it('未发布的本体不能被勾选', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.toggleOntology(SCHEDULING_ID, true)
    expect(explorer.orderedSelection.value).not.toContain(SCHEDULING_ID)
    dispose()
  })
})

describe('路径分析', () => {
  it('在同一本体内找到路径后高亮该路径的节点与边', async () => {
    const { explorer, dispose } = await loadL2()
    const devices = devicesOf(explorer)
    const source = devices[0]!
    const target = devices.find((item) => item.value !== source.value)!
    explorer.startPathFrom(source.value, 'source')
    explorer.setPathTarget(target.value)
    expect(explorer.mode.value).toBe('path')

    await explorer.runPath()
    expect(explorer.analysisError.value).toBeNull()
    const result = explorer.pathResult.value
    expect(result).not.toBeNull()
    expect(result!.source_instance_id).toBe(source.value.split(':').pop())
    const highlight = explorer.highlight.value
    expect(highlight.pathNodeIds?.size).toBeGreaterThan(0)
    for (const id of result!.paths[0]?.node_ids ?? []) expect(highlight.pathNodeIds?.has(id)).toBe(true)
    for (const id of result!.paths[0]?.edge_ids ?? []) expect(highlight.pathEdgeIds?.has(id)).toBe(true)
    dispose()
  })

  it('起点终点没选好时按钮照样能点，给出错误提示，不发请求', async () => {
    const { explorer, dispose } = await loadL2()
    await explorer.runPath()
    expect(explorer.analysisError.value?.message).toBe('请选择两个不同的实例作为起点和终点')

    const device = devicesOf(explorer)[0]!
    explorer.setPathSource(device.value)
    explorer.setPathTarget(device.value)
    await explorer.runPath()
    expect(explorer.analysisError.value?.message).toBe('请选择两个不同的实例作为起点和终点')
    expect(explorer.pathResult.value).toBeNull()
    expect(networkApi.findPaths).not.toHaveBeenCalled()

    explorer.dismissAnalysisError()
    expect(explorer.analysisError.value).toBeNull()
    dispose()
  })

  it('跨本体选终点时清掉起点', async () => {
    const { explorer, dispose } = await loadL2()
    const options = explorer.allInstanceOptions.value
    const device = options.find((item) => item.ontologyId === EQUIPMENT_ID)!
    const batch = options.find((item) => item.ontologyId === QUALITY_ID)!
    explorer.setPathSource(device.value)
    explorer.setPathTarget(batch.value)
    expect(explorer.pathSourceId.value).toBeUndefined()
    expect(explorer.pathTargetId.value).toBe(batch.value)
    dispose()
  })

  it('清除分析后高亮消失', async () => {
    const { explorer, dispose } = await loadL2()
    await runSomePath(explorer)
    expect(explorer.pathResult.value).not.toBeNull()
    explorer.clearAnalysis()
    expect(explorer.pathResult.value).toBeNull()
    expect(explorer.highlight.value).toEqual({})
    dispose()
  })
})

describe('分析结果的叠加与清除（同参考）', () => {
  it('切换模式不清结果，高亮一直保留', async () => {
    const { explorer, dispose } = await loadL2()
    explorer.mode.value = 'path'
    await runSomePath(explorer)
    const highlight = explorer.highlight.value
    explorer.mode.value = 'browse'
    expect(explorer.pathResult.value).not.toBeNull()
    expect(explorer.highlight.value).toEqual(highlight)
    explorer.mode.value = 'impact'
    expect(explorer.highlight.value.pathNodeIds?.size).toBeGreaterThan(0)
    dispose()
  })

  it('改层级、限量、桥接、勾选都保留结果，叠加到新图上', async () => {
    const { explorer, dispose } = await loadL2()
    await runSomePath(explorer)
    const pathNodes = explorer.pathResult.value!.nodes.map((node) => node.id)

    explorer.level.value = 1
    explorer.limitPerType.value = 5
    explorer.bridgeSameName.value = false
    explorer.toggleOntology(ENERGY_ID, false)
    await settle()
    expect(explorer.graph.value!.level).toBe(1)
    expect(explorer.pathResult.value).not.toBeNull()
    // L1 的基础图没有实例，路径上的实例靠叠加留在画布上
    for (const id of pathNodes) expect(explorer.nodeById.value.has(id)).toBe(true)
    dispose()
  })

  it('提交搜索才清掉路径和推演结果', async () => {
    const { explorer, dispose } = await loadL2()
    await runSomePath(explorer)
    explorer.queryInput.value = '冲压'
    expect(explorer.pathResult.value).not.toBeNull()
    explorer.submitSearch()
    expect(explorer.pathResult.value).toBeNull()

    await settle()
    await runSomeImpact(explorer)
    expect(explorer.impactResult.value).not.toBeNull()
    explorer.submitSearch()
    expect(explorer.impactResult.value).toBeNull()
    dispose()
  })

  it('运行另一种分析会替换掉上一种的结果', async () => {
    const { explorer, dispose } = await loadL2()
    await runSomePath(explorer)
    await runSomeImpact(explorer)
    expect(explorer.impactResult.value).not.toBeNull()
    expect(explorer.pathResult.value).toBeNull()
    expect(explorer.highlight.value.changeNodeId).toBeDefined()
    expect(explorer.highlight.value.pathNodeIds).toBeUndefined()

    await runSomePath(explorer)
    expect(explorer.pathResult.value).not.toBeNull()
    expect(explorer.impactResult.value).toBeNull()
    dispose()
  })
})

describe('影响推演', () => {
  it('推演对象就是画布选中的实例，结果按分类进高亮', async () => {
    const { explorer, dispose } = await loadL2()
    const device = devicesOf(explorer)[0]!
    await selectInstance(explorer, device.value)
    explorer.startImpact()
    expect(explorer.mode.value).toBe('impact')
    expect(explorer.impactInstance.value?.id).toBe(device.value)
    const detail = explorer.selectedDetail.detail.value!
    expect(detail.id).toBe(device.value.split(':').pop())

    explorer.impactProperty.value = detail.object_type.properties[0]!.name
    explorer.proposedValue.value = '测试值'
    await explorer.runImpact()

    expect(vi.mocked(networkApi.analyzeImpact).mock.calls[0]![1]).toMatchObject({ instance_id: device.value.split(':').pop() })
    const result = explorer.impactResult.value
    expect(result).not.toBeNull()
    expect(result!.disclaimer).toContain('关系可达性')
    expect(explorer.highlight.value.changeNodeId).toBe(result!.impacts.find((item) => item.classification === 'changed')!.node_id)
    dispose()
  })

  it('换选节点就换推演对象；选对象类型或取消选中时没有推演对象', async () => {
    const { explorer, dispose } = await loadL2()
    const devices = devicesOf(explorer)
    await selectInstance(explorer, devices[0]!.value)
    await selectInstance(explorer, devices[1]!.value)
    expect(explorer.impactInstance.value?.id).toBe(devices[1]!.value)

    const type = explorer.displayGraph.value.nodes.find((node) => node.kind === 'object_type')!
    explorer.selectedNodeId.value = type.id
    expect(explorer.impactInstance.value).toBeNull()

    explorer.selectedNodeId.value = undefined
    await explorer.runImpact()
    expect(explorer.analysisError.value?.message).toBe('请先在画布中选择一个实例')
    expect(networkApi.analyzeImpact).not.toHaveBeenCalled()
    dispose()
  })

  it('没选属性或没填值时报错，不调用接口', async () => {
    const { explorer, dispose } = await loadL2()
    await selectInstance(explorer, devicesOf(explorer)[0]!.value)
    await explorer.runImpact()
    expect(explorer.analysisError.value?.message).toBe('请选择拟议变更字段并输入新值')
    expect(networkApi.analyzeImpact).not.toHaveBeenCalled()
    dispose()
  })

  it('详情里的「模拟影响」清空字段和值；点字段预填字段并保留已填的值', async () => {
    const { explorer, dispose } = await loadL2()
    await selectInstance(explorer, devicesOf(explorer)[0]!.value)
    explorer.startImpactWithField('status')
    expect(explorer.mode.value).toBe('impact')
    expect(explorer.impactProperty.value).toBe('status')
    explorer.proposedValue.value = '停机'
    explorer.startImpactWithField('name')
    expect(explorer.impactProperty.value).toBe('name')
    expect(explorer.proposedValue.value).toBe('停机')

    explorer.startImpact()
    expect(explorer.impactProperty.value).toBeUndefined()
    expect(explorer.proposedValue.value).toBe('')
    dispose()
  })

  it('换到的实例类型里没有原来选的字段时清掉字段', async () => {
    const { explorer, dispose } = await loadL2()
    const devices = devicesOf(explorer)
    await selectInstance(explorer, devices[0]!.value)
    explorer.impactProperty.value = 'status'
    await selectInstance(explorer, devices[1]!.value)
    expect(explorer.impactProperty.value).toBe('status')

    explorer.impactProperty.value = 'not_a_property'
    await selectInstance(explorer, devices[2]!.value)
    expect(explorer.impactProperty.value).toBeUndefined()
    dispose()
  })
})

describe('方向与传播深度', () => {
  it('默认双向、推演 3 跳', async () => {
    const { explorer, dispose } = await loadL2()
    await runSomePath(explorer)
    expect(vi.mocked(networkApi.findPaths).mock.calls[0]![1]).toMatchObject({ direction: 'both', max_depth: 5 })
    await runSomeImpact(explorer)
    expect(vi.mocked(networkApi.analyzeImpact).mock.calls[0]![1]).toMatchObject({ direction: 'both', max_depth: 3 })
    dispose()
  })

  it('路径和推演共用所选方向，推演带所选深度', async () => {
    const { explorer, dispose } = await loadL2()
    explorer.direction.value = 'outgoing'
    await runSomePath(explorer)
    expect(vi.mocked(networkApi.findPaths).mock.calls[0]![1]).toMatchObject({ direction: 'outgoing' })

    explorer.direction.value = 'incoming'
    explorer.impactDepth.value = 1
    await runSomeImpact(explorer)
    expect(vi.mocked(networkApi.analyzeImpact).mock.calls[0]![1]).toMatchObject({ direction: 'incoming', max_depth: 1 })
    dispose()
  })
})

describe('节点选中与详情', () => {
  it('选中实例节点后按 entityId 取详情，切走后不再显示', async () => {
    const { explorer, dispose } = await loadL2()
    const instance = explorer.displayGraph.value.nodes.find((node) => node.kind === 'instance')!
    await selectInstance(explorer, instance.id)
    expect(explorer.selectedNode.value?.id).toBe(instance.id)
    expect(explorer.selectedDetail.detail.value?.id).toBe(instance.entity_id)

    explorer.selectedNodeId.value = undefined
    await nextTick()
    expect(explorer.selectedDetail.detail.value).toBeNull()
    dispose()
  })

  it('对象类型没有实例详情请求', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.loadGraph()
    await settle()
    const type = explorer.displayGraph.value.nodes.find((node) => node.kind === 'object_type')!
    explorer.selectedNodeId.value = type.id
    await settle(50)
    expect(explorer.selectedDetail.detail.value).toBeNull()
    expect(explorer.selectedDetail.loading.value).toBe(false)
    expect(networkApi.getInstanceDetail).not.toHaveBeenCalled()
    dispose()
  })

  it('图里暂时没有的节点不清掉选择，切回来还在（同参考）', async () => {
    const { explorer, dispose } = await loadL2()
    const instance = explorer.displayGraph.value.nodes.find((node) => node.kind === 'instance')!
    explorer.selectedNodeId.value = instance.id
    explorer.level.value = 1
    await settle()
    expect(explorer.nodeById.value.has(instance.id)).toBe(false)
    expect(explorer.selectedNode.value).toBeNull()
    expect(explorer.selectedNodeId.value).toBe(instance.id)

    explorer.level.value = 2
    await settle()
    expect(explorer.selectedNode.value?.id).toBe(instance.id)
    dispose()
  })

  it('选中的节点只在分析结果里时也能找到', async () => {
    const { explorer, dispose } = await loadL2()
    await runSomePath(explorer)
    const onPath = explorer.pathResult.value!.nodes[0]!
    explorer.level.value = 1
    await settle()
    expect(explorer.graph.value!.nodes.some((node) => node.id === onPath.id)).toBe(false)
    explorer.selectedNodeId.value = onPath.id
    expect(explorer.selectedNode.value?.id).toBe(onPath.id)
    dispose()
  })

  it('详情加载失败走顶部错误并可重试，重试成功后错误撤掉', async () => {
    const { explorer, dispose } = await loadL2()
    const { ApiError } = await import('@/http')
    vi.mocked(networkApi.getInstanceDetail).mockRejectedValueOnce(new ApiError('实例不存在', 'instance_not_found', 404))
    await selectInstance(explorer, devicesOf(explorer)[0]!.value)
    const error = explorer.analysisError.value!
    expect(error.message).toBe('实例不存在')
    expect(error.retry).toBeTypeOf('function')

    error.retry!()
    await settle(50)
    expect(explorer.selectedDetail.detail.value).not.toBeNull()
    expect(explorer.analysisError.value).toBeNull()
    dispose()
  })
})

describe('固定建图时的发布', () => {
  // 打桩里本体 n 的发布 ID 是 n * 100 + 1
  const RELEASE_OF_EQUIPMENT = EQUIPMENT_ID * 100 + 1

  it('实例详情、路径、推演都带上建图时的 release_id', async () => {
    const { explorer, dispose } = await loadL2()
    await selectInstance(explorer, devicesOf(explorer)[0]!.value)
    expect(vi.mocked(networkApi.getInstanceDetail).mock.calls.at(-1)).toEqual([EQUIPMENT_ID, expect.any(String), RELEASE_OF_EQUIPMENT])

    await runSomePath(explorer)
    expect(vi.mocked(networkApi.findPaths).mock.calls[0]![1]).toMatchObject({ release_id: RELEASE_OF_EQUIPMENT })

    await runSomeImpact(explorer)
    expect(vi.mocked(networkApi.analyzeImpact).mock.calls[0]![1]).toMatchObject({ release_id: RELEASE_OF_EQUIPMENT })
    dispose()
  })

  it('发布已切换时提示、清掉结果并重新建图', async () => {
    const { explorer, dispose } = await loadL2()
    const { ApiError } = await import('@/http')
    vi.mocked(networkApi.getOverview).mockClear()
    vi.mocked(networkApi.getGraph).mockClear()
    vi.mocked(networkApi.findPaths).mockRejectedValueOnce(new ApiError('当前发布版本已变化，请刷新后重试', 'release_context_changed', 409))
    await runSomePath(explorer)
    expect(explorer.analysisError.value?.message).toBe('当前发布版本已变化，请刷新后重试')
    expect(explorer.pathResult.value).toBeNull()
    await settle(50)
    expect(networkApi.getOverview).toHaveBeenCalledTimes(1)
    expect(networkApi.getGraph).toHaveBeenCalledTimes(1)
    dispose()
  })

  it('实例详情遇到发布切换也会重新建图', async () => {
    const { explorer, dispose } = await loadL2()
    const { ApiError } = await import('@/http')
    vi.mocked(networkApi.getGraph).mockClear()
    vi.mocked(networkApi.getInstanceDetail).mockRejectedValueOnce(new ApiError('当前发布版本已变化，请刷新后重试', 'release_context_changed', 409))
    await selectInstance(explorer, devicesOf(explorer)[0]!.value)
    expect(explorer.selectedDetail.error.value).toBe('当前发布版本已变化，请刷新后重试')
    expect(networkApi.getGraph).toHaveBeenCalledTimes(1)
    dispose()
  })
})

describe('错误处理', () => {
  it('推演属性不属于该类型时把 422 信息落到顶部错误', async () => {
    const { explorer, dispose } = await loadL2()
    await selectInstance(explorer, devicesOf(explorer)[0]!.value)
    explorer.impactProperty.value = 'not_a_property'
    explorer.proposedValue.value = 'x'
    await explorer.runImpact()
    expect(explorer.analysisError.value?.message).toContain('not_a_property')
    expect(explorer.analysisError.value?.retry).toBeUndefined()
    expect(explorer.impactResult.value).toBeNull()
    dispose()
  })
})
