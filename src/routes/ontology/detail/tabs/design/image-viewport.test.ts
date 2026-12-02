import { describe, expect, it } from 'vitest'
import { MAX_SCALE, MIN_SCALE, clampScale, fitTransform, wheelScale, zoomTransform } from './image-viewport'

describe('fitTransform', () => {
  it('大图缩到视口内（四周留白）并居中', () => {
    const view = fitTransform({ width: 1032, height: 532 }, { width: 2000, height: 1000 })
    expect(view?.scale).toBe(0.5)
    expect(view?.x).toBe(16)
    expect(view?.y).toBe(16)
  })

  it('小图不放大，只居中', () => {
    expect(fitTransform({ width: 800, height: 600 }, { width: 200, height: 100 })).toEqual({ scale: 1, x: 300, y: 250 })
  })

  it('尺寸未知时不给结果', () => {
    expect(fitTransform({ width: 0, height: 600 }, { width: 200, height: 100 })).toBeNull()
    expect(fitTransform({ width: 800, height: 600 }, { width: 0, height: 100 })).toBeNull()
  })

  it('极大的图也不低于最小倍率', () => {
    expect(fitTransform({ width: 100, height: 100 }, { width: 100000, height: 100000 })?.scale).toBe(MIN_SCALE)
  })
})

describe('zoomTransform', () => {
  it('锚点下的图像位置保持不动', () => {
    const before = { scale: 1, x: 10, y: 20 }
    const point = { x: 110, y: 70 }
    const after = zoomTransform(before, 2, point)
    expect(after.scale).toBe(2)
    // 锚点对应的图像坐标缩放前后一致
    expect((point.x - after.x) / after.scale).toBeCloseTo((point.x - before.x) / before.scale)
    expect((point.y - after.y) / after.scale).toBeCloseTo((point.y - before.y) / before.scale)
  })

  it('倍率夹在 5%～400%', () => {
    expect(zoomTransform({ scale: 1, x: 0, y: 0 }, 10, { x: 0, y: 0 }).scale).toBe(MAX_SCALE)
    expect(clampScale(0.001)).toBe(MIN_SCALE)
  })
})

describe('wheelScale', () => {
  it('向上滚放大、向下滚缩小，不滚不变', () => {
    expect(wheelScale(1, -100)).toBeGreaterThan(1)
    expect(wheelScale(1, 100)).toBeLessThan(1)
    expect(wheelScale(1.5, 0)).toBe(1.5)
  })
})
