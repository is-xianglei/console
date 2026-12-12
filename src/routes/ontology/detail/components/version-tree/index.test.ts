import { describe, expect, it } from 'vitest'
import type { VersionNode } from '@/interfaces/ontology/model'
import {
  VERSION_STAGE_LABEL,
  buildVersionForest,
  evolutionStage,
  layoutVersionLanes,
  promotedTargets,
  promotedTooltip,
  recoverySourceVersion,
  versionGraphEdges,
  versionStage,
  versionStepText,
} from './index'

let day = 0
/** 版本 ID 是 number：测试里用版本号做名字，按出现顺序分配数字 ID。 */
const ids = new Map<string, number>()

function idOf(label: string): number {
  if (!ids.has(label)) ids.set(label, ids.size + 1)
  return ids.get(label)!
}

function version(label: string, overrides: Partial<VersionNode> = {}): VersionNode {
  day += 1
  return {
    id: idOf(label),
    version_number: label,
    version_label: '',
    description: '',
    parent_version_id: null,
    base_release_id: null,
    promoted_from_id: null,
    node_kind: 'draft',
    lifecycle_status: 'editing',
    revision: 1,
    snapshot_hash: '',
    has_semantic_layer: false,
    semantic_revision: 0,
    created_by: 'admin',
    created_at: new Date(Date.UTC(2026, 0, day)).toISOString(),
    published_at: null,
    latest_trial: null,
    ...overrides,
  }
}

/** 设备运维本体的版本形状：三个发布版成主干，两个已晋级的分支，两个在途分支。 */
function equipment(): VersionNode[] {
  day = 0
  return [
    version('v1', { node_kind: 'release', lifecycle_status: 'superseded' }),
    version('v1.1', { parent_version_id: idOf('v1'), lifecycle_status: 'superseded' }),
    version('v2', { node_kind: 'release', lifecycle_status: 'superseded', parent_version_id: idOf('v1'), promoted_from_id: idOf('v1.1') }),
    version('v2.1', { parent_version_id: idOf('v2'), lifecycle_status: 'superseded' }),
    version('v3', { node_kind: 'release', lifecycle_status: 'released', parent_version_id: idOf('v2'), promoted_from_id: idOf('v2.1') }),
    version('v3.1', { parent_version_id: idOf('v3') }),
    version('v3.2', { parent_version_id: idOf('v3'), lifecycle_status: 'trial_ready' }),
  ]
}

describe('versionStage', () => {
  it('历史版本弹窗按当前发布、历史发布、已发布的分支、试跑态、草稿态五档区分', () => {
    const [v1, v11, , , v3, v31, v32] = equipment()
    expect(versionStage(v3!, idOf('v3'))).toBe('current')
    expect(versionStage(v1!, idOf('v3'))).toBe('release')
    expect(versionStage(v11!, idOf('v3'))).toBe('merged')
    expect(versionStage(v32!, idOf('v3'))).toBe('trial')
    expect(versionStage(v31!, idOf('v3'))).toBe('draft')
    expect(VERSION_STAGE_LABEL).toEqual({
      current: '当前发布',
      release: '历史发布',
      draft: '草稿态',
      trial: '试跑态',
      merged: '已发布的分支',
    })
  })

  it('已发布的分支把晋升成的发布版号放进提示', () => {
    const targets = promotedTargets(equipment())
    expect(targets.get(idOf('v1.1'))).toBe('v2')
    expect(promotedTooltip('merged', targets.get(idOf('v2.1')))).toBe('该分支已完成隔离试跑并晋升为正式发布 v3')
    expect(promotedTooltip('merged', null)).toBeNull()
    expect(promotedTooltip('draft', 'v3')).toBeNull()
  })
})

describe('evolutionStage', () => {
  it('总览只分草稿、试跑、发布三档：发布版同档，已晋级的分支算试跑', () => {
    const [v1, v11, , , v3, v31, v32] = equipment()
    expect(evolutionStage(v1!)).toBe('release')
    expect(evolutionStage(v3!)).toBe('release')
    expect(evolutionStage(v11!)).toBe('trial')
    expect(evolutionStage(v32!)).toBe('trial')
    expect(evolutionStage(v31!)).toBe('draft')
  })
})

describe('buildVersionForest', () => {
  it('发布版在主干，分支挂在 parent 下并按创建时间排序', () => {
    const forest = buildVersionForest(equipment(), idOf('v3'))
    expect(forest.map((item) => item.node.version_number)).toEqual(['v1', 'v2', 'v3'])
    expect(forest[0]!.children.map((item) => item.node.version_number)).toEqual(['v1.1'])
    expect(forest[2]!.children.map((item) => item.node.version_number)).toEqual(['v3.1', 'v3.2'])
    expect(forest[2]!.stage).toBe('current')
  })

  it('parent 不存在或从未发布的首个草稿提到主干', () => {
    day = 0
    const forest = buildVersionForest([
      version('v0'),
      version('v0.1', { parent_version_id: idOf('v0') }),
      version('v0.2', { parent_version_id: idOf('gone') }),
    ], null)
    expect(forest.map((item) => item.node.version_number)).toEqual(['v0', 'v0.2'])
    expect(forest[0]!.children.map((item) => item.node.version_number)).toEqual(['v0.1'])
  })

  it('空版本列表得到空树', () => {
    expect(buildVersionForest([], null)).toEqual([])
  })
})

