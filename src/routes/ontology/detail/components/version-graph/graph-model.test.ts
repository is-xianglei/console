import { describe, expect, it } from 'vitest'
import type { VersionNode } from '@/interfaces/ontology/model'
import { layoutVersionLanes } from '../version-tree'
import { CURRENT_TAG_ID, buildElements, curvePath, layoutBounds, sCurveControls } from './graph-model'
import { mixColor } from './graph-style'

function version(id: string, day: number, overrides: Partial<VersionNode> = {}): VersionNode {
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
    version('v1', 1, { node_kind: 'release', lifecycle_status: 'released' }),
    version('v1.1', 2, { parent_version_id: 'v1' }),
    version('v1.2', 3, { parent_version_id: 'v1', lifecycle_status: 'trial_ready' }),
  ]

  it('节点按阶段打类名，当前发布上方加「当前」字样', () => {
    const elements = buildElements(layoutVersionLanes(versions, 'v1'))
    const byId = Object.fromEntries(elements.map((item) => [item.data.id, item]))
    expect(byId.v1.classes).toBe('stage-current')
    expect(byId['v1.1'].classes).toBe('stage-draft')
    expect(byId['v1.2'].classes).toBe('stage-trial')
    expect(byId[CURRENT_TAG_ID].position).toEqual({ x: 0, y: -26 })
    expect(byId['branch:v1->v1.2'].classes).toBe('branch to-trial')
  })

  it('没有当前发布时不加字样', () => {
    const elements = buildElements(layoutVersionLanes(versions, null))
    expect(elements.some((item) => item.data.id === CURRENT_TAG_ID)).toBe(false)
  })

  it('外接框包住全部节点并留边', () => {
    const box = layoutBounds(layoutVersionLanes(versions, 'v1'), 10)
    expect(box).toEqual({ x: -10, y: -64, width: 196, height: 128 })
  })
})

describe('mixColor', () => {
  it('按权重混色，解析不了时原样返回', () => {
    expect(mixColor('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mixColor('#fff', '#000', 1)).toBe('#ffffff')
    expect(mixColor('oklch(0.5 0.1 200)', '#fff', 0.5)).toBe('oklch(0.5 0.1 200)')
  })
})
