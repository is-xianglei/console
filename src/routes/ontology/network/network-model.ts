/**
 * 本体网络页的纯数据模型：本体配色、确定性分区布局、视口归一化、碰撞消解、结果叠加。
 * 从 OpenOntology networkModel.ts 搬来，类型换成 console 的；配色改为由调用方传入主题色板。
 * 全部是纯函数（不碰 DOM / Vue），页面和单元测试共用。
 */
import type {
  NetworkGraphData,
  NetworkGraphEdge,
  NetworkGraphNode,
  NetworkOntologySection,
} from '@/interfaces/ontology/model'

export type Point = { x: number; y: number }

/**
 * 本体 → 分类色。按传入顺序取色板固定槽位，不循环：超出色板的本体不进映射，
 * 由调用方归入「其他」灰色（同色复用会让两个本体看起来是同一个）。
 */
export function ontologyColorMap(sections: { id: string }[], palette: readonly string[]): Map<string, string> {
  const map = new Map<string, string>()
  sections.forEach((section, index) => {
    if (index < palette.length) map.set(section.id, palette[index]!)
  })
  return map
}

/** 节点度数（无向）。桥接边是展示层启发式，不计入，避免虚线装饰干扰大小语义。 */
export function degreeMap(edges: NetworkGraphEdge[]): Map<string, number> {
  const degrees = new Map<string, number>()
  for (const edge of edges) {
    if (edge.kind === 'bridge') continue
    degrees.set(edge.source, (degrees.get(edge.source) || 0) + 1)
    degrees.set(edge.target, (degrees.get(edge.target) || 0) + 1)
  }
  return degrees
}

const TYPE_BASE_SIZE = 30
const TYPE_SIZE_RANGE = 20
const INSTANCE_BASE_SIZE = 14
const INSTANCE_SIZE_RANGE = 8

/** 节点直径（px）：对象类型 30–50、实例 14–22，同类内按度数归一化放大。 */
export function nodeSize(node: Pick<NetworkGraphNode, 'kind'>, degree: number, maxDegree: number): number {
  const normalized = maxDegree > 0 ? Math.min(1, degree / maxDegree) : 0
  return node.kind === 'object_type'
    ? TYPE_BASE_SIZE + TYPE_SIZE_RANGE * normalized
    : INSTANCE_BASE_SIZE + INSTANCE_SIZE_RANGE * normalized
}

export function maxDegreeOf(edges: NetworkGraphEdge[]): number {
  let max = 0
  for (const degree of degreeMap(edges).values()) max = Math.max(max, degree)
  return max
}

// ── 确定性本体分区布局（ECharts graph layout:'none' 专用）──
// - 簇内：对象类型按关系 BFS 分层成列（根列在左），无关系的类型归入簇尾网格；
// - 实例：围绕所属类型成环（只在 L2 出现）；
// - 簇块：按行装箱，行数取最贴近目标宽高比的一档，减少归一化时的压缩。
// 全程无随机数：同一输入永远得到同一布局。

export interface ClusterLayout {
  positions: Map<string, Point>
  bbox: { minX: number; minY: number; width: number; height: number }
}

const LEVEL_GAP_X = 210
const LEVEL_CELL_Y = 104
const NODE_CELL_W = 150
const COMPONENT_GAP_X = 90
const FLOW_ROW_GAP_Y = 48
const CLUSTER_FLOW_WIDTH = 980
/** 孤立类型网格每行个数：行数尽量少，避免簇尾网格过高被图例挡住。 */
const GRID_COLS = 8
const CLUSTER_GAP_X = 150
const CLUSTER_GAP_Y = 130
const INSTANCE_RING_RX = 122
const INSTANCE_RING_RY = 88
const INSTANCE_PER_RING = 8
const INSTANCE_RING_STEP_X = 74
const INSTANCE_RING_STEP_Y = 56
/** 簇块装箱的目标宽高比：贴近常见画布比例，减少归一化的横向压缩。 */
const TARGET_ASPECT = 1.5

