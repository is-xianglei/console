// 本体结构画布的纯计算：L1/L2 布局、力导向、平行边错开、依赖高亮与搜索索引。
// 算法照搬 OpenOntology structureGraphModel.ts，类型换成 console 的本体模型；
// 不依赖 @xyflow/vue 运行时（只引类型），便于单测。
import type { Edge, Node } from '@xyflow/vue'
import type {
  CanvasLayout,
  CanvasPosition,
  DynamicSentinel,
  LinkType,
  ObjectType,
  OntologyAction,
  OntologyFunction,
  OntologyProperty,
  Sentinel,
} from '@/interfaces/ontology/model'

/** 画布上的哨兵：发布内置与助手动态哨兵合并后的统一形态。 */
export type StructureSentinel = Omit<Sentinel, 'origin' | 'release_id'> & {
  origin: 'release_builtin' | 'assistant_dynamic'
  validation_report?: DynamicSentinel['validation_report']
  trial_current?: boolean
}

/** 结构画布需要的工作区切片（当前发布 + 合并后的哨兵 + 生效布局）。 */
export interface StructureWorkspace {
  version: string
  versionId: number
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  sentinels: StructureSentinel[]
  canvasLayout: CanvasLayout
}

export type StructureKind = 'object' | 'property' | 'action'
export type StructureLevel = 1 | 2
export type StructureEmphasis = 'search' | 'dependency' | 'context' | 'primary'

// xyflow 要求 data 满足 Record<string, unknown>，必须用 type 别名
export type StructureNodeData = {
  kind: StructureKind
  entityId: string
  parentObjectId?: string
  label: string
  technicalName: string
  subtitle: string
}

export type StructureEdgeData = {
  kind: 'relation' | 'property' | 'action'
  entityId?: string
  label?: string
  offset: number
}

export type StructureNode = Node<StructureNodeData, 'structure'>
export type StructureEdge = Edge<StructureEdgeData, 'structure'>

export interface HighlightSet {
  nodes: Set<string>
  edges: Set<string>
  contextNodes: Set<string>
  primaryNodes: Set<string>
  summary: string
}

export function emptyHighlight(): HighlightSet {
  return { nodes: new Set(), edges: new Set(), contextNodes: new Set(), primaryNodes: new Set(), summary: '' }
}

export const propertyNodeId = (objectId: string, property: Pick<OntologyProperty, 'id' | 'name'>) =>
  `property:${objectId}:${property.id || property.name}`
export const actionNodeId = (actionId: string) => `action:${actionId}`
export const relationEdgeId = (linkId: string) => `link:${linkId}`

export const NODE_SIZE: Record<StructureKind, { width: number; height: number }> = {
  object: { width: 224, height: 80 },
  property: { width: 188, height: 60 },
  action: { width: 196, height: 64 },
}

type Point = CanvasPosition

interface ClusterGeometry {
  childOffsets: Map<string, Point>
  extent: Point
}

const CHILDREN_PER_COLUMN = 6
const CHILD_ROW_GAP = 94
const CHILD_SIDE_GAP = 330
const CHILD_COLUMN_GAP = 244
const ACTIONS_PER_ROW = 4
const ACTION_COLUMN_GAP = 224
const ACTION_ROW_GAP = 92

