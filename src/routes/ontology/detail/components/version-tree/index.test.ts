import { describe, expect, it } from 'vitest'
import type { VersionNode } from '@/interfaces/ontology/model'
import {
  buildVersionForest,
  layoutVersionLanes,
  promotedTargets,
  versionGraphEdges,
  versionStage,
  versionStageLabel,
  versionStepText,
} from './index'

let day = 0

function version(id: string, overrides: Partial<VersionNode> = {}): VersionNode {
  day += 1
  return {
    id,
    version_number: id,
    version_label: '',
    description: '',
    parent_version_id: null,
    base_release_id: null,
    promoted_from_id: null,
    node_kind: 'draft',
    lifecycle_status: 'editing',
    revision: 1,
    snapshot_hash: '',
    hasSemanticLayer: false,
    semanticRevision: 0,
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
    version('v1.1', { parent_version_id: 'v1', lifecycle_status: 'superseded' }),
    version('v2', { node_kind: 'release', lifecycle_status: 'superseded', parent_version_id: 'v1', promoted_from_id: 'v1.1' }),
    version('v2.1', { parent_version_id: 'v2', lifecycle_status: 'superseded' }),
    version('v3', { node_kind: 'release', lifecycle_status: 'released', parent_version_id: 'v2', promoted_from_id: 'v2.1' }),
    version('v3.1', { parent_version_id: 'v3' }),
    version('v3.2', { parent_version_id: 'v3', lifecycle_status: 'trial_ready' }),
  ]
}

describe('versionStage', () => {
  it('按当前发布、发布版、已晋级分支、试跑、草稿区分', () => {
    const [v1, v11, , , v3, v31, v32] = equipment()
    expect(versionStage(v3!, 'v3')).toBe('current')
    expect(versionStage(v1!, 'v3')).toBe('release')
    expect(versionStage(v11!, 'v3')).toBe('merged')
    expect(versionStage(v32!, 'v3')).toBe('trial')
    expect(versionStage(v31!, 'v3')).toBe('draft')
  })

  it('已晋级分支的文字带出发布版号', () => {
    const targets = promotedTargets(equipment())
    expect(targets.get('v1.1')).toBe('v2')
    expect(versionStageLabel('merged', targets.get('v2.1'))).toBe('已发布为 v3')
    expect(versionStageLabel('merged', null)).toBe('已归档')
  })
})

describe('buildVersionForest', () => {
  it('发布版在主干，分支挂在 parent 下并按创建时间排序', () => {
    const forest = buildVersionForest(equipment(), 'v3')
    expect(forest.map((item) => item.node.id)).toEqual(['v1', 'v2', 'v3'])
    expect(forest[0]!.children.map((item) => item.node.id)).toEqual(['v1.1'])
    expect(forest[2]!.children.map((item) => item.node.id)).toEqual(['v3.1', 'v3.2'])
    expect(forest[2]!.stage).toBe('current')
  })

  it('parent 不存在或从未发布的首个草稿提到主干', () => {
    day = 0
    const forest = buildVersionForest([
      version('v0'),
      version('v0.1', { parent_version_id: 'v0' }),
      version('v0.2', { parent_version_id: 'gone' }),
    ], null)
    expect(forest.map((item) => item.node.id)).toEqual(['v0', 'v0.2'])
    expect(forest[0]!.children.map((item) => item.node.id)).toEqual(['v0.1'])
  })

  it('空版本列表得到空树', () => {
    expect(buildVersionForest([], null)).toEqual([])
  })
})

describe('versionGraphEdges', () => {
  it('发布版之间是主干，派生是分支，晋级是合入', () => {
    const edges = versionGraphEdges(equipment())
    const kinds = Object.fromEntries(edges.map((edge) => [`${edge.source}->${edge.target}`, edge.kind]))
    expect(kinds['v1->v2']).toBe('main')
    expect(kinds['v1->v1.1']).toBe('branch')
    expect(kinds['v1.1->v2']).toBe('merge')
    expect(kinds['v3->v3.2']).toBe('branch')
    expect(edges).toHaveLength(8)
  })
})

describe('layoutVersionLanes', () => {
  it('发布版排成主干，每个版本独占一列，时间从左往右', () => {
    const layout = layoutVersionLanes(equipment(), 'v3', { colGap: 100, laneGap: 50 })
    const at = (id: string) => layout.nodes.find((item) => item.id === id)!
    expect(layout.nodes.map((item) => item.col)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(at('v3.2').position.x).toBe(600)
    for (const id of ['v1', 'v2', 'v3']) expect(at(id).position.y).toBe(0)
    expect(at('v3').tone).toBe('release')
    expect(at('v1').tone).toBe('superseded')
  })

  it('同一父版本的分支上下交替，分支上再派生的继续往外', () => {
    day = 0
    const layout = layoutVersionLanes([
      version('r1', { node_kind: 'release', lifecycle_status: 'released' }),
      version('a', { parent_version_id: 'r1' }),
      version('b', { parent_version_id: 'r1' }),
      version('c', { parent_version_id: 'r1' }),
      version('a1', { parent_version_id: 'a' }),
      version('b1', { parent_version_id: 'b' }),
      version('orphan'),
    ], 'r1', { laneGap: 10 })
    const lane = Object.fromEntries(layout.nodes.map((item) => [item.id, item.lane]))
    expect(lane).toEqual({ r1: 0, a: 1, b: -1, c: 2, a1: 2, b1: -2, orphan: 1 })
    // 正泳道在上方：y 轴朝下
    expect(layout.nodes.find((item) => item.id === 'a')!.position.y).toBe(-10)
  })

  it('空版本列表得到空布局', () => {
    expect(layoutVersionLanes([], null)).toEqual({ nodes: [], edges: [] })
  })
})

describe('versionStepText', () => {
  it('说清每个版本的来历', () => {
    const versions = equipment()
    const layout = layoutVersionLanes(versions, 'v3')
    const byId = new Map(versions.map((node) => [node.id, node]))
    const text = Object.fromEntries(layout.nodes.map((item) => [item.id, versionStepText(item, byId)]))
    expect(text.v1).toBe('v1 建立发布基线')
    expect(text['v1.1']).toBe('v1.1 从 v1 派生')
    expect(text.v3).toBe('v2.1 通过试跑，发布为 v3（当前发布）')
    expect(text['v3.2']).toBe('v3.2 完成试跑，等待发布')
  })
})
