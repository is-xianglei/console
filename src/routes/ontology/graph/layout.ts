// 自动布局：dagre 分层 / 网格 / 环形 / 力导向。输入节点尺寸与边，输出左上角坐标。
// 搬自 OpenOntology utils/layoutAlgorithms.ts，改为只处理坐标，不碰节点对象本身。

import dagre from '@dagrejs/dagre'
import type { XY } from './edges'

export type LayoutAlgorithm = 'dagre' | 'grid' | 'circular' | 'force'
/** 分层方向，照参考 LAYOUT_DIRECTIONS：从上到下 / 从下到上 / 从左到右 / 从右到左。 */
export type LayoutDirection = 'TB' | 'BT' | 'LR' | 'RL'

/** 布局算法，照参考 LAYOUT_ALGORITHMS 的名称（说明文字按「少副文字」不搬）。 */
export const LAYOUT_ALGORITHMS: Array<{ id: LayoutAlgorithm; name: string }> = [
  { id: 'dagre', name: '层次布局' },
  { id: 'grid', name: '网格布局' },
  { id: 'circular', name: '圆形布局' },
  { id: 'force', name: '力导向布局' },
]

export const LAYOUT_DIRECTIONS: Array<{ id: LayoutDirection; name: string }> = [
  { id: 'TB', name: '从上到下' },
  { id: 'BT', name: '从下到上' },
  { id: 'LR', name: '从左到右' },
  { id: 'RL', name: '从右到左' },
]

export interface LayoutNode {
  id: string
  width: number
  height: number
}

export interface LayoutEdge {
  source: string
  target: string
}

export interface LayoutOptions {
  algorithm: LayoutAlgorithm
  direction?: LayoutDirection
  /** 同层节点间距（边到边）。 */
  nodeSpacing?: number
  /** 相邻层间距（边到边）。 */
  rankSpacing?: number
}

export type LayoutPositions = Record<string, XY>

const NODE_SPACING = 80
const RANK_SPACING = 140
/** 布局结果统一吸附到画布网格，与拖动吸附一致。 */
export const GRID = 12

function snap(value: number): number {
  return Math.round(value / GRID) * GRID
}

function snapAll(positions: LayoutPositions): LayoutPositions {
  const result: LayoutPositions = {}
  for (const [id, point] of Object.entries(positions)) result[id] = { x: snap(point.x), y: snap(point.y) }
  return result
}

export function dagreLayout(nodes: LayoutNode[], edges: LayoutEdge[], options: Omit<LayoutOptions, 'algorithm'> = {}): LayoutPositions {
  const graph = new dagre.graphlib.Graph({ multigraph: true }).setDefaultEdgeLabel(() => ({}))
  graph.setGraph({
    rankdir: options.direction ?? 'TB',
    nodesep: options.nodeSpacing ?? NODE_SPACING,
    ranksep: options.rankSpacing ?? RANK_SPACING,
    marginx: 40,
    marginy: 40,
  })
  for (const node of nodes) graph.setNode(node.id, { width: node.width, height: node.height })
  edges.forEach((edge, index) => {
    // 自环对分层没有意义，还会让 dagre 多插一个虚拟节点
    if (edge.source === edge.target) return
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) graph.setEdge(edge.source, edge.target, {}, `e${index}`)
  })
  dagre.layout(graph)
  const result: LayoutPositions = {}
  for (const node of nodes) {
    const laid = graph.node(node.id)
    result[node.id] = laid ? { x: laid.x - node.width / 2, y: laid.y - node.height / 2 } : { x: 0, y: 0 }
  }
  return snapAll(result)
}

/** 网格：按输入顺序逐行排列，列数取 ⌈√n⌉；行高取该行最高节点。 */
export function gridLayout(nodes: LayoutNode[], options: Omit<LayoutOptions, 'algorithm'> = {}): LayoutPositions {
  const spacing = options.nodeSpacing ?? NODE_SPACING
  const columns = Math.max(1, Math.ceil(Math.sqrt(nodes.length)))
  const cellWidth = Math.max(0, ...nodes.map((node) => node.width)) + spacing
  const result: LayoutPositions = {}
  let y = 40
  for (let start = 0; start < nodes.length; start += columns) {
    const row = nodes.slice(start, start + columns)
    row.forEach((node, column) => {
      result[node.id] = { x: 40 + column * cellWidth, y }
    })
    y += Math.max(...row.map((node) => node.height)) + spacing
  }
  return snapAll(result)
}