/** 类型间结构邻接：两端都是对象类型的非桥接边。 */
function structureAdjacency(typeIds: Set<string>, edges: NetworkGraphEdge[]): Map<string, string[]> {
  const adjacency = new Map<string, string[]>([...typeIds].map((id) => [id, []]))
  for (const edge of edges) {
    if (edge.kind === 'bridge') continue
    if (!typeIds.has(edge.source) || !typeIds.has(edge.target)) continue
    if (edge.source === edge.target) continue
    adjacency.get(edge.source)!.push(edge.target)
    adjacency.get(edge.target)!.push(edge.source)
  }
  return adjacency
}

/** 连通组件：种子按度数降序、原始顺序定平局，组件按规模降序。 */
function ontologyTypeComponents(typeNodes: NetworkGraphNode[], adjacency: Map<string, string[]>): NetworkGraphNode[][] {
  const degreeOf = (id: string) => adjacency.get(id)?.length ?? 0
  const orderIndex = new Map(typeNodes.map((node, index) => [node.id, index]))
  const seeds = [...typeNodes].sort((a, b) =>
    degreeOf(b.id) - degreeOf(a.id) || (orderIndex.get(a.id)! - orderIndex.get(b.id)!))
  const visited = new Set<string>()
  const components: NetworkGraphNode[][] = []
  for (const seed of seeds) {
    if (visited.has(seed.id)) continue
    const component: NetworkGraphNode[] = []
    const queue = [seed.id]
    visited.add(seed.id)
    while (queue.length > 0) {
      const id = queue.shift()!
      component.push(typeNodes[orderIndex.get(id)!]!)
      const neighbors = [...(adjacency.get(id) ?? [])].filter((peer) => !visited.has(peer))
      neighbors.sort((a, b) => degreeOf(b) - degreeOf(a) || (orderIndex.get(a)! - orderIndex.get(b)!))
      for (const peer of neighbors) {
        visited.add(peer)
        queue.push(peer)
      }
    }
    components.push(component)
  }
  components.sort((a, b) => b.length - a.length || (orderIndex.get(a[0]!.id)! - orderIndex.get(b[0]!.id)!))
  return components
}

/** 组件内 BFS 分层：返回逐层节点列（根层在最左）。 */
function componentLevels(
  component: NetworkGraphNode[],
  adjacency: Map<string, string[]>,
  orderIndex: Map<string, number>,
): NetworkGraphNode[][] {
  const degreeOf = (id: string) => adjacency.get(id)?.length ?? 0
  const levels: NetworkGraphNode[][] = []
  const levelOf = new Map<string, number>()
  // 组件数组是 BFS 访问序，与全局顺序无关：必须按 id 取节点，按全局下标取会越界丢节点。
  const byId = new Map(component.map((node) => [node.id, node]))
  const root = component[0]!
  levels.push([root])
  levelOf.set(root.id, 0)
  for (let depth = 0; depth < levels.length; depth++) {
    const next: NetworkGraphNode[] = []
    for (const node of levels[depth]!) {
      for (const peer of adjacency.get(node.id) ?? []) {
        if (levelOf.has(peer)) continue
        levelOf.set(peer, depth + 1)
        const peerNode = byId.get(peer)
        if (peerNode) next.push(peerNode)
      }
    }
    if (next.length > 0) {
      next.sort((a, b) => degreeOf(b.id) - degreeOf(a.id) || (orderIndex.get(a.id)! - orderIndex.get(b.id)!))
      levels.push(next)
    }
  }
  return levels
}

interface BlockPlacement {
  width: number
  height: number
  points: Map<string, Point>
}

/** 层次组件块：第 i 层一列，列内垂直居中。 */
function placeComponent(levels: NetworkGraphNode[][]): BlockPlacement {
  const height = Math.max(...levels.map((column) => column.length)) * LEVEL_CELL_Y
  const points = new Map<string, Point>()
  levels.forEach((column, columnIndex) => {
    const x = columnIndex * LEVEL_GAP_X
    const yOffset = (height - column.length * LEVEL_CELL_Y) / 2
    column.forEach((node, rowIndex) => {
      points.set(node.id, { x, y: yOffset + rowIndex * LEVEL_CELL_Y + LEVEL_CELL_Y / 2 })
    })
  })
  const width = (levels.length - 1) * LEVEL_GAP_X + NODE_CELL_W
  return { width, height: Math.max(height, LEVEL_CELL_Y), points }
}