function stableHash(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function isFinitePoint(value: Point | undefined): value is Point {
  return Boolean(value && Number.isFinite(value.x) && Number.isFinite(value.y))
}

/** 属性左右交替分列（每列最多 6 个），动作在对象下方按行排开；extent 是整簇的半宽/半高加留白。 */
function clusterGeometry(propertyIds: string[], actionIds: string[]): ClusterGeometry {
  const childOffsets = new Map<string, Point>()
  const sides = {
    left: propertyIds.filter((_id, index) => index % 2 === 0),
    right: propertyIds.filter((_id, index) => index % 2 === 1),
  }

  for (const side of ['left', 'right'] as const) {
    const ids = sides[side]
    const direction = side === 'left' ? -1 : 1
    for (let cursor = 0; cursor < ids.length; cursor += CHILDREN_PER_COLUMN) {
      const column = ids.slice(cursor, cursor + CHILDREN_PER_COLUMN)
      const depth = Math.floor(cursor / CHILDREN_PER_COLUMN)
      column.forEach((id, row) => {
        childOffsets.set(id, {
          x: direction * (CHILD_SIDE_GAP + depth * CHILD_COLUMN_GAP),
          y: (row - (column.length - 1) / 2) * CHILD_ROW_GAP,
        })
      })
    }
  }

  const propertyHalfHeight = Math.max(
    0,
    ...Object.values(sides).map((ids) => {
      if (!ids.length) return 0
      const fullestColumn = Math.min(CHILDREN_PER_COLUMN, ids.length)
      return ((fullestColumn - 1) * CHILD_ROW_GAP) / 2 + NODE_SIZE.property.height / 2
    }),
  )
  const actionStartY = Math.max(190, propertyHalfHeight + 156)
  for (let cursor = 0; cursor < actionIds.length; cursor += ACTIONS_PER_ROW) {
    const row = actionIds.slice(cursor, cursor + ACTIONS_PER_ROW)
    const rowIndex = Math.floor(cursor / ACTIONS_PER_ROW)
    row.forEach((id, column) => {
      childOffsets.set(id, {
        x: (column - (row.length - 1) / 2) * ACTION_COLUMN_GAP,
        y: actionStartY + rowIndex * ACTION_ROW_GAP,
      })
    })
  }

  let halfWidth = NODE_SIZE.object.width / 2
  let halfHeight = NODE_SIZE.object.height / 2
  childOffsets.forEach((offset, id) => {
    const size = id.startsWith('action:') ? NODE_SIZE.action : NODE_SIZE.property
    halfWidth = Math.max(halfWidth, Math.abs(offset.x) + size.width / 2)
    halfHeight = Math.max(halfHeight, Math.abs(offset.y) + size.height / 2)
  })
  return { childOffsets, extent: { x: halfWidth + 72, y: halfHeight + 72 } }
}

/** 按关系连通性拆分对象（忽略自环与指向未知对象的关系），结果按 id 排序保证确定性。 */
function objectComponents(objectIds: string[], links: LinkType[]) {
  const known = new Set(objectIds)
  const adjacency = new Map(objectIds.map((id) => [id, new Set<string>()]))
  links.forEach((link) => {
    if (!known.has(link.source_object_type_id) || !known.has(link.target_object_type_id)) return
    if (link.source_object_type_id === link.target_object_type_id) return
    adjacency.get(link.source_object_type_id)?.add(link.target_object_type_id)
    adjacency.get(link.target_object_type_id)?.add(link.source_object_type_id)
  })
  const visited = new Set<string>()
  const components: string[][] = []
  for (const start of [...objectIds].sort()) {
    if (visited.has(start)) continue
    const queue = [start]
    const component: string[] = []
    visited.add(start)
    while (queue.length) {
      const current = queue.shift()!
      component.push(current)
      for (const next of [...(adjacency.get(current) ?? [])].sort()) {
        if (visited.has(next)) continue
        visited.add(next)
        queue.push(next)
      }
    }
    components.push(component.sort())
  }
  return components
}

/**
 * 确定性碰撞消除：包围盒重叠的点对沿较浅方向各推开一半，最多 32 轮。
 * 力导向优化的是整体，密集环图可能留下接近重叠的位置，这一步保证预留范围互不接触。
 */
function resolveClusterCollisions(points: Map<string, Point>, ids: string[], reserveExtent: Map<string, Point>) {
  for (let pass = 0; pass < 32 && ids.length > 1; pass += 1) {
    let moved = false
    for (let leftIndex = 0; leftIndex < ids.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < ids.length; rightIndex += 1) {
        const leftId = ids[leftIndex]
        const rightId = ids[rightIndex]
        const left = points.get(leftId)!
        const right = points.get(rightId)!
        let dx = right.x - left.x
        let dy = right.y - left.y
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
          const angle = ((stableHash(`${leftId}:${rightId}:collision`) % 360) / 180) * Math.PI
          dx = Math.cos(angle)
          dy = Math.sin(angle)
        }
        const leftExtent = reserveExtent.get(leftId) ?? { x: 152, y: 112 }
        const rightExtent = reserveExtent.get(rightId) ?? { x: 152, y: 112 }
        const overlapX = leftExtent.x + rightExtent.x + 72 - Math.abs(dx)
        const overlapY = leftExtent.y + rightExtent.y + 72 - Math.abs(dy)
        if (overlapX <= 0 || overlapY <= 0) continue
        if (overlapX < overlapY) {
          const shift = overlapX / 2 + 0.5
          const sign = dx >= 0 ? 1 : -1
          points.set(leftId, { x: left.x - sign * shift, y: left.y })
          points.set(rightId, { x: right.x + sign * shift, y: right.y })
        } else {
          const shift = overlapY / 2 + 0.5
          const sign = dy >= 0 ? 1 : -1
          points.set(leftId, { x: left.x, y: left.y - sign * shift })
          points.set(rightId, { x: right.x, y: right.y + sign * shift })
        }
        moved = true
      }
    }
    if (!moved) break
  }
}

/**
 * L1 对象骨干的确定性力导向布局（中心点坐标，不读已保存布局）。
 * 关系是弹簧、对象两两相斥，矩形碰撞范围给卡片留位；不连通的分量最后按行打包，
 * 彼此靠近但不会被误读成有关系。
 */
