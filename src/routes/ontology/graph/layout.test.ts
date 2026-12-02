import { describe, expect, it } from 'vitest'
import { applyLayout, circularLayout, dagreLayout, fillMissingPositions, forceLayout, GRID, gridLayout, LAYOUT_DIRECTIONS, type LayoutNode } from './layout'

const nodes: LayoutNode[] = [
  { id: 'a', width: 240, height: 120 },
  { id: 'b', width: 240, height: 160 },
  { id: 'c', width: 240, height: 120 },
  { id: 'd', width: 240, height: 120 },
]
const edges = [
  { source: 'a', target: 'b' },
  { source: 'b', target: 'c' },
  { source: 'a', target: 'd' },
  { source: 'a', target: 'a' },
]

function overlaps(positions: Record<string, { x: number; y: number }>, list: LayoutNode[]): boolean {
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i]
      const b = list[j]
      const pa = positions[a.id]
      const pb = positions[b.id]
      const separated = pa.x + a.width <= pb.x || pb.x + b.width <= pa.x || pa.y + a.height <= pb.y || pb.y + b.height <= pa.y
      if (!separated) return true
    }
  }
  return false
}

function snapped(positions: Record<string, { x: number; y: number }>): boolean {
  return Object.values(positions).every((point) => point.x % GRID === 0 && point.y % GRID === 0)
}

describe('dagreLayout', () => {
  it('TB 方向下游节点在上游下方，LR 方向在右侧', () => {
    const tb = dagreLayout(nodes, edges, { direction: 'TB' })
    expect(tb.b.y).toBeGreaterThan(tb.a.y)
    expect(tb.c.y).toBeGreaterThan(tb.b.y)
    const lr = dagreLayout(nodes, edges, { direction: 'LR' })
    expect(lr.b.x).toBeGreaterThan(lr.a.x)
    expect(overlaps(lr, nodes)).toBe(false)
    expect(snapped(lr)).toBe(true)
  })

  it('BT 方向下游节点在上游上方，RL 方向在左侧', () => {
    const bt = dagreLayout(nodes, edges, { direction: 'BT' })
    expect(bt.b.y).toBeLessThan(bt.a.y)
    expect(bt.c.y).toBeLessThan(bt.b.y)
    const rl = dagreLayout(nodes, edges, { direction: 'RL' })
    expect(rl.b.x).toBeLessThan(rl.a.x)
    expect(rl.c.x).toBeLessThan(rl.b.x)
    expect(overlaps(bt, nodes)).toBe(false)
    expect(overlaps(rl, nodes)).toBe(false)
    expect(snapped(rl)).toBe(true)
  })
})

describe('LAYOUT_DIRECTIONS', () => {
  it('照参考列出四个方向', () => {
    expect(LAYOUT_DIRECTIONS.map((item) => `${item.id}:${item.name}`)).toEqual(['TB:从上到下', 'BT:从下到上', 'LR:从左到右', 'RL:从右到左'])
  })
})

describe('gridLayout', () => {
  it('按 ⌈√n⌉ 列排列且不重叠', () => {
    const result = gridLayout(nodes)
    expect(result.a.y).toBe(result.b.y)
    expect(result.c.y).toBeGreaterThan(result.a.y)
    expect(result.c.x).toBe(result.a.x)
    expect(overlaps(result, nodes)).toBe(false)
  })
})

describe('circularLayout', () => {
  it('节点落在圆周上且互不重叠', () => {
    const many: LayoutNode[] = Array.from({ length: 10 }, (_, index) => ({ id: `n${index}`, width: 240, height: 120 }))
    const result = circularLayout(many)
    expect(Object.keys(result)).toHaveLength(10)
    expect(overlaps(result, many)).toBe(false)
  })

  it('空图与单节点', () => {
    expect(circularLayout([])).toEqual({})
    expect(Object.keys(circularLayout([nodes[0]]))).toEqual(['a'])
  })
})

describe('forceLayout', () => {
  it('结果可复现、坐标为正且不重叠', () => {
    const first = forceLayout(nodes, edges)
    const second = forceLayout(nodes, edges)
    expect(first).toEqual(second)
    expect(Object.values(first).every((point) => point.x >= 0 && point.y >= 0)).toBe(true)
    expect(overlaps(first, nodes)).toBe(false)
  })
})

describe('applyLayout', () => {
  it('按算法分派', () => {
    expect(applyLayout(nodes, edges, { algorithm: 'grid' })).toEqual(gridLayout(nodes))
    expect(applyLayout(nodes, edges, { algorithm: 'dagre', direction: 'LR' })).toEqual(dagreLayout(nodes, edges, { direction: 'LR' }))
  })
})

describe('fillMissingPositions', () => {
  it('全部缺失时整体布局', () => {
    const result = fillMissingPositions(nodes, edges, {})
    expect(Object.keys(result).sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('部分缺失时放到已有节点右侧，已有坐标不变', () => {
    const result = fillMissingPositions(nodes, edges, { a: { x: 0, y: 0 }, b: { x: 300, y: 0 } })
    expect(result.a).toEqual({ x: 0, y: 0 })
    expect(result.c.x).toBeGreaterThan(300 + 240)
    expect(result.d.y).toBeGreaterThan(result.c.y)
  })
})