/** 孤立类型网格块：每行 GRID_COLS 个，紧凑排在簇尾。 */
function placeIsolatedGrid(isolated: NetworkGraphNode[]): BlockPlacement {
  const columns = Math.min(isolated.length, GRID_COLS)
  const rows = Math.ceil(isolated.length / columns)
  const points = new Map<string, Point>()
  isolated.forEach((node, index) => {
    points.set(node.id, {
      x: (index % columns) * NODE_CELL_W + NODE_CELL_W / 2,
      y: Math.floor(index / columns) * LEVEL_CELL_Y + LEVEL_CELL_Y / 2,
    })
  })
  return { width: columns * NODE_CELL_W, height: rows * LEVEL_CELL_Y, points }
}

/** 簇内流式装箱：组件块从左到右摆放，超宽换行。 */
function flowPlace(blocks: BlockPlacement[], cursor: Point, rowHeight: { value: number }): void {
  for (const block of blocks) {
    if (cursor.x > 0 && cursor.x + block.width > CLUSTER_FLOW_WIDTH) {
      cursor.x = 0
      cursor.y += rowHeight.value + FLOW_ROW_GAP_Y
      rowHeight.value = 0
    }
    for (const point of block.points.values()) {
      point.x += cursor.x
      point.y += cursor.y
    }
    cursor.x += block.width + COMPONENT_GAP_X
    rowHeight.value = Math.max(rowHeight.value, block.height)
  }
}

/** 单个本体的簇块（局部坐标）。 */
function ontologyBlock(typeNodes: NetworkGraphNode[], edges: NetworkGraphEdge[]): BlockPlacement {
  const orderIndex = new Map(typeNodes.map((node, index) => [node.id, index]))
  const typeIds = new Set(typeNodes.map((node) => node.id))
  const adjacency = structureAdjacency(typeIds, edges)
  const components = ontologyTypeComponents(typeNodes, adjacency)
  const connected = components.filter((component) => component.length > 1)
  const isolated = components.filter((component) => component.length === 1)
    .sort((a, b) => orderIndex.get(a[0]!.id)! - orderIndex.get(b[0]!.id)!)
    .flat()

  const blocks = connected.map((component) => placeComponent(componentLevels(component, adjacency, orderIndex)))
  if (isolated.length > 0) blocks.push(placeIsolatedGrid(isolated))

  const cursor = { x: 0, y: 0 }
  const rowHeight = { value: 0 }
  flowPlace(blocks, cursor, rowHeight)
  return {
    width: Math.max(...blocks.map((block) => block.width), 1),
    height: cursor.y + rowHeight.value,
    points: new Map(blocks.flatMap((block) => [...block.points])),
  }
}

/** 簇块按行装箱：在候选行数里选外接框宽高比最贴近 TARGET_ASPECT 的一档。 */
function packClusterRows(blocks: BlockPlacement[]): { rows: BlockPlacement[][]; width: number; height: number } {
  if (blocks.length === 0) return { rows: [], width: 1, height: 1 }
  const rowWidth = (row: BlockPlacement[]) =>
    row.reduce((sum, item) => sum + item.width, 0) + CLUSTER_GAP_X * Math.max(0, row.length - 1)
  const totalWidth = rowWidth(blocks)
  let best: { rows: BlockPlacement[][]; width: number; height: number; score: number } | null = null
  for (let rowCount = 1; rowCount <= blocks.length; rowCount++) {
    const budget = totalWidth / rowCount
    const rows: BlockPlacement[][] = [[]]
    for (const block of blocks) {
      const current = rows[rows.length - 1]!
      if (current.length > 0 && rowWidth(current) + CLUSTER_GAP_X + block.width > budget && rows.length < rowCount) {
        rows.push([block])
      } else {
        current.push(block)
      }
    }
    const width = Math.max(...rows.map(rowWidth))
    const height = rows.reduce((sum, row) => {
      const rowHeight = Math.max(...row.map((item) => item.height))
      return sum + (sum > 0 ? CLUSTER_GAP_Y : 0) + rowHeight
    }, 0)
    const score = Math.abs(width / Math.max(1, height) - TARGET_ASPECT)
    if (!best || score < best.score) best = { rows, width, height, score }
  }
  return best!
}