function forceObjectLayout(workspace: Pick<StructureWorkspace, 'objectTypes' | 'linkTypes'>) {
  const objectIds = workspace.objectTypes.map((item) => item.id)
  const reserveExtent = new Map(objectIds.map((id) => [
    id,
    { x: NODE_SIZE.object.width / 2 + 40, y: NODE_SIZE.object.height / 2 + 40 },
  ]))
  const components = objectComponents(objectIds, workspace.linkTypes)
  const componentLayouts: Array<{ points: Map<string, Point>; minX: number; minY: number; width: number; height: number }> = []

  for (const component of components) {
    const points = new Map<string, Point>()
    const velocity = new Map<string, Point>()
    const count = component.length
    const initialRadius = count <= 1 ? 0 : Math.max(150, Math.sqrt(count) * 112)
    component.forEach((id, index) => {
      const jitter = ((stableHash(id) % 37) - 18) * 0.8
      const angle = -Math.PI / 2 + (index / Math.max(1, count)) * Math.PI * 2
      points.set(id, { x: Math.cos(angle) * (initialRadius + jitter), y: Math.sin(angle) * (initialRadius + jitter) })
      velocity.set(id, { x: 0, y: 0 })
    })

    const componentSet = new Set(component)
    const springs = workspace.linkTypes
      .filter((link) => componentSet.has(link.source_object_type_id) && componentSet.has(link.target_object_type_id) && link.source_object_type_id !== link.target_object_type_id)
      .map((link) => [link.source_object_type_id, link.target_object_type_id] as const)
    const baseDistance = 318
    const iterations = count > 180 ? 70 : count > 100 ? 100 : count > 50 ? 150 : 240

    for (let iteration = 0; iteration < iterations && count > 1; iteration += 1) {
      const forces = new Map(component.map((id) => [id, { x: 0, y: 0 }]))
      for (let leftIndex = 0; leftIndex < count; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < count; rightIndex += 1) {
          const leftId = component[leftIndex]
          const rightId = component[rightIndex]
          const left = points.get(leftId)!
          const right = points.get(rightId)!
          let dx = right.x - left.x
          let dy = right.y - left.y
          let distance = Math.hypot(dx, dy)
          if (distance < 0.01) {
            const angle = ((stableHash(`${leftId}:${rightId}`) % 360) / 180) * Math.PI
            dx = Math.cos(angle)
            dy = Math.sin(angle)
            distance = 1
          }
          const ux = dx / distance
          const uy = dy / distance
          const collisionDistance = 270
          const repulsion = (baseDistance * baseDistance * 1.15) / Math.max(900, distance * distance)
            + (distance < collisionDistance ? (collisionDistance - distance) * 0.11 : 0)
          const leftForce = forces.get(leftId)!
          const rightForce = forces.get(rightId)!
          leftForce.x -= ux * repulsion
          leftForce.y -= uy * repulsion
          rightForce.x += ux * repulsion
          rightForce.y += uy * repulsion
        }
      }
      for (const [sourceId, targetId] of springs) {
        const source = points.get(sourceId)!
        const target = points.get(targetId)!
        const dx = target.x - source.x
        const dy = target.y - source.y
        const distance = Math.hypot(dx, dy) || 1
        const spring = (distance - baseDistance) * 0.025
        const sx = (dx / distance) * spring
        const sy = (dy / distance) * spring
        forces.get(sourceId)!.x += sx
        forces.get(sourceId)!.y += sy
        forces.get(targetId)!.x -= sx
        forces.get(targetId)!.y -= sy
      }
      const maxStep = 15 - (iteration / iterations) * 12
      for (const id of component) {
        const point = points.get(id)!
        const force = forces.get(id)!
        const previous = velocity.get(id)!
        force.x -= point.x * 0.004
        force.y -= point.y * 0.004
        let vx = (previous.x + force.x) * 0.76
        let vy = (previous.y + force.y) * 0.76
        const speed = Math.hypot(vx, vy)
        if (speed > maxStep) {
          vx = (vx / speed) * maxStep
          vy = (vy / speed) * maxStep
        }
        velocity.set(id, { x: vx, y: vy })
        points.set(id, { x: point.x + vx, y: point.y + vy })
      }
    }

    resolveClusterCollisions(points, component, reserveExtent)

    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const id of component) {
      const point = points.get(id)!
      const extent = reserveExtent.get(id) ?? { x: 152, y: 112 }
      minX = Math.min(minX, point.x - extent.x)
      maxX = Math.max(maxX, point.x + extent.x)
      minY = Math.min(minY, point.y - extent.y)
      maxY = Math.max(maxY, point.y + extent.y)
    }
    componentLayouts.push({ points, minX, minY, width: maxX - minX, height: maxY - minY })
  }

  const totalArea = componentLayouts.reduce((sum, item) => sum + (item.width + 120) * (item.height + 120), 0)
  const targetRowWidth = Math.max(920, Math.sqrt(totalArea) * 1.24)
  const packed = new Map<string, Point>()
  let cursorX = 72
  let cursorY = 72
  let rowHeight = 0
  for (const layout of componentLayouts) {
    const boxWidth = Math.max(300, layout.width + 120)
    const boxHeight = Math.max(190, layout.height + 120)
    if (cursorX > 72 && cursorX + boxWidth > targetRowWidth) {
      cursorX = 72
      cursorY += rowHeight
      rowHeight = 0
    }
    layout.points.forEach((point, id) => packed.set(id, {
      x: cursorX + 60 + point.x - layout.minX,
      y: cursorY + 60 + point.y - layout.minY,
    }))
    cursorX += boxWidth
    rowHeight = Math.max(rowHeight, boxHeight)
  }
  return packed
}

/** L2 对象锚点相对共享锚点（L1 拓扑）的放大倍数，以全部锚点的质心为中心。 */
export const L2_ANCHOR_SCALE = 1.6

/**
 * L2 拖拽对象折回共享锚点（l1: 键）的位移除数。L2 显示 = 共享锚点绕质心放大 s 倍：
 * 锚点平移 δ 会带动质心移动 δ/n，被拖节点的显示位移为 s·δ - (s-1)·δ/n。
 * 令其等于实际拖拽量 Δ，得 δ = Δ/d，d = s - (s-1)/n。
 */
export function l2WritebackDivisor(objectCount: number): number {
  const n = Math.max(1, objectCount)
  return L2_ANCHOR_SCALE - (L2_ANCHOR_SCALE - 1) / n
}

/** L1 生成布局的对象左上角坐标（力导向中心点按卡片尺寸换算）。 */
function generatedL1ObjectPositions(workspace: Pick<StructureWorkspace, 'objectTypes' | 'linkTypes'>): Map<string, Point> {
  const centers = forceObjectLayout(workspace)
  const positions = new Map<string, Point>()
  for (const objectType of workspace.objectTypes) {
    const center = centers.get(objectType.id) ?? { x: 184, y: 112 }
    positions.set(objectType.id, {
      x: center.x - NODE_SIZE.object.width / 2,
      y: center.y - NODE_SIZE.object.height / 2,
    })
  }
  return positions
}

