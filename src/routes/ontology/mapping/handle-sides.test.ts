import { describe, expect, it } from 'vitest'
import { FALLBACK_NODE_WIDTH, computeHandleSides, type SideNode } from './handle-sides'

function node(id: string, type: string, x: number, width = FALLBACK_NODE_WIDTH): SideNode {
  return { id, type, position: { x, y: 0 }, width }
}

describe('computeHandleSides', () => {
  it('没有连线时用默认朝向：数据集在右，其余在左', () => {
    const sides = computeHandleSides([node('dataset:a', 'dataset', 0), node('object:a', 'object', 400)], [])
    expect(sides.get('dataset:a')).toBe('right')
    expect(sides.get('object:a')).toBe('left')
  })

  it('数据集拖到对象右边时，两端端口都换到短边一侧', () => {
    const nodes = [node('object:a', 'object', 0), node('dataset:a', 'dataset', 600)]
    const sides = computeHandleSides(nodes, [{ source: 'dataset:a', target: 'object:a' }])
    expect(sides.get('dataset:a')).toBe('left')
    expect(sides.get('object:a')).toBe('right')
  })

  it('多个对端方向抵消时保持默认', () => {
    const nodes = [
      node('dataset:a', 'dataset', 500),
      node('object:left', 'object', 0),
      node('object:right', 'object', 1000),
    ]
    const sides = computeHandleSides(nodes, [
      { source: 'dataset:a', target: 'object:left' },
      { source: 'dataset:a', target: 'object:right' },
    ])
    expect(sides.get('dataset:a')).toBe('right')
  })

  it('连线指向不存在的节点时忽略', () => {
    const sides = computeHandleSides([node('dataset:a', 'dataset', 0)], [{ source: 'dataset:a', target: 'object:missing' }])
    expect(sides.get('dataset:a')).toBe('right')
  })

  it('两节点中心重合时不投票', () => {
    const nodes = [node('dataset:a', 'dataset', 0), node('object:a', 'object', 0)]
    const sides = computeHandleSides(nodes, [{ source: 'dataset:a', target: 'object:a' }])
    expect(sides.get('dataset:a')).toBe('right')
    expect(sides.get('object:a')).toBe('left')
  })
})