/**
 * 确定性本体分区布局：本体 = 簇块（层次分列 + 孤立网格 + 实例环），簇块按行装箱。
 * edges 传全量边（内部只取两端都是对象类型的结构边）。
 */
export function clusterLayout(nodes: NetworkGraphNode[], edges: NetworkGraphEdge[]): ClusterLayout {
  const positions = new Map<string, Point>()
  const instanceNodes = nodes.filter((node) => node.kind !== 'object_type')

  const byOntology = new Map<string, NetworkGraphNode[]>()
  for (const node of nodes) {
    const bucket = byOntology.get(node.ontologyId) ?? []
    if (node.kind === 'object_type') bucket.push(node)
    byOntology.set(node.ontologyId, bucket)
  }

  const packed = packClusterRows([...byOntology.values()].map((types) => ontologyBlock(types, edges)))
  let offsetY = 0
  packed.rows.forEach((row) => {
    const rowHeight = Math.max(...row.map((item) => item.height))
    let offsetX = 0
    row.forEach((block) => {
      for (const [id, point] of block.points) positions.set(id, { x: offsetX + point.x, y: offsetY + point.y })
      offsetX += block.width + CLUSTER_GAP_X
    })
    offsetY += rowHeight + CLUSTER_GAP_Y
  })

  // 实例的 objectTypeId 是业务类型 id，布局坐标以图节点 id 为键，先建映射再取锚点。
  const objectTypeIdToNodeId = new Map<string, string>()
  for (const node of nodes) {
    if (node.kind !== 'object_type') continue
    if (node.objectTypeId) objectTypeIdToNodeId.set(`${node.ontologyId}\u0000${node.objectTypeId}`, node.id)
    else if (node.entityId) objectTypeIdToNodeId.set(`${node.ontologyId}\u0000${node.entityId}`, node.id)
  }
  // 类型 id 可能在不同本体重名，锚点按「本体 + 类型」查。
  const anchorKey = (node: NetworkGraphNode) =>
    objectTypeIdToNodeId.get(`${node.ontologyId}\u0000${node.objectTypeId || ''}`) || ''

  const instancesByType = new Map<string, NetworkGraphNode[]>()
  for (const node of instanceNodes) {
    const key = anchorKey(node)
    if (!key) continue
    const list = instancesByType.get(key) ?? []
    list.push(node)
    instancesByType.set(key, list)
  }
  instancesByType.forEach((items, typeId) => {
    const anchor = positions.get(typeId)
    if (!anchor) return
    items.forEach((node, index) => {
      const ring = Math.floor(index / INSTANCE_PER_RING)
      const itemInRing = index % INSTANCE_PER_RING
      const countInRing = Math.min(INSTANCE_PER_RING, items.length - ring * INSTANCE_PER_RING)
      const angle = -Math.PI / 2 + (itemInRing / Math.max(1, countInRing)) * Math.PI * 2
      positions.set(node.id, {
        x: anchor.x + Math.cos(angle) * (INSTANCE_RING_RX + ring * INSTANCE_RING_STEP_X),
        y: anchor.y + Math.sin(angle) * (INSTANCE_RING_RY + ring * INSTANCE_RING_STEP_Y),
      })
    })
  })

  // 所属类型不在图里的实例：退回同本体首个类型节点为锚，保证可见。
  const firstTypeByOntology = new Map<string, Point>()
  for (const node of nodes) {
    if (node.kind !== 'object_type') continue
    const anchor = positions.get(node.id)
    if (anchor && !firstTypeByOntology.has(node.ontologyId)) firstTypeByOntology.set(node.ontologyId, anchor)
  }
  for (const node of instanceNodes) {
    if (positions.has(node.id)) continue
    const anchor = firstTypeByOntology.get(node.ontologyId)
    if (!anchor) continue
    positions.set(node.id, { x: anchor.x + INSTANCE_RING_RX, y: anchor.y + INSTANCE_RING_RY })
  }

  // 整个本体都没有类型节点（只有叠加进来的分析结果）时，实例排成一行，避免丢失。
  let strayX = 0
  for (const node of instanceNodes) {
    if (positions.has(node.id)) continue
    positions.set(node.id, { x: strayX, y: offsetY + LEVEL_CELL_Y / 2 })
    strayX += NODE_CELL_W
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of positions.values()) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  if (!Number.isFinite(minX)) return { positions, bbox: { minX: 0, minY: 0, width: 1, height: 1 } }
  return { positions, bbox: { minX, minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) } }
}