/**
 * 对象节点唯一的共享锚点（左上角）：优先 `l1:<objectId>`，缺省回落到 L1 生成布局。
 * L1 直接使用；L2 在此基础上放大展开；L2 拖拽对象时也按它把位移折算回 `l1:` 键。
 */
export function sharedObjectAnchors(
  workspace: Pick<StructureWorkspace, 'objectTypes' | 'linkTypes'>,
  canvasLayout: CanvasLayout | undefined,
): Map<string, Point> {
  const layout = canvasLayout ?? {}
  const anchors = new Map<string, Point>()
  const missing: string[] = []
  for (const objectType of workspace.objectTypes) {
    const saved = layout[`l1:${objectType.id}`]
    if (isFinitePoint(saved)) anchors.set(objectType.id, { x: saved.x, y: saved.y })
    else missing.push(objectType.id)
  }
  // 全部命中已保存坐标时跳过力导向（240 轮 O(n²)），有缺失才生成
  if (missing.length > 0) {
    const generated = generatedL1ObjectPositions(workspace)
    missing.forEach((id) => anchors.set(id, generated.get(id) ?? { x: 72, y: 72 }))
  }
  return anchors
}

/** 以全部锚点的质心为中心等比放大（保持 L1 的相对拓扑）。 */
export function scaleAnchorsAboutCentroid(anchors: Map<string, Point>, scale = L2_ANCHOR_SCALE): Map<string, Point> {
  let centroidX = 0
  let centroidY = 0
  anchors.forEach((anchor) => {
    centroidX += anchor.x
    centroidY += anchor.y
  })
  const count = anchors.size || 1
  centroidX /= count
  centroidY /= count
  const scaled = new Map<string, Point>()
  anchors.forEach((anchor, id) => scaled.set(id, {
    x: centroidX + (anchor.x - centroidX) * scale,
    y: centroidY + (anchor.y - centroidY) * scale,
  }))
  return scaled
}

/** L2 对象锚点：共享锚点绕质心放大，再按属性/动作簇的包围盒做碰撞消除。 */
function expandL2Anchors(anchors: Map<string, Point>, clusterGeometries: Map<string, ClusterGeometry>): Map<string, Point> {
  const expanded = scaleAnchorsAboutCentroid(anchors)
  const reserveExtent = new Map([...expanded.keys()].map((id) => [
    id,
    clusterGeometries.get(id)?.extent ?? { x: 152, y: 112 },
  ]))
  resolveClusterCollisions(expanded, [...expanded.keys()].sort(), reserveExtent)
  return expanded
}

type HandleSide = 'top' | 'right' | 'bottom' | 'left'

function nodeCenter(node: StructureNode): Point {
  const size = NODE_SIZE[node.data!.kind]
  return { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 }
}

function edgeHandleSides(source: StructureNode, target: StructureNode): [HandleSide, HandleSide] {
  if (source.id === target.id) return ['right', 'top']
  const sourceCenter = nodeCenter(source)
  const targetCenter = nodeCenter(target)
  const dx = targetCenter.x - sourceCenter.x
  const dy = targetCenter.y - sourceCenter.y
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right']
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom']
}

/** 按两端节点的相对位置挑选连接点所在的边（节点四边各有一对隐藏的 source/target 连接点）。 */
export function routeStructureEdges(edges: StructureEdge[], nodes: StructureNode[]): StructureEdge[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  return edges.map((edge) => {
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (!source || !target) return edge
    const [sourceSide, targetSide] = edgeHandleSides(source, target)
    return { ...edge, sourceHandle: `source-${sourceSide}`, targetHandle: `target-${targetSide}` }
  })
}

/** 两组边的连接点是否一致：拖动中只有换了连接边才需要替换边数组。 */
export function sameEdgeHandles(left: StructureEdge[], right: StructureEdge[]): boolean {
  if (left.length !== right.length) return false
  return left.every((edge, index) => {
    const other = right[index]
    return edge.id === other.id && edge.sourceHandle === other.sourceHandle && edge.targetHandle === other.targetHandle
  })
}

/**
 * 保存落地后的定向吸附：把本批键（`l1:` / `l2:` 前缀）对应的节点吸到重建后的位置，
 * 让碰撞让位和坐标取整马上呈现；其余节点保持屏幕上的位置。
 */
export function resyncSavedNodes(current: StructureNode[], built: StructureNode[], keys: string[]): StructureNode[] {
  const ids = new Set(keys.map((key) => key.slice(3)))
  const positions = new Map(built.map((node) => [node.id, node.position]))
  return current.map((node) => {
    if (!ids.has(node.id)) return node
    const position = positions.get(node.id)
    return position ? { ...node, position: { ...position } } : node
  })
}

/** 详情/哨兵面板是盖在画布右缘的 340px 浮层（含右边距与间隙约 364px）。 */
export const STRUCTURE_PANEL_RESERVED_WIDTH = 364

/** 流坐标系下的节点包围盒。 */
export interface PanelYieldBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 面板让位：选中元素被右缘面板挡住时，保持当前缩放，把元素平移到面板左侧剩余可视区的中心；
 * 没被挡住返回 null。窄画布下面板预留宽度最多算画布宽的一半。
 */
