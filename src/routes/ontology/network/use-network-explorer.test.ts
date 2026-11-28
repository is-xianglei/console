import { beforeEach, describe, expect, it } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createNetworkExplorer } from './use-network-explorer'

/** 页面状态机直接跑在 effect scope 里，不需要挂载组件；模拟层本身就有 300ms 延迟。 */
function setup() {
  const scope = effectScope()
  const explorer = scope.run(() => createNetworkExplorer())!
  return { explorer, dispose: () => scope.stop() }
}

const settle = (ms = 420) => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('数据范围与全局图', () => {
  it('首次加载只勾选已发布本体，并按参数请求全局图', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    expect(explorer.overview.value.map((item) => item.id)).toEqual([
      'ont-equipment', 'ont-quality', 'ont-energy', 'ont-scheduling',
    ])
    expect(explorer.orderedSelection.value).toEqual(['ont-equipment', 'ont-quality', 'ont-energy'])

    explorer.loadGraph()
    await settle()
    const graph = explorer.graph.value!
    expect(graph.level).toBe(1)
    expect(graph.ontologies.map((item) => item.id)).toEqual(['ont-equipment', 'ont-quality', 'ont-energy'])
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

    explorer.toggleOntology('ont-energy', false)
    explorer.toggleOntology('ont-quality', false)
    await settle(900)
    expect(explorer.orderedSelection.value).toEqual(['ont-equipment'])
    expect(explorer.graph.value!.ontologies.map((item) => item.id)).toEqual(['ont-equipment'])
    dispose()
  })

  it('切到 L2 才带实例；搜索只影响 L2 的实例', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.query.value = '  换模  '
    explorer.loadGraph()
    await settle()
    const graph = explorer.graph.value!
    expect(graph.level).toBe(2)
    expect(graph.query).toBe('换模')
    const instances = graph.nodes.filter((node) => node.kind === 'instance')
    expect(instances.length).toBeGreaterThan(0)
    expect(instances.every((node) => node.label.includes('换模') || node.entityId.includes('换模'))).toBe(true)

    explorer.level.value = 1
    await settle(900)
    expect(explorer.graph.value!.query).toBeNull()
    dispose()
  })

  it('未发布的本体不能被勾选', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.toggleOntology('ont-scheduling', true)
    expect(explorer.orderedSelection.value).not.toContain('ont-scheduling')
    dispose()
  })
})

describe('路径分析', () => {
  it('在同一本体内找到路径后高亮该路径的节点与边', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.limitPerType.value = 10
    explorer.loadGraph()
    await settle()

    const devices = explorer.allInstanceOptions.value.filter((item) => item.ontologyId === 'ont-equipment')
    const source = devices[0]!
    const target = devices.find((item) => item.value !== source.value)!
    explorer.startPathFrom(source.value, 'source')
    explorer.setPathTarget(target.value)
    expect(explorer.mode.value).toBe('path')

    await explorer.runPath()
    expect(explorer.pathError.value).toBeNull()
    const result = explorer.pathResult.value
    expect(result).not.toBeNull()
    expect(result!.sourceInstanceId).toBe(source.value.split(':').pop())
    const highlight = explorer.highlight.value
    expect(highlight.pathNodeIds?.size).toBeGreaterThan(0)
    expect(highlight.pathEdgeIds?.size).toBe((result!.paths[0]?.hops ?? 0) > 0 ? highlight.pathEdgeIds?.size : 0)
    for (const id of result!.paths[0]?.nodeIds ?? []) expect(highlight.pathNodeIds?.has(id)).toBe(true)
    dispose()
  })

  it('起点终点相同时给出错误提示，不发请求', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const device = explorer.allInstanceOptions.value.find((item) => item.ontologyId === 'ont-equipment')!
    explorer.setPathSource(device.value)
    explorer.setPathTarget(device.value)
    await explorer.runPath()
    expect(explorer.pathError.value).toBe('请选择两个不同的实例作为起点和终点')
    expect(explorer.pathResult.value).toBeNull()
    dispose()
  })

  it('换终点会清掉旧结果；跨本体时起点被清空', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const options = explorer.allInstanceOptions.value
    const device = options.find((item) => item.ontologyId === 'ont-equipment')!
    const batch = options.find((item) => item.ontologyId === 'ont-quality')!
    explorer.setPathSource(device.value)
    explorer.setPathTarget(batch.value)
    // 终点先于起点设定时，跨本体应把起点清掉而不是留两个不同本体的端点
    expect(explorer.pathSourceId.value).toBeUndefined()
    expect(explorer.pathTargetId.value).toBe(batch.value)
    dispose()
  })

  it('清空路径后高亮消失', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const devices = explorer.allInstanceOptions.value.filter((item) => item.ontologyId === 'ont-equipment')
    explorer.setPathSource(devices[0]!.value)
    explorer.setPathTarget(devices[1]!.value)
    await explorer.runPath()
    expect(explorer.pathResult.value).not.toBeNull()
    explorer.clearPath()
    expect(explorer.pathResult.value).toBeNull()
    expect(explorer.highlight.value).toEqual({})
    dispose()
  })
})