export interface FittedLayout {
  /** 归一化到视口像素的坐标（zoom=1 时 1 数据单位 = 1 像素）。 */
  positions: Map<string, Point>
  /** 数据坐标系下的视图中心（即 ECharts series.center）。 */
  center: [number, number]
}

/** 视图盒留白：必须与 option 里 series.left/top/right/bottom 一致。 */
export interface ViewInsets {
  top: number
  right: number
  bottom: number
  left: number
}

/** 下方留出左下角图例的高度，左右收窄以利用横向空间。 */
export const NETWORK_VIEW_INSETS: ViewInsets = { top: 40, right: 28, bottom: 120, left: 28 }

export interface NetworkViewBox {
  x: number
  y: number
  w: number
  h: number
}

/** ECharts graph 的视图盒：画布像素扣掉留白后的矩形。不能加最小边长，否则外接框与视图盒不一致，圆会被拉成椭圆。 */
export function networkViewBox(width: number, height: number, insets: ViewInsets = NETWORK_VIEW_INSETS): NetworkViewBox {
  return {
    x: insets.left,
    y: insets.top,
    w: Math.max(1, width - insets.left - insets.right),
    h: Math.max(1, height - insets.top - insets.bottom),
  }
}

/**
 * 把抽象布局映射到视口像素。两轴都有跨度时非等比拉开、贴满视图盒；某一轴跨度为 0
 * （一条链、只有一行的孤立类型）时放到该轴中线，避免整行贴边。
 * 圆形不在这里保证：ECharts 对 layout:'none' 两轴独立铺满视图盒，锁住 sx = sy = 1 的是
 * option 里两个不绘制的视图盒角点。
 */
export function fitLayoutToViewport(
  layout: ClusterLayout,
  width: number,
  height: number,
  insets: ViewInsets = NETWORK_VIEW_INSETS,
): FittedLayout {
  const box = networkViewBox(width, height, insets)
  const spanX = Math.max(1e-6, layout.bbox.width)
  const spanY = Math.max(1e-6, layout.bbox.height)
  const degenerateX = layout.bbox.width <= 1
  const degenerateY = layout.bbox.height <= 1
  const midX = box.x + box.w / 2
  const midY = box.y + box.h / 2
  const positions = new Map<string, Point>()
  for (const [id, point] of layout.positions) {
    positions.set(id, {
      x: degenerateX ? midX : box.x + ((point.x - layout.bbox.minX) / spanX) * box.w,
      y: degenerateY ? midY : box.y + ((point.y - layout.bbox.minY) / spanY) * box.h,
    })
  }
  return { positions, center: [midX, midY] }
}

// ── 确定性碰撞消解（净空松弛）──
// 分区布局只保证结构工整，归一化拉伸后密集簇会重叠。这里在像素坐标上做确定性松弛：
// - 占位 = 圆 + 下方标签的外接矩形；相交的节点对沿最小穿透轴各推开一半（+minGap），
//   完全重合时用 id 哈希角决定方向；
// - 每轮把节点小比例拉回所属本体簇的初始质心，保住「本体 = 分区」；
// - 每轮钳回边界盒。
// 固定迭代 + 稳定遍历序 + 确定性 tie-break ⇒ 同一输入永远同一输出。

export interface RelaxBounds {
  x: number
  y: number
  w: number
  h: number
}

export interface RelaxOptions {
  /** 迭代轮数，默认 90。 */
  iterations?: number
  /** 占位盒之间的最小间隙（px），默认 8。 */
  minGap?: number
  /** 每轮向簇质心回拉的比例（0~1），默认 0.05。 */
  anchorStiffness?: number
  /** 节点活动边界盒（一般传视图盒）。 */
  bounds?: RelaxBounds
}

/** 节点数超过它时改用网格粗筛候选对，避免 O(n²) 每轮全量两两比较。 */
const BROADPHASE_THRESHOLD = 150
/** 占位总面积超过边界盒面积的这个比例时，按比例缩小占位盒：否则永远消解不完，节点会被挤到边上。 */
const MAX_FILL_RATIO = 0.55

