import { describe, expect, it } from 'vitest'
import { MAX_SCALE, MIN_SCALE, clampScale, fitTransform, wheelScale, zoomTransform } from './viewport'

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

  it('极大图允许低于 5%，仍完整放入视口并保留四周留白', () => {
    const viewport = { width: 100, height: 80 }
    const content = { width: 100000, height: 100000 }
    const view = fitTransform(viewport, content)!
    expect(view.scale).toBeLessThan(MIN_SCALE)
    expect(view.x).toBeGreaterThanOrEqual(16)
    expect(view.y).toBeGreaterThanOrEqual(16)
    expect(view.x + content.width * view.scale).toBeLessThanOrEqual(viewport.width - 16)
    expect(view.y + content.height * view.scale).toBeLessThanOrEqual(viewport.height - 16)
  })

  it('宽图和高图都按更受限的方向适配，不裁切', () => {
    const viewport = { width: 600, height: 300 }
    for (const content of [{ width: 90000, height: 100 }, { width: 100, height: 90000 }]) {
      const view = fitTransform(viewport, content)!
      expect(content.width * view.scale).toBeLessThanOrEqual(viewport.width - 32)
      expect(content.height * view.scale).toBeLessThanOrEqual(viewport.height - 32)
      expect(view.scale).toBeLessThan(MIN_SCALE)
    }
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

  it('超大图手动缩放以完整适配倍率为下限，缩放不会突然跳到 5%', () => {
    const fit = fitTransform({ width: 600, height: 300 }, { width: 90000, height: 90000 })!
    const point = { x: 300, y: 150 }
    const zoomed = zoomTransform(fit, fit.scale * 1.2, point, fit.scale)
    expect(zoomed.scale).toBeCloseTo(fit.scale * 1.2)
    expect(zoomed.scale).toBeLessThan(MIN_SCALE)
    expect(zoomTransform(zoomed, 0, point, fit.scale).scale).toBe(fit.scale)
    expect(zoomTransform(zoomed, 10, point, fit.scale).scale).toBe(MAX_SCALE)
  })
})

describe('wheelScale', () => {
  it('向上滚放大、向下滚缩小，不滚不变', () => {
    expect(wheelScale(1, -100)).toBeGreaterThan(1)
    expect(wheelScale(1, 100)).toBeLessThan(1)
    expect(wheelScale(1.5, 0)).toBe(1.5)
  })
})
