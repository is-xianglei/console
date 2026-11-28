import { describe, expect, it } from 'vitest'
import { edgeHandleSides, edgePath, parallelOffsets, routeEdgeHandles, type NodeBox } from './edges'

function box(id: string, x: number, y: number): NodeBox {
  return { id, position: { x, y }, measured: { width: 200, height: 100 } }
}

describe('edgeHandleSides', () => {
  it('水平占优时连左右，方向随相对位置翻转', () => {
    expect(edgeHandleSides(box('a', 0, 0), box('b', 400, 50))).toEqual(['right', 'left'])
    expect(edgeHandleSides(box('a', 400, 0), box('b', 0, 50))).toEqual(['left', 'right'])
  })

  it('垂直占优时连上下', () => {
    expect(edgeHandleSides(box('a', 0, 0), box('b', 50, 400))).toEqual(['bottom', 'top'])
    expect(edgeHandleSides(box('a', 0, 400), box('b', 50, 0))).toEqual(['top', 'bottom'])
  })

  it('自环固定右出左进', () => {
    const node = box('a', 0, 0)
    expect(edgeHandleSides(node, node)).toEqual(['right', 'left'])
  })

  it('没有测量尺寸时用兜底尺寸估算中心', () => {
    const a: NodeBox = { id: 'a', position: { x: 0, y: 0 } }
    const b: NodeBox = { id: 'b', position: { x: 0, y: 500 } }
    expect(edgeHandleSides(a, b)).toEqual(['bottom', 'top'])
  })
})

describe('routeEdgeHandles', () => {
  const edges = [{ id: 'e1', source: 'a', target: 'b' }]

  it('写入 handle id，缺端点的边原样返回', () => {
    const routed = routeEdgeHandles([...edges, { id: 'e2', source: 'a', target: 'x' }], [box('a', 0, 0), box('b', 500, 0)])
    expect(routed[0]).toMatchObject({ sourceHandle: 'source-right', targetHandle: 'target-left' })
    expect(routed[1]).toEqual({ id: 'e2', source: 'a', target: 'x' })
  })

  it('锚点不变时复用缓存对象，换侧后生成新对象', () => {
    const cache = new WeakMap()
    const first = routeEdgeHandles(edges, [box('a', 0, 0), box('b', 500, 0)], cache)
    const same = routeEdgeHandles(edges, [box('a', 10, 0), box('b', 520, 30)], cache)
    expect(same[0]).toBe(first[0])
    const moved = routeEdgeHandles(edges, [box('a', 0, 0), box('b', 0, 600)], cache)
    expect(moved[0]).not.toBe(first[0])
    expect(moved[0]).toMatchObject({ sourceHandle: 'source-bottom', targetHandle: 'target-top' })
  })
})

describe('parallelOffsets', () => {
  it('单条边偏移为 0', () => {
    expect(parallelOffsets([{ id: 'e1', source: 'a', target: 'b' }]).get('e1')).toBe(0)
  })

  it('同一对节点的边对称展开，反向边翻转符号', () => {
    const offsets = parallelOffsets([
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'a' },
    ], 40)
    expect(offsets.get('e1')).toBe(-20)
    // 反向边法线相反，翻转后与 e1 落在两侧
    expect(offsets.get('e2')).toBe(-20)
    const three = parallelOffsets([
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'a', target: 'b' },
      { id: 'e3', source: 'a', target: 'b' },
    ], 40)
    expect([three.get('e1'), three.get('e2'), three.get('e3')]).toEqual([-40, 0, 40])
  })

  it('不同节点对互不影响', () => {
    const offsets = parallelOffsets([
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'a', target: 'c' },
    ])
    expect(offsets.get('e1')).toBe(0)
    expect(offsets.get('e2')).toBe(0)
  })
})

describe('edgePath', () => {
  const base = { sourceX: 0, sourceY: 0, targetX: 300, targetY: 0, sourcePosition: 'right', targetPosition: 'left', selfLoop: false } as const

  it('无偏移时标签在两端中点', () => {
    const result = edgePath({ ...base, offset: 0 })
    expect(result.path.startsWith('M 0,0 C')).toBe(true)
    expect(result.labelX).toBe(150)
    expect(result.labelY).toBe(0)
  })

  it('偏移量让顶点沿法线偏出相同距离', () => {
    const result = edgePath({ ...base, offset: 30 })
    expect(result.labelX).toBe(150)
    expect(result.labelY).toBeCloseTo(30, 5)
  })

  it('自环画在节点上方', () => {
    const result = edgePath({ ...base, targetX: -200, targetY: 0, selfLoop: true, offset: 0 })
    expect(result.labelY).toBeLessThan(0)
  })
})