/** 标签占位：对象类型 12px 胶囊、实例 10px 纯文本，与 option 里的字号保持一致。 */
const LABEL_FONT_SIZE = { type: 12, instance: 10 }
const LABEL_PADDING = { type: 16, instance: 4 }
const LABEL_HEIGHT = { type: 20, instance: 16 }

export function labelBoxSize(node: Pick<NetworkGraphNode, 'kind' | 'label'>): { width: number; height: number } {
  const isType = node.kind === 'object_type'
  const chars = Array.from(node.label ?? '').length
  return {
    width: (isType ? LABEL_PADDING.type : LABEL_PADDING.instance) + chars * (isType ? LABEL_FONT_SIZE.type : LABEL_FONT_SIZE.instance),
    height: isType ? LABEL_HEIGHT.type : LABEL_HEIGHT.instance,
  }
}

interface Occupancy {
  halfW: number
  halfH: number
  /** 盒中心相对节点中心的纵向偏移（圆在上、标签在下）。 */
  offsetY: number
}

function occupancyOf(node: NetworkGraphNode, radius: number): Occupancy {
  const { width: labelW, height: labelH } = labelBoxSize(node)
  const w = Math.max(radius * 2, labelW)
  const h = radius * 2 + 4 + labelH
  return { halfW: w / 2, halfH: h / 2, offsetY: h / 2 - radius }
}

function hashAngle(id: string): number {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return (hash % 3600) / 3600 * Math.PI * 2
}

