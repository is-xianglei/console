// 关系边的纯几何：平行边错开、端点换侧、路径与标签位置。
// 只做渲染层派生，不回写模型；搬自 OpenOntology 的 routeEdgeHandles / MultiConnectionEdge。

export type HandleSide = 'top' | 'right' | 'bottom' | 'left'

export interface XY {
  x: number
  y: number
}

/** 计算端点所需的最小节点信息（xyflow 节点满足这个形状）。 */
export interface NodeBox {
  id: string
  position: XY
  width?: number
  height?: number
  measured?: { width?: number; height?: number }
}

/** 参与错开/换侧的最小边信息。 */
export interface EdgeEnds {
  id: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

/** 节点尚未测量时的兜底尺寸，与对象节点卡的固定宽度一致。 */
export const FALLBACK_NODE_WIDTH = 240
export const FALLBACK_NODE_HEIGHT = 140

/** 同一对节点之间相邻平行边顶点的间距（px）。 */
export const PARALLEL_SPACING = 42

function nodeCenter(node: NodeBox): XY {
  const width = node.measured?.width ?? node.width ?? FALLBACK_NODE_WIDTH
  const height = node.measured?.height ?? node.height ?? FALLBACK_NODE_HEIGHT
  return { x: node.position.x + width / 2, y: node.position.y + height / 2 }
}

/**
 * 按两节点中心连线的主导轴选侧：水平占优连左右，垂直占优连上下。
 * 自环固定「右出左进」，与 edgePath 的自环画法一致。
 */
export function edgeHandleSides(source: NodeBox, target: NodeBox): [HandleSide, HandleSide] {
  if (source.id === target.id) return ['right', 'left']
  const from = nodeCenter(source)
  const to = nodeCenter(target)
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right']
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom']
}

/**
 * 按节点实时位置为每条边重选锚点，拖动节点时端点自动换到更合适的一侧。
 * 传入 cache 时，锚点没变的边复用上一次的对象，避免拖动时整图边重渲染。
 */
export function routeEdgeHandles<E extends EdgeEnds>(edges: E[], nodes: NodeBox[], cache?: WeakMap<E, E>): E[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return edges.map((edge) => {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) return edge
    const [sourceSide, targetSide] = edgeHandleSides(source, target)
    const sourceHandle = `source-${sourceSide}`
    const targetHandle = `target-${targetSide}`
    const previous = cache?.get(edge)
    if (previous && previous.sourceHandle === sourceHandle && previous.targetHandle === targetHandle) return previous
    const routed = { ...edge, sourceHandle, targetHandle }
    cache?.set(edge, routed)
    return routed
  })
}

/**
 * 同一对节点之间的多条边以 0 为中心对称展开（1 条 → 0；2 条 → ±½ 间距；3 条 → -1/0/1）。
 * A→B 与 B→A 归为同组；反向边的法线方向相反，翻转符号保证同组分列两侧不叠。
 */
export function parallelOffsets(edges: EdgeEnds[], spacing = PARALLEL_SPACING): Map<string, number> {
  const groups = new Map<string, EdgeEnds[]>()
  for (const edge of edges) {
    const key = [edge.source, edge.target].sort().join('::')
    const group = groups.get(key)
    if (group) group.push(edge)
    else groups.set(key, [edge])
  }
  const offsets = new Map<string, number>()
  for (const [key, group] of groups) {
    const first = key.split('::')[0]
    const count = group.length
    group.forEach((edge, index) => {
      const signed = (index - (count - 1) / 2) * spacing
      // 自环没有方向之分，直接用有符号偏移做水平错位
      const flip = edge.source !== edge.target && edge.source !== first
      const value = flip ? -signed : signed
      // 归一 -0，避免测试与比较时出现 Object.is(-0, 0) 的差异
      offsets.set(edge.id, value === 0 ? 0 : value)
    })
  }
  return offsets
}

const SIDE_VECTOR: Record<HandleSide, XY> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
}

export interface EdgePathInput {
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  sourcePosition: HandleSide
  targetPosition: HandleSide
  /** 平行边偏移（px，有符号）：曲线顶点沿两端连线法线偏出这么远。 */
  offset: number
  selfLoop: boolean
}

export interface EdgePathResult {
  path: string
  labelX: number
  labelY: number
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * 三次贝塞尔：控制点先沿锚点朝向伸出（与 xyflow 默认贝塞尔同观感），再整体沿法线平移。
 * 三次曲线在 t=0.5 处只走到控制点平移量的 3/4，所以平移 offset/0.75，顶点与标签恰好落在 offset 处。
 */
export function edgePath(input: EdgePathInput): EdgePathResult {
  const { sourceX, sourceY, targetX, targetY, offset } = input
  if (input.selfLoop) {
    const height = 66 + Math.abs(offset) * 0.6
    const path = `M ${round(sourceX)},${round(sourceY)} C ${round(sourceX + 40 + offset)},${round(sourceY - height)} ${round(targetX - 40 + offset)},${round(targetY - height)} ${round(targetX)},${round(targetY)}`
    return { path, labelX: round((sourceX + targetX) / 2 + offset), labelY: round(Math.min(sourceY, targetY) - height * 0.75) }
  }
  const dx = targetX - sourceX
  const dy = targetY - sourceY
  const distance = Math.hypot(dx, dy) || 1
  const reach = Math.min(Math.max(distance * 0.35, 30), 160)
  const sourceVector = SIDE_VECTOR[input.sourcePosition]
  const targetVector = SIDE_VECTOR[input.targetPosition]
  const normal = { x: -dy / distance, y: dx / distance }
  const shift = offset / 0.75
  const c1 = { x: sourceX + sourceVector.x * reach + normal.x * shift, y: sourceY + sourceVector.y * reach + normal.y * shift }
  const c2 = { x: targetX + targetVector.x * reach + normal.x * shift, y: targetY + targetVector.y * reach + normal.y * shift }
  const path = `M ${round(sourceX)},${round(sourceY)} C ${round(c1.x)},${round(c1.y)} ${round(c2.x)},${round(c2.y)} ${round(targetX)},${round(targetY)}`
  // B(0.5) = (P0 + 3·C1 + 3·C2 + P3) / 8
  const labelX = (sourceX + 3 * c1.x + 3 * c2.x + targetX) / 8
  const labelY = (sourceY + 3 * c1.y + 3 * c2.y + targetY) / 8
  return { path, labelX: round(labelX), labelY: round(labelY) }
}
