// 图片预览的平移缩放（照参考 components/InteractiveViewport）：
// 初始与复位完整适配到视口、最大不放大；滚轮缩放锚定在指针处。
// 通常缩放范围为 5%～400%；超大图允许缩到完整适配所需的更小倍率。

export interface ViewTransform {
  scale: number
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export const MIN_SCALE = 0.05
export const MAX_SCALE = 4
/** 按钮和键盘每次缩放的倍率。 */
export const ZOOM_STEP = 1.2
const FIT_PADDING = 32
const WHEEL_SENSITIVITY = 0.0015

export function clampScale(scale: number, minimum = MIN_SCALE): number {
  return Math.min(MAX_SCALE, Math.max(minimum, scale))
}

/** 适应窗口：整张图放进视口（四周留白），比视口小的图不放大，居中。尺寸未知时返回 null。 */
export function fitTransform(viewport: Size, content: Size, padding = FIT_PADDING): ViewTransform | null {
  if (viewport.width <= 0 || viewport.height <= 0 || content.width <= 0 || content.height <= 0) return null
  const scale = Math.min(
    Math.max(1, viewport.width - padding) / content.width,
    Math.max(1, viewport.height - padding) / content.height,
    1,
  )
  return {
    scale,
    x: (viewport.width - content.width * scale) / 2,
    y: (viewport.height - content.height * scale) / 2,
  }
}

/** 以视口内某一点为锚缩放：锚点下的图像位置保持不动。 */
export function zoomTransform(view: ViewTransform, nextScale: number, point: { x: number; y: number }, minimum = MIN_SCALE): ViewTransform {
  const scale = clampScale(nextScale, minimum)
  const contentX = (point.x - view.x) / view.scale
  const contentY = (point.y - view.y) / view.scale
  return { scale, x: point.x - contentX * scale, y: point.y - contentY * scale }
}

/** 滚轮一格对应的目标倍率：向下滚缩小，向上滚放大。 */
export function wheelScale(scale: number, deltaY: number): number {
  return scale * Math.exp(-deltaY * WHEEL_SENSITIVITY)
}