export function relaxForClearance(
  positions: Map<string, Point>,
  nodes: NetworkGraphNode[],
  edges: NetworkGraphEdge[],
  options: RelaxOptions = {},
): Map<string, Point> {
  const iterations = options.iterations ?? 90
  const minGap = options.minGap ?? 8
  const anchorStiffness = options.anchorStiffness ?? 0.05
  const bounds = options.bounds ?? null

  const relaxed = new Map<string, Point>()
  for (const [id, point] of positions) relaxed.set(id, { x: point.x, y: point.y })

  const degrees = degreeMap(edges)
  const maxDegree = maxDegreeOf(edges)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const entries: { id: string; point: Point; occ: Occupancy; clusterId: string }[] = []
  for (const [id, point] of relaxed) {
    const node = byId.get(id)
    if (!node) continue
    const radius = nodeSize(node, degrees.get(id) || 0, maxDegree) / 2
    entries.push({ id, point, occ: occupancyOf(node, radius), clusterId: node.ontologyId })
  }

  if (bounds && entries.length > 0) {
    const area = entries.reduce((sum, entry) => sum + entry.occ.halfW * entry.occ.halfH * 4, 0)
    const ratio = area / Math.max(1, bounds.w * bounds.h)
    if (ratio > MAX_FILL_RATIO) {
      const scale = Math.sqrt(MAX_FILL_RATIO / ratio)
      for (const entry of entries) {
        entry.occ = { halfW: entry.occ.halfW * scale, halfH: entry.occ.halfH * scale, offsetY: entry.occ.offsetY * scale }
      }
    }
  }

  const centroidSum = new Map<string, { x: number; y: number; n: number }>()
  for (const entry of entries) {
    const bucket = centroidSum.get(entry.clusterId) ?? { x: 0, y: 0, n: 0 }
    bucket.x += entry.point.x
    bucket.y += entry.point.y
    bucket.n += 1
    centroidSum.set(entry.clusterId, bucket)
  }
  const centroids = new Map<string, Point>()
  for (const [clusterId, bucket] of centroidSum) centroids.set(clusterId, { x: bucket.x / bucket.n, y: bucket.y / bucket.n })

  const clampToBounds = (point: Point) => {
    if (!bounds) return
    point.x = Math.min(bounds.x + bounds.w - 12, Math.max(bounds.x + 12, point.x))
    point.y = Math.min(bounds.y + bounds.h - 12, Math.max(bounds.y + 12, point.y))
  }
  for (const entry of entries) clampToBounds(entry.point)

  let maxHalfW = 0
  let maxHalfH = 0
  for (const entry of entries) {
    maxHalfW = Math.max(maxHalfW, entry.occ.halfW)
    maxHalfH = Math.max(maxHalfH, entry.occ.halfH + Math.abs(entry.occ.offsetY))
  }
  // 两盒能相交的最大中心距不超过一个格子，查 3×3 邻域就不会漏。
  const cellW = Math.max(1, maxHalfW * 2 + minGap)
  const cellH = Math.max(1, maxHalfH * 2 + minGap)

  for (let iter = 0; iter < iterations; iter++) {
    const moved = resolveCollisionsOnce()
    for (const entry of entries) {
      const centroid = centroids.get(entry.clusterId)
      if (!centroid) continue
      entry.point.x += (centroid.x - entry.point.x) * anchorStiffness
      entry.point.y += (centroid.y - entry.point.y) * anchorStiffness
      clampToBounds(entry.point)
    }
    if (!moved) break
  }

  // 收尾：关掉簇锚，纯碰撞迭代到无重叠（有界），让净空是硬约束而不是与锚力平衡后的残差。
  const tailIterations = entries.length <= BROADPHASE_THRESHOLD ? 240 : 80
  for (let iter = 0; iter < tailIterations; iter++) {
    if (!resolveCollisionsOnce()) break
  }

  return relaxed

  function separate(i: number, j: number): boolean {
    const a = entries[i]!
    const b = entries[j]!
    const pa = a.point
    const pb = b.point
    const cay = pa.y + a.occ.offsetY
    const cby = pb.y + b.occ.offsetY
    const needX = a.occ.halfW + b.occ.halfW + minGap - Math.abs(pa.x - pb.x)
    const needY = a.occ.halfH + b.occ.halfH + minGap - Math.abs(cay - cby)
    if (needX <= 0 || needY <= 0) return false
    const need = Math.min(needX, needY)
    const sign = needX <= needY
      ? (pa.x === pb.x ? 0 : Math.sign(pb.x - pa.x))
      : (cay === cby ? 0 : Math.sign(cby - cay))
    if (sign === 0) {
      const angle = hashAngle(a.id < b.id ? a.id + b.id : b.id + a.id)
      pa.x -= Math.cos(angle) * need / 2
      pb.x += Math.cos(angle) * need / 2
      pa.y -= Math.sin(angle) * need / 2
      pb.y += Math.sin(angle) * need / 2
    } else if (needX <= needY) {
      pa.x -= sign * need / 2
      pb.x += sign * need / 2
    } else {
      pa.y -= sign * need / 2
      pb.y += sign * need / 2
    }
    clampToBounds(pa)
    clampToBounds(pb)
    return true
  }

  function resolveCollisionsOnce(): boolean {
    let moved = false
    if (entries.length <= BROADPHASE_THRESHOLD) {
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          if (separate(i, j)) moved = true
        }
      }
      return moved
    }
    // 网格按本轮开始时的位置建；本轮没有任何移动时位置与网格一致，判定「无重叠」是精确的。
    const grid = new Map<string, number[]>()
    const cellOf = (point: Point) => [Math.floor(point.x / cellW), Math.floor(point.y / cellH)] as const
    entries.forEach((entry, index) => {
      const [cx, cy] = cellOf(entry.point)
      const key = `${cx},${cy}`
      const list = grid.get(key)
      if (list) list.push(index)
      else grid.set(key, [index])
    })
    for (let i = 0; i < entries.length; i++) {
      const [cx, cy] = cellOf(entries[i]!.point)
      const candidates: number[] = []
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (j > i) candidates.push(j)
        }
      }
      candidates.sort((a, b) => a - b)
      for (const j of candidates) {
        if (separate(i, j)) moved = true
      }
    }
    return moved
  }
}

// ── 标签防重叠（确定性贪心）──
// ECharts 的 labelLayout.hideOverlap 在 graph layout:'none' 下不稳定生效，这里按归一化后的
// 像素坐标自己判：对象类型先占位（标签优先），其余按度数降序，标签盒与已占标签或任一节点圆
// 相交就隐藏。同一输入永远同一结果，可直接单测。

interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
}

function intersects(a: Box, b: Box, padding = 0): boolean {
  return a.x1 < b.x2 + padding && b.x1 < a.x2 + padding && a.y1 < b.y2 + padding && b.y1 < a.y2 + padding
}

