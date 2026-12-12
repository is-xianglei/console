import { describe, expect, it } from 'vitest'
import type { VersionNode } from '@/interfaces/ontology/model'
import { layoutVersionLanes } from '../version-tree'
import { CURRENT_TAG_ID, buildElements, curvePath, layoutBounds, minimapPoint, nodeTone, sCurveControls } from './graph-model'
import { mixColor } from './graph-style'

function version(id: number, label: string, day: number, overrides: Partial<VersionNode> = {}): VersionNode {
  return {
    id,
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

/** 按 cytoscape 的规则把垂距/权重还原成控制点：P = S + w·(T−S) + d·(−dy, dx)/L。 */
function controlPoint(source: { x: number; y: number }, target: { x: number; y: number }, distance: number, weight: number) {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const length = Math.hypot(dx, dy)
  return { x: source.x + weight * dx - (dy / length) * distance, y: source.y + weight * dy + (dx / length) * distance }
}

describe('sCurveControls', () => {
  it('两个控制点分别与起点、终点等高，曲线水平出入', () => {
    const source = { x: 0, y: 0 }
    const target = { x: 88, y: -54 }
    const { distances, weights } = sCurveControls(source, target)
    const [first, second] = distances.map((distance, index) => controlPoint(source, target, distance, weights[index]))
    expect(first.y).toBeCloseTo(0, 2)
    expect(first.x).toBeCloseTo(44, 2)
    expect(second.y).toBeCloseTo(-54, 2)
    expect(second.x).toBeCloseTo(44, 2)
  })

  it('同一水平线上走直线', () => {
    expect(sCurveControls({ x: 0, y: 0 }, { x: 176, y: 0 })).toEqual({ distances: [0], weights: [0.5] })
    expect(curvePath({ x: 0, y: 0 }, { x: 176, y: 0 })).toBe('M 0 0 L 176 0')
  })
})

describe('buildElements', () => {
  const versions = [
    version(1, 'v1', 1, { node_kind: 'release', lifecycle_status: 'released' }),
    version(11, 'v1.1', 2, { parent_version_id: 1 }),
    version(12, 'v1.2', 3, { parent_version_id: 1, lifecycle_status: 'trial_ready' }),
  ]

  it('历史版本弹窗按五档打类名，分支边按目标版本着色，当前发布上方加「当前」字样', () => {
    const elements = buildElements(layoutVersionLanes(versions, 1), 'versions')
    // cytoscape 的元素 id 是字符串：版本 ID 转成字符串
    const byId = Object.fromEntries(elements.map((item) => [item.data.id, item]))
    expect(byId['1'].classes).toBe('stage-current')
    expect(byId['11'].classes).toBe('stage-draft')
    expect(byId['12'].classes).toBe('stage-trial')
    expect(byId[CURRENT_TAG_ID].position).toEqual({ x: 0, y: -26 })
    expect(byId['branch:1->12'].classes).toBe('branch to-trial')
  })

  it('总览按三档打类名：发布版同档，当前发布另加 current；连线只分种类', () => {
    const withMerged = [
      ...versions,
      version(2, 'v2', 4, { node_kind: 'release', lifecycle_status: 'released', parent_version_id: 1, promoted_from_id: 12 }),
    ]
    const layout = layoutVersionLanes(withMerged.map((node) => (node.id === 12 ? { ...node, lifecycle_status: 'superseded' as const } : node)), 2)
    const elements = buildElements(layout, 'evolution')
    const byId = Object.fromEntries(elements.map((item) => [item.data.id, item]))
    expect(byId['1'].classes).toBe('evo-release')
    expect(byId['2'].classes).toBe('evo-release current')
    expect(byId['11'].classes).toBe('evo-draft')
    expect(byId['12'].classes).toBe('evo-trial')
    expect(byId['branch:1->12'].classes).toBe('branch')
    expect(byId['merge:12->2'].classes).toBe('merge')
    const at = (id: number) => layout.nodes.find((item) => item.id === id)!
    expect(nodeTone(at(12), 'evolution')).toBe('trial')
    expect(nodeTone(at(12), 'versions')).toBe('merged')
    expect(nodeTone(at(1), 'versions')).toBe('release')
  })

  it('没有当前发布时不加字样', () => {
    const elements = buildElements(layoutVersionLanes(versions, null))
    expect(elements.some((item) => item.data.id === CURRENT_TAG_ID)).toBe(false)
  })

  it('外接框包住全部节点并留边', () => {
    const box = layoutBounds(layoutVersionLanes(versions, 1), 10)
    expect(box).toEqual({ x: -10, y: -64, width: 196, height: 128 })
  })
})

describe('minimapPoint', () => {
  it('等比缩放、居中留白后换算回画布坐标', () => {
    // 画布 200×100，小地图 100×100：缩放 0.5，上下各留 25
    const bounds = { x: -50, y: -20, width: 200, height: 100 }
    const rect = { x: 10, y: 10, width: 100, height: 100 }
    expect(minimapPoint(bounds, rect, 10, 35)).toEqual({ x: -50, y: -20 })
    expect(minimapPoint(bounds, rect, 60, 60)).toEqual({ x: 50, y: 30 })
    expect(minimapPoint(bounds, rect, 110, 85)).toEqual({ x: 150, y: 80 })
  })
})

describe('mixColor', () => {
  it('按权重混色，解析不了时原样返回', () => {
    expect(mixColor('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mixColor('#fff', '#000', 1)).toBe('#ffffff')
    expect(mixColor('oklch(0.5 0.1 200)', '#fff', 0.5)).toBe('oklch(0.5 0.1 200)')
  })
})