export function computePanelYieldViewport(input: {
  canvasWidth: number
  canvasHeight: number
  /** 当前视口平移量（viewport.x）。 */
  viewX: number
  zoom: number
  boxes: PanelYieldBox[]
  panelReservedWidth?: number
}): { x: number; y: number; zoom: number } | null {
  const { canvasWidth, canvasHeight, viewX, zoom, boxes } = input
  if (!boxes.length || !(canvasWidth > 0) || !(canvasHeight > 0) || !(zoom > 0)) return null
  const reserved = input.panelReservedWidth ?? STRUCTURE_PANEL_RESERVED_WIDTH
  const panelLeft = canvasWidth - Math.min(reserved, canvasWidth / 2)
  if (!boxes.some((box) => viewX + (box.x + box.width) * zoom > panelLeft)) return null
  const centers = boxes.map((box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 }))
  const centerX = (Math.min(...centers.map((center) => center.x)) + Math.max(...centers.map((center) => center.x))) / 2
  const centerY = (Math.min(...centers.map((center) => center.y)) + Math.max(...centers.map((center) => center.y))) / 2
  return { x: panelLeft / 2 - centerX * zoom, y: canvasHeight / 2 - centerY * zoom, zoom }
}

/** 同一对对象之间的多条关系（不分方向）按 34px 间距对称错开。 */
function offsetParallelRelations(edges: StructureEdge[]): StructureEdge[] {
  const relationGroups = new Map<string, StructureEdge[]>()
  edges.filter((edge) => edge.data?.kind === 'relation').forEach((edge) => {
    const key = [edge.source, edge.target].sort().join('::')
    relationGroups.set(key, [...(relationGroups.get(key) ?? []), edge])
  })
  const offsets = new Map<string, number>()
  relationGroups.forEach((items) => {
    items.forEach((edge, index) => offsets.set(edge.id, (index - (items.length - 1) / 2) * 34))
  })
  return edges.map((edge): StructureEdge => ({ ...edge, data: { ...edge.data!, offset: offsets.get(edge.id) ?? 0 } }))
}

export interface StructureLayoutOptions {
  ignoreSaved?: boolean
}