describe('versionGraphEdges', () => {
  it('发布版之间是主干，派生是分支，晋级是合入', () => {
    const versions = equipment()
    const labelOf = new Map(versions.map((node) => [node.id, node.version_number]))
    const edges = versionGraphEdges(versions)
    const kinds = Object.fromEntries(edges.map((edge) => [`${labelOf.get(edge.source)}->${labelOf.get(edge.target)}`, edge.kind]))
    expect(kinds['v1->v2']).toBe('main')
    expect(kinds['v1->v1.1']).toBe('branch')
    expect(kinds['v1.1->v2']).toBe('merge')
    expect(kinds['v3->v3.2']).toBe('branch')
    expect(edges).toHaveLength(8)
  })
})

describe('layoutVersionLanes', () => {
  it('发布版排成主干，每个版本独占一列，时间从左往右', () => {
    const layout = layoutVersionLanes(equipment(), idOf('v3'), { colGap: 100, laneGap: 50 })
    const at = (label: string) => layout.nodes.find((item) => item.node.version_number === label)!
    expect(layout.nodes.map((item) => item.col)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(at('v3.2').position.x).toBe(600)
    for (const id of ['v1', 'v2', 'v3']) expect(at(id).position.y).toBe(0)
    expect(at('v3').stage).toBe('current')
    expect(at('v1').stage).toBe('release')
    expect(at('v1').evolution).toBe('release')
    expect(at('v1.1').stage).toBe('merged')
    expect(at('v1.1').evolution).toBe('trial')
  })

  it('同一父版本的分支上下交替，分支上再派生的继续往外', () => {
    day = 0
    const layout = layoutVersionLanes([
      version('r1', { node_kind: 'release', lifecycle_status: 'released' }),
      version('a', { parent_version_id: idOf('r1') }),
      version('b', { parent_version_id: idOf('r1') }),
      version('c', { parent_version_id: idOf('r1') }),
      version('a1', { parent_version_id: idOf('a') }),
      version('b1', { parent_version_id: idOf('b') }),
      version('orphan'),
    ], idOf('r1'), { laneGap: 10 })
    const lane = Object.fromEntries(layout.nodes.map((item) => [item.node.version_number, item.lane]))
    expect(lane).toEqual({ r1: 0, a: 1, b: -1, c: 2, a1: 2, b1: -2, orphan: 1 })
    // 正泳道在上方：y 轴朝下
    expect(layout.nodes.find((item) => item.node.version_number === 'a')!.position.y).toBe(-10)
  })

  it('空版本列表得到空布局', () => {
    expect(layoutVersionLanes([], null)).toEqual({ nodes: [], edges: [] })
  })
})

describe('versionStepText', () => {
  it('说清每个版本的来历', () => {
    const versions = equipment()
    const layout = layoutVersionLanes(versions, idOf('v3'))
    const byId = new Map(versions.map((node) => [node.id, node]))
    const text = Object.fromEntries(layout.nodes.map((item) => [item.node.version_number, versionStepText(item, byId)]))
    expect(text.v1).toBe('v1 建立稳定发布基线')
    // 已晋级的分支在总览里算试跑态
    expect(text['v1.1']).toBe('v1.1 已完成隔离试跑，等待发布决策')
    expect(text['v3.1']).toBe('v3.1 从 v3 派生，进入草稿态')
    expect(text.v3).toBe('v2.1 完成验证并晋级，发布 v3（当前运行版本）')
    expect(text['v3.2']).toBe('v3.2 已完成隔离试跑，等待发布决策')
  })
})

describe('versionStepText 的草稿', () => {
  it('父版本找不到时只写派生', () => {
    const orphan = version('v0.1', { parent_version_id: idOf('gone') })
    const layout = layoutVersionLanes([orphan], null)
    expect(versionStepText(layout.nodes[0]!, new Map([[orphan.id, orphan]]))).toBe('v0.1 派生，进入草稿态')
  })
})

describe('recoverySourceVersion', () => {
  it('父版本是历史发布、基线是当前发布的草稿是恢复草稿', () => {
    const versions = equipment()
    day = 10
    const recovery = version('v3.3', { parent_version_id: idOf('v1'), base_release_id: idOf('v3') })
    const byId = new Map([...versions, recovery].map((node) => [node.id, node]))
    expect(recoverySourceVersion(recovery, byId)).toBe('v1')
  })

  it('普通分支、发布版、缺基线或父版本找不到时都不是', () => {
    const versions = equipment()
    const byId = new Map(versions.map((node) => [node.id, node]))
    const at = (label: string) => versions.find((node) => node.version_number === label)!
    // 普通分支：基线就是父发布版
    expect(recoverySourceVersion({ ...at('v3.1'), base_release_id: idOf('v3') }, byId)).toBeNull()
    // 没有基线
    expect(recoverySourceVersion(at('v3.1'), byId)).toBeNull()
    // 发布版本身
    expect(recoverySourceVersion({ ...at('v2'), base_release_id: idOf('v3') }, byId)).toBeNull()
    // 父版本是草稿
    expect(recoverySourceVersion(version('x', { parent_version_id: idOf('v3.1'), base_release_id: idOf('v3') }), byId)).toBeNull()
    // 父版本已删除
    expect(recoverySourceVersion(version('y', { parent_version_id: idOf('gone'), base_release_id: idOf('v3') }), byId)).toBeNull()
  })
})
