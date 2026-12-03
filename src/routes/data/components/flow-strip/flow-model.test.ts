import { describe, expect, it } from 'vitest'
import { FLOW_NODES, resolveFlowNodes } from './flow-model'

describe('数据生产线流程条', () => {
  it('五个节点按参考顺序排列', () => {
    expect(FLOW_NODES.map((node) => node.label)).toEqual(['数据流水线', '数据任务池', '数据资产湖', '本体数据映射', '本体网络图谱'])
  })

  it('资产湖页：资产湖是当前，流水线、任务池与图谱可跳，映射即将开放', () => {
    const nodes = resolveFlowNodes('lake')
    expect(nodes.find((node) => node.key === 'lake')?.state).toBe('current')
    expect(nodes.find((node) => node.key === 'network')).toMatchObject({ state: 'link', route: '/ontology/ontologies' })
    expect(nodes.find((node) => node.key === 'pipelines')).toMatchObject({ state: 'link', route: '/data/pipelines' })
    expect(nodes.find((node) => node.key === 'mapping')).toMatchObject({ state: 'unavailable', reason: '本体数据映射暂未开放' })
    expect(nodes.find((node) => node.key === 'tasks')).toMatchObject({ state: 'link', route: '/data/pipelines/sync-tasks' })
  })

  it('任务池页：任务池是当前，资产湖可跳', () => {
    const nodes = resolveFlowNodes('tasks')
    expect(nodes.find((node) => node.key === 'tasks')?.state).toBe('current')
    expect(nodes.find((node) => node.key === 'lake')).toMatchObject({ state: 'link', route: '/data/structured' })
  })
})