/** 环形：节点中心均匀落在圆周上，从 12 点方向顺时针；半径随节点数增长，保证相邻节点不重叠。 */
export function circularLayout(nodes: LayoutNode[], options: Omit<LayoutOptions, 'algorithm'> = {}): LayoutPositions {
  const count = nodes.length
  if (count === 0) return {}
  if (count === 1) return snapAll({ [nodes[0].id]: { x: 40, y: 40 } })
  const spacing = options.nodeSpacing ?? NODE_SPACING
  const maxWidth = Math.max(...nodes.map((node) => node.width))
  // 相邻弦长 ≥ 节点宽 + 间距：2R·sin(π/n) ≥ w + s
  const radius = Math.max(260, (maxWidth + spacing) / (2 * Math.sin(Math.PI / count)))
  const center = radius + maxWidth / 2 + 40
  const result: LayoutPositions = {}
  nodes.forEach((node, index) => {
    const angle = (index / count) * 2 * Math.PI - Math.PI / 2
    result[node.id] = {
      x: center + radius * Math.cos(angle) - node.width / 2,
      y: center + radius * Math.sin(angle) - node.height / 2,
    }
  })
  return snapAll(result)
}

/**
 * 力导向：节点两两斥力、相连节点按目标距离弹簧吸引，迭代固定次数后平移到正坐标。
 * 初值取环形排布，结果可复现（不用随机数）。
 */
export function forceLayout(nodes: LayoutNode[], edges: LayoutEdge[], options: Omit<LayoutOptions, 'algorithm'> = {}): LayoutPositions {
  const count = nodes.length
  if (count === 0) return {}
  const spacing = options.nodeSpacing ?? NODE_SPACING
  const maxWidth = Math.max(...nodes.map((node) => node.width))
  const idealDistance = maxWidth + spacing * 1.5
  const points = nodes.map((node, index) => {
    const angle = (index / count) * 2 * Math.PI
    const radius = Math.max(300, count * 40)
    return { id: node.id, x: radius * Math.cos(angle), y: radius * Math.sin(angle), vx: 0, vy: 0 }
  })
  const byId = new Map(points.map((point) => [point.id, point]))
  const repulsion = idealDistance * idealDistance
  for (let iteration = 0; iteration < 200; iteration += 1) {
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        const a = points[i]
        const b = points[j]
        let dx = a.x - b.x
        let dy = a.y - b.y
        let distance = Math.hypot(dx, dy)
        if (distance < 1) {
          // 完全重合时给一个确定方向，避免除零
          dx = 1
          dy = 0
          distance = 1
        }
        const force = repulsion / (distance * distance)
        const fx = (dx / distance) * force
        const fy = (dy / distance) * force
        a.vx += fx
        a.vy += fy
        b.vx -= fx
        b.vy -= fy
      }
    }
    for (const edge of edges) {
      const a = byId.get(edge.source)
      const b = byId.get(edge.target)
      if (!a || !b || a === b) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const distance = Math.hypot(dx, dy) || 1
      const force = (distance - idealDistance) * 0.06
      const fx = (dx / distance) * force
      const fy = (dy / distance) * force
      a.vx += fx
      a.vy += fy
      b.vx -= fx
      b.vy -= fy
    }
    // 步长随迭代衰减，后期只做微调，保证收敛
    const cooling = 1 - iteration / 200
    for (const point of points) {
      const speed = Math.hypot(point.vx, point.vy)
      const limit = 60 * cooling + 1
      const scale = speed > limit ? limit / speed : 1
      point.x += point.vx * scale
      point.y += point.vy * scale
      point.vx *= 0.5
      point.vy *= 0.5
    }
  }
  const minX = Math.min(...points.map((point) => point.x))
  const minY = Math.min(...points.map((point) => point.y))
  const result: LayoutPositions = {}
  for (const point of points) result[point.id] = { x: point.x - minX + 40, y: point.y - minY + 40 }
  return snapAll(result)
}

export function applyLayout(nodes: LayoutNode[], edges: LayoutEdge[], options: LayoutOptions): LayoutPositions {
  switch (options.algorithm) {
    case 'grid':
      return gridLayout(nodes, options)
    case 'circular':
      return circularLayout(nodes, options)
    case 'force':
      return forceLayout(nodes, edges, options)
    default:
      return dagreLayout(nodes, edges, options)
  }
}

/**
 * 首次打开没有保存过布局的节点时，把它们排到已有节点右侧一列；全都没有布局时整体跑一次 dagre。
 */
export function fillMissingPositions(nodes: LayoutNode[], edges: LayoutEdge[], known: LayoutPositions): LayoutPositions {
  const missing = nodes.filter((node) => !known[node.id])
  if (missing.length === 0) return { ...known }
  if (missing.length === nodes.length) return dagreLayout(nodes, edges, { direction: 'LR' })
  const placed = nodes.filter((node) => known[node.id])
  const right = Math.max(...placed.map((node) => known[node.id].x + node.width))
  const top = Math.min(...placed.map((node) => known[node.id].y))
  const result: LayoutPositions = { ...known }
  let y = top
  for (const node of missing) {
    result[node.id] = { x: snap(right + NODE_SPACING), y: snap(y) }
    y += node.height + NODE_SPACING / 2
  }
  return result
}
