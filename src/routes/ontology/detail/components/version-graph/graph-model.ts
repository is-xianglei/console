import type { ElementDefinition } from 'cytoscape'
import type { VersionLaneLayout, VersionLaneNode } from '../version-tree'

// 版本演化图（cytoscape）的纯数据整形：元素定义、曲线控制点、小地图几何。不碰 DOM，便于单测。

/** 「当前」字样是一个不可交互的辅助节点，浮在当前发布版上方。 */
export const CURRENT_TAG_ID = '__current_tag__'

/** 「当前」字样中心到当前发布版圆心的距离。 */
const TAG_OFFSET = 26

/**
 * 配色方案：evolution = 总览卡片的三档（草稿 / 试跑 / 发布，发布版同色）；
 * versions = 历史版本弹窗的五档（当前发布 / 历史发布 / 草稿态 / 试跑态 / 已发布的分支）。
 */
export type VersionGraphScheme = 'evolution' | 'versions'

/** 节点在该方案下的色调键：小地图、图例和画布类名共用。 */
export function nodeTone(item: VersionLaneNode, scheme: VersionGraphScheme): string {
  return scheme === 'evolution' ? item.evolution : item.stage
}

export interface Point {
  x: number
  y: number
}

export interface CurveControls {
  distances: number[]
  weights: number[]
}

/** S 形曲线的水平拉伸量：两端都水平出入，横向距离越长弯得越缓。 */
function bendOf(source: Point, target: Point): number {
  const dx = target.x - source.x
  return Math.max(Math.abs(dx) * 0.5, 24) * (Math.sign(dx) || 1)
}

/**
 * 把「水平出、水平进」的 S 形曲线换算成 unbundled-bezier 的控制点。
 * cytoscape 用相对源→目标连线的垂距（法向量 (-dy, dx)/L 为正）和沿线权重描述控制点，
 * 两个控制点之间以中点相接，拼成一条平滑的 S。同一水平线上的两个版本直接走直线。
 */
export function sCurveControls(source: Point, target: Point): CurveControls {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const length = Math.hypot(dx, dy)
  if (length === 0 || dy === 0) return { distances: [0], weights: [0.5] }
  const bend = bendOf(source, target)
  const controls = [{ x: source.x + bend, y: source.y }, { x: target.x - bend, y: target.y }]
  const nx = -dy / length
  const ny = dx / length
  return {
    distances: controls.map((point) => (point.x - source.x) * nx + (point.y - source.y) * ny),
    weights: controls.map((point) => ((point.x - source.x) * dx + (point.y - source.y) * dy) / (length * length)),
  }
}

/** 小地图里的同一条曲线（SVG 三次贝塞尔），形状与画布一致。 */
export function curvePath(source: Point, target: Point): string {
  if (source.y === target.y) return `M ${source.x} ${source.y} L ${target.x} ${target.y}`
  const bend = bendOf(source, target)
  return `M ${source.x} ${source.y} C ${source.x + bend} ${source.y}, ${target.x - bend} ${target.y}, ${target.x} ${target.y}`
}

/**
 * 节点类名：versions 方案是 stage-<五档>；evolution 方案是 evo-<三档>，当前发布另加 current（只多一个「当前」字样和稍深的填充）。
 * 连线类名：versions 方案按目标版本着色（to-<五档>）；evolution 方案只按主干 / 分支 / 晋级区分（照参考）。
 */
export function buildElements(layout: VersionLaneLayout, scheme: VersionGraphScheme = 'versions'): ElementDefinition[] {
  const positions = new Map(layout.nodes.map((item) => [item.id, item.position]))
  const stages = new Map(layout.nodes.map((item) => [item.id, item.stage]))
  const elements: ElementDefinition[] = layout.nodes.map((item) => ({
    group: 'nodes',
    data: { id: String(item.id), label: item.node.version_number },
    position: { ...item.position },
    classes: scheme === 'evolution'
      ? `evo-${item.evolution}${item.stage === 'current' ? ' current' : ''}`
      : `stage-${item.stage}`,
  }))
  const current = layout.nodes.find((item) => item.stage === 'current')
  if (current) {
    elements.push({
      group: 'nodes',
      data: { id: CURRENT_TAG_ID, label: '当前' },
      position: { x: current.position.x, y: current.position.y - TAG_OFFSET },
      classes: 'tag',
      selectable: false,
      grabbable: false,
    })
  }
  for (const edge of layout.edges) {
    const source = positions.get(edge.source)
    const target = positions.get(edge.target)
    if (!source || !target) continue
    const { distances, weights } = sCurveControls(source, target)
    elements.push({
      group: 'edges',
      data: { id: edge.id, source: String(edge.source), target: String(edge.target), cpd: distances, cpw: weights },
      classes: scheme === 'evolution' ? edge.kind : `${edge.kind} to-${stages.get(edge.target)}`,
    })
  }
  return elements
}

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

/** 全部版本的外接框，四周留出版本号与光圈的位置。用于小地图的 viewBox。 */
export function layoutBounds(layout: VersionLaneLayout, padding = 32): Bounds {
  if (!layout.nodes.length) return { x: 0, y: 0, width: 1, height: 1 }
  const xs = layout.nodes.map((item) => item.position.x)
  const ys = layout.nodes.map((item) => item.position.y)
  const x = Math.min(...xs) - padding
  const y = Math.min(...ys) - padding
  return { x, y, width: Math.max(...xs) + padding - x, height: Math.max(...ys) + padding - y }
}

/**
 * 小地图（viewBox 等比缩放、居中留白）上的点击位置换算成画布坐标。
 * rect 是小地图元素在屏幕上的位置与尺寸。
 */
export function minimapPoint(bounds: Bounds, rect: Bounds, clientX: number, clientY: number): Point {
  const scale = Math.min(rect.width / bounds.width, rect.height / bounds.height) || 1
  const offsetX = (rect.width - bounds.width * scale) / 2
  const offsetY = (rect.height - bounds.height * scale) / 2
  return {
    x: bounds.x + (clientX - rect.x - offsetX) / scale,
    y: bounds.y + (clientY - rect.y - offsetY) / scale,
  }
}