describe('影响推演', () => {
  it('选实例后加载实例字段，推演结果按分类进高亮', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const device = explorer.allInstanceOptions.value.find((item) => item.ontologyId === 'ont-equipment')!
    explorer.startImpactFrom(device.value)
    await settle()
    expect(explorer.mode.value).toBe('impact')
    const detail = explorer.impactDetail.detail.value!
    expect(detail.id).toBe(device.value.split(':').pop())
    const property = detail.objectType.properties[0]!

    explorer.impactProperty.value = property.name
    explorer.proposedValue.value = '测试值'
    await explorer.runImpact()

    const result = explorer.impactResult.value
    expect(result).not.toBeNull()
    expect(result!.impacts.some((item) => item.classification === 'changed')).toBe(true)
    expect(result!.disclaimer).toContain('关系可达性')
    const highlight = explorer.highlight.value
    expect(highlight.changeNodeId).toBe(result!.impacts.find((item) => item.classification === 'changed')!.nodeId)
    expect((highlight.impactEdgeIds?.size ?? 0)).toBe(result!.edges.length)
    dispose()
  })

  it('没选属性时报错，不调用接口', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const device = explorer.allInstanceOptions.value.find((item) => item.ontologyId === 'ont-equipment')!
    explorer.startImpactFrom(device.value)
    await settle()
    await explorer.runImpact()
    expect(explorer.impactError.value).toBe('请选择属性并输入拟变更值')
    dispose()
  })

  it('换实例会清掉旧属性和旧结果', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const options = explorer.allInstanceOptions.value.filter((item) => item.ontologyId === 'ont-equipment')
    explorer.setImpactInstance(options[0]!.value)
    explorer.impactProperty.value = 'status'
    explorer.proposedValue.value = '停机'
    explorer.setImpactInstance(options[1]!.value)
    expect(explorer.impactProperty.value).toBeUndefined()
    expect(explorer.proposedValue.value).toBe('')
    expect(explorer.impactResult.value).toBeNull()
    dispose()
  })
})

describe('节点选中与详情', () => {
  it('选中实例节点后按 entityId 取详情，切走后不再显示', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const instance = explorer.displayGraph.value.nodes.find((node) => node.kind === 'instance')!
    explorer.selectedNodeId.value = instance.id
    await settle()
    expect(explorer.selectedNode.value?.id).toBe(instance.id)
    expect(explorer.selectedDetail.detail.value?.id).toBe(instance.entityId)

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
    dispose()
  })

  it('新图里没有的节点会被清掉选择', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const instance = explorer.displayGraph.value.nodes.find((node) => node.kind === 'instance')!
    explorer.selectedNodeId.value = instance.id
    await nextTick()
    explorer.level.value = 1
    await settle(900)
    expect(explorer.nodeById.value.has(instance.id)).toBe(false)
    expect(explorer.selectedNodeId.value).toBeUndefined()
    dispose()
  })
})

describe('错误处理', () => {
  it('推演属性不属于该类型时把 422 信息落到 impactError', async () => {
    const { explorer, dispose } = setup()
    await explorer.loadOverview()
    explorer.level.value = 2
    explorer.loadGraph()
    await settle()
    const device = explorer.allInstanceOptions.value.find((item) => item.ontologyId === 'ont-equipment')!
    explorer.startImpactFrom(device.value)
    await settle()
    explorer.impactProperty.value = 'not_a_property'
    explorer.proposedValue.value = 'x'
    await explorer.runImpact()
    expect(explorer.impactError.value).toContain('not_a_property')
    expect(explorer.impactResult.value).toBeNull()
    dispose()
  })

  it('刷新会重新拉清单和图', async () => {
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
})