export interface DeclutterOptions {
  /** 标签与节点圆的额外间隙（px），默认 2。 */
  padding?: number
}

/** 返回允许显示标签的节点 id 集合。 */
export function declutterLabels(
  nodes: NetworkGraphNode[],
  edges: NetworkGraphEdge[],
  positions: Map<string, Point>,
  options: DeclutterOptions = {},
): Set<string> {
  const padding = options.padding ?? 2
  const degrees = degreeMap(edges)
  const maxDegree = maxDegreeOf(edges)
  const order = [...nodes]
    .filter((node) => positions.has(node.id))
    .sort((a, b) => {
      const typeRank = (node: NetworkGraphNode) => (node.kind === 'object_type' ? 0 : 1)
      return typeRank(a) - typeRank(b)
        || (degrees.get(b.id) ?? 0) - (degrees.get(a.id) ?? 0)
        || a.id.localeCompare(b.id)
    })

  // 节点圆占位一次算好：标签不能压在别的节点上。
  const circles: Box[] = []
  for (const node of order) {
    const point = positions.get(node.id)!
    const radius = nodeSize(node, degrees.get(node.id) ?? 0, maxDegree) / 2
    circles.push({ x1: point.x - radius, y1: point.y - radius, x2: point.x + radius, y2: point.y + radius })
  }

  const accepted: Box[] = []
  const visible = new Set<string>()
  for (const node of order) {
    const point = positions.get(node.id)!
    const radius = nodeSize(node, degrees.get(node.id) ?? 0, maxDegree) / 2
    const { width, height } = labelBoxSize(node)
    const gap = node.kind === 'object_type' ? 6 : 4
    const box: Box = {
      x1: point.x - width / 2,
      y1: point.y + radius + gap,
      x2: point.x + width / 2,
      y2: point.y + radius + gap + height,
    }
    // 类型标签是结构层的主要信息，只避让别的标签，不避让实例圆点（环绕的实例总会挡住它）。
    const occupied = accepted.some((other) => intersects(box, other, padding))
      || (node.kind !== 'object_type' && circles.some((circle, index) => order[index]!.id !== node.id && intersects(box, circle, padding)))
    if (occupied) continue
    visible.add(node.id)
    accepted.push(box)
  }
  return visible
}

/**
 * 把路径 / 影响分析返回的节点与边叠加到基础图上（按 id 去重覆盖）。
 * 结果节点可能不在基础图的加载窗口里，缺本体归属时用 fallbackOntologyId 补齐。
 */
export function mergeOverlay(
  base: Pick<NetworkGraphData, 'nodes' | 'edges'>,
  overlayNodes: NetworkGraphNode[],
  overlayEdges: NetworkGraphEdge[],
  fallbackOntologyId = '',
): { nodes: NetworkGraphNode[]; edges: NetworkGraphEdge[] } {
  if (!overlayNodes.length && !overlayEdges.length) return { nodes: base.nodes, edges: base.edges }
  const nodeMap = new Map(base.nodes.map((node) => [node.id, node]))
  const edgeMap = new Map(base.edges.map((edge) => [edge.id, edge]))
  for (const node of overlayNodes) {
    nodeMap.set(node.id, node.ontologyId ? node : { ...node, ontologyId: fallbackOntologyId })
  }
  for (const edge of overlayEdges) edgeMap.set(edge.id, edge)
  return { nodes: [...nodeMap.values()], edges: [...edgeMap.values()] }
}

export const OTHER_LEGEND_ID = '__other__'

export interface NetworkLegendItem {
  id: string
  label: string
  color: string
}

/** 图例条目：有分类色的本体逐个列出，超出色板的合并成一条「其他」。 */
export function legendItems(
  sections: Pick<NetworkOntologySection, 'id' | 'name'>[],
  colors: Map<string, string>,
  otherColor: string,
): NetworkLegendItem[] {
  const items: NetworkLegendItem[] = []
  let others = 0
  for (const section of sections) {
    const color = colors.get(section.id)
    if (color) items.push({ id: section.id, label: section.name, color })
    else others += 1
  }
  if (others > 0) items.push({ id: OTHER_LEGEND_ID, label: `其他 ${others} 个`, color: otherColor })
  return items
}