export function buildStructureGraph(
  workspace: Pick<StructureWorkspace, 'objectTypes' | 'linkTypes' | 'actions' | 'canvasLayout'>,
  level: StructureLevel = 2,
  options: StructureLayoutOptions = {},
): { nodes: StructureNode[]; edges: StructureEdge[] } {
  const nodes: StructureNode[] = []
  const edges: StructureEdge[] = []
  const actionCount = new Map<string, number>()
  for (const action of workspace.actions) actionCount.set(action.object_type_id, (actionCount.get(action.object_type_id) ?? 0) + 1)

  for (const objectType of workspace.objectTypes) {
    nodes.push({
      id: objectType.id,
      type: 'structure',
      position: { x: 0, y: 0 },
      data: {
        kind: 'object',
        entityId: objectType.id,
        label: objectType.display_name || objectType.name,
        technicalName: objectType.name,
        subtitle: `${objectType.properties.length} 个属性 · ${actionCount.get(objectType.id) ?? 0} 个动作`,
      },
    })
    if (level !== 2) continue
    for (const property of objectType.properties) {
      const id = propertyNodeId(objectType.id, property)
      nodes.push({
        id,
        type: 'structure',
        position: { x: 0, y: 0 },
        data: {
          kind: 'property',
          entityId: property.id || property.name,
          parentObjectId: objectType.id,
          label: property.display_name || property.name,
          technicalName: property.name,
          subtitle: `${property.type || 'unknown'}${property.required ? ' · 必填' : ''}${property.source === 'computed' ? ' · 派生' : ''}`,
        },
      })
      edges.push({ id: `owns:${id}`, source: objectType.id, target: id, type: 'structure', selectable: false, data: { kind: 'property', offset: 0 } })
    }
  }

  if (level === 2) {
    for (const action of workspace.actions) {
      const id = actionNodeId(action.id)
      nodes.push({
        id,
        type: 'structure',
        position: { x: 0, y: 0 },
        data: {
          kind: 'action',
          entityId: action.id,
          parentObjectId: action.object_type_id,
          label: action.display_name || action.name,
          technicalName: action.name,
          subtitle: `${action.rules.length} 条规则${action.requires_approval ? ' · 需审批' : ''}`,
        },
      })
      edges.push({ id: `acts:${id}`, source: action.object_type_id, target: id, type: 'structure', selectable: false, data: { kind: 'action', offset: 0 } })
    }
  }

  for (const link of workspace.linkTypes) {
    edges.push({
      id: relationEdgeId(link.id),
      source: link.source_object_type_id,
      target: link.target_object_type_id,
      type: 'structure',
      data: { kind: 'relation', entityId: link.id, label: link.display_name || link.name, offset: 0 },
    })
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const clusterGeometries = new Map<string, ClusterGeometry>()
  for (const objectType of workspace.objectTypes) {
    clusterGeometries.set(objectType.id, clusterGeometry(
      objectType.properties.map((property) => propertyNodeId(objectType.id, property)),
      workspace.actions.filter((action) => action.object_type_id === objectType.id).map((action) => actionNodeId(action.id)),
    ))
  }
  // 对象位置只有一套共享锚点：L1 直接用，L2 在其上放大展开；历史写入的 l2:<objectId> 不再生效
  const savedLayout = options.ignoreSaved ? undefined : workspace.canvasLayout
  const anchors = sharedObjectAnchors(workspace, savedLayout)
  const objectPositions = level === 2 ? expandL2Anchors(anchors, clusterGeometries) : anchors
  const generated = new Map<string, Point>()
  for (const objectType of workspace.objectTypes) {
    const topLeft = objectPositions.get(objectType.id) ?? { x: 72, y: 72 }
    generated.set(objectType.id, topLeft)
    if (level !== 2) continue
    const center = { x: topLeft.x + NODE_SIZE.object.width / 2, y: topLeft.y + NODE_SIZE.object.height / 2 }
    clusterGeometries.get(objectType.id)?.childOffsets.forEach((offset, id) => {
      const node = nodeById.get(id)
      if (!node) return
      const size = NODE_SIZE[node.data!.kind]
      generated.set(id, { x: center.x + offset.x - size.width / 2, y: center.y + offset.y - size.height / 2 })
    })
  }
  const layout = workspace.canvasLayout ?? {}
  const positioned = nodes.map((node) => {
    // L2 对象锚点完全由共享锚点派生；l2:property: / l2:action: 的手动覆盖保留
    const saved = options.ignoreSaved || (level === 2 && node.data!.kind === 'object')
      ? undefined
      : layout[`l${level}:${node.id}`]
    return { ...node, position: isFinitePoint(saved) ? { x: saved.x, y: saved.y } : generated.get(node.id) ?? { x: 72, y: 72 } }
  })
  return { nodes: positioned, edges: routeStructureEdges(offsetParallelRelations(edges), positioned) }
}

// ============================================================
// 依赖高亮
// ============================================================

function containsFunctionReference(value: unknown, functionId: string): boolean {
  if (value === functionId) return true
  if (Array.isArray(value)) return value.some((item) => containsFunctionReference(item, functionId))
  if (!value || typeof value !== 'object') return false
  return Object.entries(value as Record<string, unknown>).some(([key, child]) =>
    (key.toLowerCase().includes('function') && child === functionId) || containsFunctionReference(child, functionId))
}

/** 直接使用某函数的对象（目标对象）、属性（computed 来源）与动作（目标动作 / 校验函数 / 规则引用）。 */
export function functionUsage(workspace: Pick<StructureWorkspace, 'objectTypes' | 'actions' | 'functions'>, functionId: string): HighlightSet {
  const result = emptyHighlight()
  const fn = workspace.functions.find((item) => item.id === functionId)
  if (!fn) return result
  let objectCount = 0
  let propertyCount = 0
  let actionCount = 0

  if (fn.target_object_type_id) {
    result.nodes.add(fn.target_object_type_id)
    objectCount += 1
  }
  for (const objectType of workspace.objectTypes) {
    for (const property of objectType.properties) {
      if (property.function_id !== functionId) continue
      const nodeId = propertyNodeId(objectType.id, property)
      result.nodes.add(nodeId)
      result.contextNodes.add(objectType.id)
      result.edges.add(`owns:${nodeId}`)
      propertyCount += 1
    }
  }
  for (const action of workspace.actions) {
    if (action.id !== fn.target_action_id && action.validation_function_id !== functionId && !containsFunctionReference(action.rules, functionId)) continue
    const nodeId = actionNodeId(action.id)
    result.nodes.add(nodeId)
    result.contextNodes.add(action.object_type_id)
    result.edges.add(`acts:${nodeId}`)
    actionCount += 1
  }
  result.summary = `${fn.display_name || fn.name}：${objectCount} 个对象、${propertyCount} 个属性、${actionCount} 个动作直接使用`
  return result
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 哨兵覆盖：绑定对象、连接关系、条件/过滤/参数模板引用到的属性、处置动作；主别名对象单独标记。 */
export function sentinelUsage(workspace: Pick<StructureWorkspace, 'objectTypes' | 'actions' | 'sentinels'>, sentinelId: string): HighlightSet {
  const result = emptyHighlight()
  const sentinel = workspace.sentinels.find((item) => item.id === sentinelId)
  if (!sentinel) return result

  const aliasMap = new Map<string, string>()
  const bindingFilters: string[] = []
  const primaryAlias = sentinel.primary_alias || sentinel.bindings[0]?.alias
  for (const binding of sentinel.bindings) {
    aliasMap.set(binding.alias, binding.object_type_id)
    result.nodes.add(binding.object_type_id)
    if (binding.filter) bindingFilters.push(binding.filter)
    if (binding.alias === primaryAlias) result.primaryNodes.add(binding.object_type_id)
  }
  for (const link of sentinel.links) result.edges.add(relationEdgeId(link.link_type_id))

  const propertyNodes = new Set<string>()
  const addProperty = (alias: unknown, propertyName: unknown) => {
    if (typeof alias !== 'string' || typeof propertyName !== 'string') return
    const objectId = aliasMap.get(alias)
    const object = workspace.objectTypes.find((item) => item.id === objectId)
    const property = object?.properties.find((item) => item.id === propertyName || item.name === propertyName)
    if (!object || !property) return
    const id = propertyNodeId(object.id, property)
    propertyNodes.add(id)
    result.nodes.add(id)
    result.contextNodes.add(object.id)
    result.edges.add(`owns:${id}`)
  }
  for (const row of sentinel.condition_rows ?? []) {
    addProperty(row.left_alias, row.left_prop)
    if (row.right_kind === 'property') addProperty(row.right_alias, row.right_prop)
  }

  const condition = [sentinel.condition ?? '', ...bindingFilters].join(' ')
  aliasMap.forEach((objectId, alias) => {
    const object = workspace.objectTypes.find((item) => item.id === objectId)
    object?.properties.forEach((property) => {
      if (new RegExp(`\\b${escapeRegExp(alias)}\\.${escapeRegExp(property.name)}\\b`).test(condition)) addProperty(alias, property.name)
    })
  })

  const visitParameter = (value: unknown): void => {
    if (typeof value === 'string') {
      const match = value.match(/^\{\{\s*([A-Za-z_][A-Za-z0-9_]*|primary|target)\.([A-Za-z_][A-Za-z0-9_]*|id)\s*\}\}$/)
      if (match && match[2] !== 'id') addProperty(match[1] === 'primary' || match[1] === 'target' ? primaryAlias : match[1], match[2])
      return
    }
    if (Array.isArray(value)) {
      value.forEach(visitParameter)
      return
    }
    if (!value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    const source = String(record.source_type ?? record.source ?? '')
    if (source === 'property' || source === 'match' || source === 'match_property') {
      addProperty(record.alias, record.property ?? record.source_value)
    }
    Object.values(record).forEach(visitParameter)
  }
  visitParameter(sentinel.action_parameters)

  for (const actionId of sentinel.action_ids) {
    const action = workspace.actions.find((item) => item.id === actionId)
    if (!action) continue
    const id = actionNodeId(action.id)
    result.nodes.add(id)
    result.contextNodes.add(action.object_type_id)
    result.edges.add(`acts:${id}`)
  }
  result.summary = `${sentinel.display_name || sentinel.name}：覆盖 ${aliasMap.size} 个对象、${result.edges.size - propertyNodes.size} 个关系/动作连接、${propertyNodes.size} 个条件属性、${sentinel.action_ids.length} 个动作`
  return result
}

// ============================================================
// 数据整形：哨兵合并、搜索
// ============================================================

/** 发布内置哨兵在前、助手动态哨兵在后；同 id 以发布内置为准。 */
export function mergeSentinels(release: Sentinel[], dynamic: DynamicSentinel[]): StructureSentinel[] {
  const builtin: StructureSentinel[] = release.map((item) => ({ ...item, origin: item.origin ?? 'release_builtin' }))
  const known = new Set(builtin.map((item) => item.id))
  const assistant: StructureSentinel[] = dynamic
    .filter((item) => !known.has(item.id))
    .map((item) => ({ ...item, origin: 'assistant_dynamic' }))
  return [...builtin, ...assistant]
}

export type SearchKind = 'object' | 'relation' | 'property' | 'action'

export interface SearchResult {
  /** 画布元素 id：对象/属性/动作为节点 id，关系为边 id。 */
  id: string
  kind: SearchKind
  label: string
  technicalName: string
  context?: string
}

export const SEARCH_KIND_LABEL: Record<SearchKind, string> = {
  object: '对象实体',
  relation: '实体关系',
  property: '实体属性',
  action: '执行动作',
}

export function objectDisplayName(workspace: Pick<StructureWorkspace, 'objectTypes'>, id: string): string {
  const item = workspace.objectTypes.find((objectType) => objectType.id === id)
  return item?.display_name || item?.name || id
}

/** L1 只能搜对象与关系；L2 再加属性与动作。 */
export function buildSearchIndex(
  workspace: Pick<StructureWorkspace, 'objectTypes' | 'linkTypes' | 'actions'>,
  level: StructureLevel,
): SearchResult[] {
  const objects = workspace.objectTypes.map((item): SearchResult => ({ id: item.id, kind: 'object', label: item.display_name || item.name, technicalName: item.name }))
  const relations = workspace.linkTypes.map((item): SearchResult => ({
    id: relationEdgeId(item.id),
    kind: 'relation',
    label: item.display_name || item.name,
    technicalName: item.name,
    context: `${objectDisplayName(workspace, item.source_object_type_id)} → ${objectDisplayName(workspace, item.target_object_type_id)}`,
  }))
  if (level === 1) return [...objects, ...relations]
  const properties = workspace.objectTypes.flatMap((objectType) => objectType.properties.map((property): SearchResult => ({
    id: propertyNodeId(objectType.id, property),
    kind: 'property',
    label: property.display_name || property.name,
    technicalName: property.name,
    context: objectType.display_name || objectType.name,
  })))
  const actions = workspace.actions.map((item): SearchResult => ({
    id: actionNodeId(item.id),
    kind: 'action',
    label: item.display_name || item.name,
    technicalName: item.name,
    context: objectDisplayName(workspace, item.object_type_id),
  }))
  return [...objects, ...relations, ...properties, ...actions]
}

export const SEARCH_LIMIT = 8

export function filterSearch(index: SearchResult[], query: string, limit = SEARCH_LIMIT): SearchResult[] {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return []
  return index
    .filter((item) => `${item.label} ${item.technicalName} ${item.context ?? ''}`.toLocaleLowerCase().includes(term))
    .slice(0, limit)
}

/** 函数体为空或显式停用都算未启用；body 缺省（老快照）不算。 */
export function isFunctionDisabled(fn: Pick<OntologyFunction, 'enabled' | 'body'>): boolean {
  return fn.enabled === false || (fn.body !== undefined && !fn.body.trim())
}

/** 计算函数选择器的元信息（照参考 functionDependencyMeta）：布尔表达式是校验，其余是派生。 */
export function functionDependencyMeta(fn: Pick<OntologyFunction, 'language' | 'return_type' | 'enabled' | 'body'>): string {
  const validation = fn.language === 'expression' && fn.return_type === 'boolean'
  return [validation ? '校验表达式' : '派生表达式', isFunctionDisabled(fn) ? '未启用' : null].filter(Boolean).join(' · ')
}

/** 哨兵选择器的元信息（照参考）：状态 · 触发方式；内置哨兵启用时不报状态。 */
export function sentinelDependencyMeta(
  sentinel: Pick<StructureSentinel, 'origin' | 'enabled' | 'validation_report' | 'trial_current' | 'on_schedule' | 'on_change'>,
): string {
  let state: string | null
  if (sentinel.origin === 'assistant_dynamic') {
    if (sentinel.validation_report?.passed === false) state = '版本不兼容'
    else if (sentinel.trial_current === false) state = '待试跑'
    else state = sentinel.enabled === false ? '已停用' : '已启用'
  } else {
    state = sentinel.enabled === false ? '已停用' : null
  }
  const trigger = sentinel.on_schedule ? '定时扫描' : sentinel.on_change ? '变更触发' : '规则触发'
  return [state, trigger].filter(Boolean).join(' · ')
}

// ============================================================
// 高亮装饰：节点/边的强调与压暗（节点组件通过 inject 读取，不改节点数组）
// ============================================================

export interface SearchFocus {
  type: 'node' | 'edge'
  id: string
  /** 一并保留不压暗的节点：边的两端，或属性/动作所属对象。 */
  context: string[]
}

export interface StructureDecor {
  /** 有任何高亮时，没被强调的元素一律压暗。 */
  active: boolean
  nodes: Map<string, StructureEmphasis>
  edges: Map<string, StructureEmphasis>
  /** 不强调也不压暗的边（搜索对象时与它相连的关系）。 */
  keepEdges: Set<string>
}

export function decorateStructure(
  dependency: HighlightSet | null,
  searchFocus: SearchFocus | null,
  edges: Array<Pick<StructureEdge, 'id' | 'source' | 'target'>>,
): StructureDecor {
  const nodes = new Map<string, StructureEmphasis>()
  const edgeMap = new Map<string, StructureEmphasis>()
  const keepEdges = new Set<string>()
  if (dependency) {
    // 优先级从低到高写入：context < dependency < primary
    dependency.contextNodes.forEach((id) => nodes.set(id, 'context'))
    dependency.nodes.forEach((id) => nodes.set(id, 'dependency'))
    dependency.primaryNodes.forEach((id) => nodes.set(id, 'primary'))
    dependency.edges.forEach((id) => edgeMap.set(id, 'dependency'))
  } else if (searchFocus) {
    searchFocus.context.forEach((id) => nodes.set(id, 'context'))
    if (searchFocus.type === 'node') {
      nodes.set(searchFocus.id, 'search')
      if (searchFocus.context.length === 0) {
        edges.forEach((edge) => {
          if (edge.source === searchFocus.id || edge.target === searchFocus.id) keepEdges.add(edge.id)
        })
      }
    } else {
      edgeMap.set(searchFocus.id, 'search')
    }
  }
  return { active: Boolean(dependency || searchFocus), nodes, edges: edgeMap, keepEdges }
}

// ============================================================
// 详情选择
// ============================================================

/** 详情面板当前展示的元素；id 是实体 id（属性为 property.id || name）。 */
export interface DetailSelection {
  kind: SearchKind
  id: string
  parentObjectId?: string
}

/** 选择对应的画布元素 id，用于节点/边的选中描边。 */
export function selectionElementId(selection: DetailSelection | null): { nodeId: string | null; edgeId: string | null } {
  if (!selection) return { nodeId: null, edgeId: null }
  switch (selection.kind) {
    case 'relation':
      return { nodeId: null, edgeId: relationEdgeId(selection.id) }
    case 'property':
      return { nodeId: selection.parentObjectId ? `property:${selection.parentObjectId}:${selection.id}` : null, edgeId: null }
    case 'action':
      return { nodeId: actionNodeId(selection.id), edgeId: null }
    default:
      return { nodeId: selection.id, edgeId: null }
  }
}

/** 画布节点 → 详情选择。 */
export function nodeSelection(data: Pick<StructureNodeData, 'kind' | 'entityId' | 'parentObjectId'>): DetailSelection {
  if (data.kind === 'object') return { kind: 'object', id: data.entityId }
  return { kind: data.kind, id: data.entityId, parentObjectId: data.parentObjectId }
}

/** 对象依赖的函数：以它为目标、为其属性派生、或校验其动作的函数。 */
export function objectFunctions(
  workspace: Pick<StructureWorkspace, 'objectTypes' | 'actions' | 'functions'>,
  objectId: string,
): OntologyFunction[] {
  const object = workspace.objectTypes.find((item) => item.id === objectId)
  const actions = workspace.actions.filter((item) => item.object_type_id === objectId)
  const ids = new Set<string>()
  object?.properties.forEach((property) => {
    if (property.function_id) ids.add(property.function_id)
  })
  actions.forEach((action) => {
    if (action.validation_function_id) ids.add(action.validation_function_id)
  })
  return workspace.functions.filter((fn) =>
    fn.target_object_type_id === objectId
    || ids.has(fn.id)
    || (fn.target_action_id !== undefined && actions.some((action) => action.id === fn.target_action_id)))
}

/** 对象依赖的哨兵：绑定范围里包含该对象的哨兵。 */
export function objectSentinels(workspace: Pick<StructureWorkspace, 'sentinels'>, objectId: string): StructureSentinel[] {
  return workspace.sentinels.filter((sentinel) =>
    (sentinel.bindings ?? []).some((binding) => binding.object_type_id === objectId),
  )
}
