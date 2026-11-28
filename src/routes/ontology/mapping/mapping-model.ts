// 映射工作台的纯逻辑：画布节点 / 连线的构建、连线校验、自动布局与保存前校验。不依赖组件，便于单测。

import type { Edge, Node } from '@xyflow/vue'
import type {
  CanvasLayout,
  CanvasPosition,
  CuratedDataset,
  CuratedDatasetStatus,
  DatasetOverviewItem,
  DatasetSchemaColumn,
  LinkType,
  MappingFieldBag,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
} from '@/interfaces/ontology/model'
import { typeLabel, typesCompatible } from './mapping-types'
import { resolveObjectMappingPrimaryKey } from './object-mapping-primary-key'

// ---------- 类型 ----------

export type DatasetSource = 'curated' | 'manual'

export interface MappingDataset {
  id: string
  name: string
  source: DatasetSource
  /** 成品数据集的审核状态；人工数据集没有审核流，恒为 null。 */
  reviewStatus: CuratedDatasetStatus | null
  rows: number | null
  primaryKeyColumns: string[]
  columns: DatasetSchemaColumn[]
}

export type DatasetNodeData = { kind: 'dataset'; dataset: MappingDataset }
export type ObjectNodeData = { kind: 'object'; object: ObjectType }
export type RelationNodeData = {
  kind: 'relation'
  relation: LinkType
  sourceName: string
  targetName: string
  /** 两个外键端口对应的属性（端点对象的主键），用来判定类型兼容。 */
  sourceKey: OntologyProperty | null
  targetKey: OntologyProperty | null
}
export type MappingNodeData = DatasetNodeData | ObjectNodeData | RelationNodeData
export type MappingNodeKind = MappingNodeData['kind']
export type MappingNode = Node<MappingNodeData, MappingNodeKind>

export type MappingEdgeData = { kind: 'object' | 'relation'; issue: string | null }
export type MappingEdge = Edge<MappingEdgeData, 'mapping'>

export interface MappingWorkspaceInput {
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
  canvasLayout?: CanvasLayout
}

/** 连线的最小形状：xyflow 的 Connection 与 Edge 都满足（Edge 的端口 id 是可选的）。 */
export type MappingWire = { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }
type WireLike = MappingWire

// ---------- 常量 ----------

export const REL_SOURCE = '__relation_source__'
export const REL_TARGET = '__relation_target__'
/** saveLayout 只收 l1: / l2: 开头的键；加 mapping: 段，避免和图谱编辑器的 L2 节点撞键。 */
export const LAYOUT_KEY_PREFIX = 'l2:mapping:'
export const NODE_WIDTH = 240
export const NODE_HEADER_HEIGHT = 46
export const NODE_ROW_HEIGHT = 30
const LANE_X: Record<MappingNodeKind, number> = { dataset: 0, object: 380, relation: 760 }
const LANE_TOP = 0
const LANE_GAP = 32
const MANAGED_HIDDEN_KEYS = new Set(['__primary_key__', '__auto_apply_on_review__', '__auto_apply_on_version__'])

// ---------- 基础工具 ----------

export function isHiddenKey(key: string): boolean {
  return key.startsWith('__')
}

export function splitPrimaryKey(value: string | null | undefined): string[] {
  return (value ?? '').split(',').map((item) => item.trim()).filter(Boolean)
}

/** 计算属性由函数求值，不接数据列。 */
export function storedProperties(properties: OntologyProperty[] | undefined): OntologyProperty[] {
  return (properties ?? []).filter((item) => item.source !== 'computed')
}

/** fieldMapping 里用户可见的「属性 → 列」部分。 */
export function visibleFieldMapping(bag: MappingFieldBag | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(bag ?? {})) {
    if (!isHiddenKey(key) && typeof value === 'string') result[key] = value
  }
  return result
}

export function toNodeId(kind: MappingNodeKind, id: string): string {
  return `${kind}:${id}`
}

export function parseNodeId(value: string): { kind: MappingNodeKind; id: string } | null {
  const match = /^(dataset|object|relation):(.+)$/.exec(value)
  return match ? { kind: match[1] as MappingNodeKind, id: match[2] } : null
}

/** 路由 focus 参数（object:<id> / link:<id>）换成画布节点 id。 */
export function focusToNodeId(focus: unknown): string | null {
  if (typeof focus !== 'string') return null
  const match = /^(object|link|relation):(.+)$/.exec(focus)
  if (!match) return null
  return toNodeId(match[1] === 'object' ? 'object' : 'relation', match[2])
}

export function mappingTargetId(mapping: OntologyMapping, objectTypes: ObjectType[]): string | null {
  if (mapping.targetObjectTypeId) return objectTypes.some((item) => item.id === mapping.targetObjectTypeId) ? mapping.targetObjectTypeId : null
  return objectTypes.find((item) => item.name === mapping.entityClass)?.id ?? null
}

export function linkMappingFor(linkType: LinkType, linkMappings: OntologyLinkMapping[]): OntologyLinkMapping | undefined {
  return linkMappings.find((item) => item.linkTypeId === linkType.id)
    ?? linkMappings.find((item) => !item.linkTypeId && (item.relationType === linkType.name || item.relationType === linkType.displayName))
}

export function referencedDatasetIds(workspace: Pick<MappingWorkspaceInput, 'mappings' | 'linkMappings'>): Set<string> {
  const ids = new Set<string>()
  for (const item of workspace.mappings) if (item.curatedDatasetId) ids.add(item.curatedDatasetId)
  for (const item of workspace.linkMappings) {
    for (const id of [item.srcDatasetId, item.tgtDatasetId, item.edgeDatasetId]) if (id) ids.add(id)
  }
  return ids
}

/**
 * 资产列表只放成品数据集和人工数据集（同步落地表要先经流水线加工）。
 * 未审核通过的成品数据集默认不列出，但已被映射引用的要留着，否则审核期间映射链路会凭空消失。
 */
export function buildMappingDatasets(
  curated: CuratedDataset[],
  overview: DatasetOverviewItem[],
  referenced: ReadonlySet<string>,
): Omit<MappingDataset, 'columns'>[] {
  const result = new Map<string, Omit<MappingDataset, 'columns'>>()
  for (const item of curated) {
    if (item.status !== 'approved' && !referenced.has(item.id)) continue
    result.set(item.id, {
      id: item.id,
      name: item.name,
      source: 'curated',
      reviewStatus: item.status,
      rows: item.row_count,
      primaryKeyColumns: splitPrimaryKey(item.primary_key),
    })
  }
  for (const item of overview) {
    if (item.source !== 'upload' && item.source !== 'manual') continue
    result.set(item.id, {
      id: item.id,
      name: item.name,
      source: 'manual',
      reviewStatus: null,
      rows: item.rowcount,
      primaryKeyColumns: splitPrimaryKey(item.primary_key),
    })
  }
  return [...result.values()]
}

// ---------- 节点 ----------

function keyPropertyOf(object: ObjectType | undefined): OntologyProperty | null {
  if (!object) return null
  return object.properties.find((item) => item.name === object.primaryKey || item.id === object.primaryKey)
    ?? storedProperties(object.properties)[0]
    ?? null
}

export function createDatasetNode(dataset: MappingDataset, position: CanvasPosition): MappingNode {
  return { id: toNodeId('dataset', dataset.id), type: 'dataset', position, data: { kind: 'dataset', dataset } }
}

export function createObjectNode(object: ObjectType, position: CanvasPosition): MappingNode {
  return { id: toNodeId('object', object.id), type: 'object', position, data: { kind: 'object', object } }
}

export function createRelationNode(relation: LinkType, objectTypes: ObjectType[], position: CanvasPosition): MappingNode {
  const source = objectTypes.find((item) => item.id === relation.sourceObjectTypeId)
  const target = objectTypes.find((item) => item.id === relation.targetObjectTypeId)
  return {
    id: toNodeId('relation', relation.id),
    type: 'relation',
    position,
    data: {
      kind: 'relation',
      relation,
      sourceName: source?.displayName ?? relation.sourceObjectTypeId,
      targetName: target?.displayName ?? relation.targetObjectTypeId,
      sourceKey: keyPropertyOf(source),
      targetKey: keyPropertyOf(target),
    },
  }
}

export function nodeLabel(node: MappingNode | undefined): string {
  if (!node) return '未知节点'
  if (node.data.kind === 'dataset') return node.data.dataset.name
  if (node.data.kind === 'object') return node.data.object.displayName || node.data.object.name
  return node.data.relation.displayName || node.data.relation.name
}

export function sourceColumn(node: MappingNode | undefined, handle: string | null | undefined): DatasetSchemaColumn | undefined {
  if (!node || node.data.kind !== 'dataset' || !handle) return undefined
  return node.data.dataset.columns.find((item) => item.name === handle)
}

export function targetProperty(node: MappingNode | undefined, handle: string | null | undefined): OntologyProperty | undefined {
  if (!node || !handle) return undefined
  if (node.data.kind === 'object') return storedProperties(node.data.object.properties).find((item) => item.name === handle)
  if (node.data.kind !== 'relation') return undefined
  if (handle === REL_SOURCE) return node.data.sourceKey ?? undefined
  if (handle === REL_TARGET) return node.data.targetKey ?? undefined
  return storedProperties(node.data.relation.properties).find((item) => item.name === handle)
}

export function targetHandleLabel(node: MappingNode | undefined, handle: string | null | undefined): string {
  if (handle === REL_SOURCE) return '源对象外键'
  if (handle === REL_TARGET) return '目标对象外键'
  const property = targetProperty(node, handle)
  return property?.displayName || property?.name || handle || '未知属性'
}

// ---------- 连线 ----------

/** 已存在连线的问题（数据源字段缺失、类型不兼容等）；无问题返回 null。 */
export function edgeIssue(edge: WireLike, nodeById: ReadonlyMap<string, MappingNode>): string | null {
  const source = nodeById.get(edge.source)
  const target = nodeById.get(edge.target)
  if (!source || !target || source.data.kind !== 'dataset' || target.data.kind === 'dataset') return '映射端点已不存在'
  const column = sourceColumn(source, edge.sourceHandle)
  if (!column) return `数据集「${source.data.dataset.name}」中没有字段 ${edge.sourceHandle ?? ''}`
  const property = targetProperty(target, edge.targetHandle)
  if (!property) return '本体目标属性已不存在'
  if (!typesCompatible(column.type, property.type)) {
    return `类型不兼容：字段 ${column.name}（${typeLabel(column.type)}）→「${targetHandleLabel(target, edge.targetHandle)}」（${typeLabel(property.type)}）`
  }
  return null
}

/** 新连线的校验；能连返回 null，否则返回给用户看的原因。顺序：方向 → 类型 → 目标已占用 → 重复。 */
export function validateConnection(
  connection: WireLike,
  nodeById: ReadonlyMap<string, MappingNode>,
  edges: readonly WireLike[],
): string | null {
  const source = nodeById.get(connection.source)
  const target = nodeById.get(connection.target)
  if (!source || !target || source.data.kind !== 'dataset' || target.data.kind === 'dataset' || !connection.sourceHandle || !connection.targetHandle) {
    return '请从数据集字段连到本体属性或关系外键'
  }
  const column = sourceColumn(source, connection.sourceHandle)
  const property = targetProperty(target, connection.targetHandle)
  if (!column || !property) return '端口已不存在，请刷新后重试'
  const propertyLabel = targetHandleLabel(target, connection.targetHandle)
  if (!typesCompatible(column.type, property.type)) {
    return `类型不兼容：字段 ${column.name}（${typeLabel(column.type)}）不能连到「${propertyLabel}」（${typeLabel(property.type)}）`
  }
  if (edges.some((edge) => edge.target === connection.target && edge.targetHandle === connection.targetHandle)) {
    return `「${propertyLabel}」已有连线，请先删除原连线`
  }
  if (edges.some((edge) => edge.source === connection.source && edge.target === connection.target && edge.sourceHandle === connection.sourceHandle)) {
    return `字段 ${column.name} 已连到「${nodeLabel(target)}」，同一字段不能重复连到同一个本体元素`
  }
  return null
}

export function createEdge(wire: WireLike, nodeById: ReadonlyMap<string, MappingNode>, id: string): MappingEdge {
  const kind = wire.target.startsWith('relation:') ? 'relation' : 'object'
  const issue = edgeIssue(wire, nodeById)
  // 箭头颜色跟连线一致；xyflow 把 color 写进内联 style，可以直接用主题变量
  const color = issue ? 'var(--status-error)' : kind === 'relation' ? 'var(--status-warning)' : 'var(--status-info)'
  return {
    id,
    type: 'mapping',
    source: wire.source,
    target: wire.target,
    sourceHandle: wire.sourceHandle,
    targetHandle: wire.targetHandle,
    markerEnd: { type: 'arrowclosed', color, width: 14, height: 14 },
    data: { kind, issue },
  }
}

/** 连线悬停标签：「列名 → 属性显示名」。 */
export function describeEdge(edge: WireLike, nodeById: ReadonlyMap<string, MappingNode>): string {
  return `${edge.sourceHandle ?? '字段'} → ${targetHandleLabel(nodeById.get(edge.target), edge.targetHandle)}`
}

/** 判断未保存改动用的签名：只看连线和自动灌入开关，节点位置和空节点不影响映射。 */
export function canvasSignature(edges: readonly WireLike[], autoApply: ReadonlySet<string>): string {
  const wires = edges.map((edge) => `${edge.source}|${edge.sourceHandle}|${edge.target}|${edge.targetHandle}`).sort()
  return JSON.stringify([wires, [...autoApply].sort()])
}

// ---------- 布局 ----------

type LayoutNode = Pick<MappingNode, 'id' | 'position' | 'data' | 'measured'>

export function estimateNodeHeight(node: LayoutNode): number {
  if (node.measured?.height) return node.measured.height
  const rows = node.data.kind === 'dataset'
    ? node.data.dataset.columns.length
    : node.data.kind === 'object'
      ? storedProperties(node.data.object.properties).length
      : 2 + storedProperties(node.data.relation.properties).length
  return NODE_HEADER_HEIGHT + Math.max(rows, 1) * NODE_ROW_HEIGHT
}

/** 新加的节点放在所在列的最下方。 */
export function nextLanePosition(nodes: readonly LayoutNode[], kind: MappingNodeKind): CanvasPosition {
  const y = nodes
    .filter((node) => node.data.kind === kind)
    .reduce((bottom, node) => Math.max(bottom, node.position.y + estimateNodeHeight(node) + LANE_GAP), LANE_TOP)
  return { x: LANE_X[kind], y }
}

/** 三列：数据集 | 对象 | 关系；对象尽量与它的数据集对齐，关系对齐到外键数据集的平均高度。 */
export function autoLayout(nodes: readonly LayoutNode[], edges: readonly WireLike[]): Map<string, CanvasPosition> {
  const positions = new Map<string, CanvasPosition>()
  let datasetY = LANE_TOP
  for (const node of nodes.filter((item) => item.data.kind === 'dataset')) {
    positions.set(node.id, { x: LANE_X.dataset, y: datasetY })
    datasetY += estimateNodeHeight(node) + LANE_GAP
  }
  let objectY = LANE_TOP
  for (const node of nodes.filter((item) => item.data.kind === 'object')) {
    const anchor = edges.find((edge) => edge.target === node.id && positions.has(edge.source))
    objectY = Math.max(objectY, anchor ? positions.get(anchor.source)!.y : objectY)
    positions.set(node.id, { x: LANE_X.object, y: objectY })
    objectY += estimateNodeHeight(node) + LANE_GAP
  }
  let relationY = LANE_TOP
  for (const node of nodes.filter((item) => item.data.kind === 'relation')) {
    const anchors = edges
      .filter((edge) => edge.target === node.id)
      .map((edge) => positions.get(edge.source)?.y)
      .filter((y): y is number => y !== undefined)
    const desired = anchors.length ? anchors.reduce((sum, y) => sum + y, 0) / anchors.length : relationY
    relationY = Math.max(relationY, desired)
    positions.set(node.id, { x: LANE_X.relation, y: relationY })
    relationY += estimateNodeHeight(node) + LANE_GAP
  }
  return positions
}

export function layoutKey(nodeId: string): string {
  return `${LAYOUT_KEY_PREFIX}${nodeId}`
}

// ---------- 从快照构建画布 ----------

interface Lookups {
  objectTypes: ObjectType[]
  objectById: Map<string, ObjectType>
  datasetById: Map<string, MappingDataset>
}

function lookups(workspace: MappingWorkspaceInput, datasets: MappingDataset[]): Lookups {
  return {
    objectTypes: workspace.objectTypes,
    objectById: new Map(workspace.objectTypes.map((item) => [item.id, item])),
    datasetById: new Map(datasets.map((item) => [item.id, item])),
  }
}

/** 能画到画布上的对象映射：数据集在资产列表里，目标对象能解析出来。其余映射保存时原样保留。 */
function objectMappingParts(mapping: OntologyMapping, ctx: Lookups): { dataset: MappingDataset; object: ObjectType } | null {
  const objectId = mappingTargetId(mapping, ctx.objectTypes)
  const object = objectId ? ctx.objectById.get(objectId) : undefined
  const dataset = mapping.curatedDatasetId ? ctx.datasetById.get(mapping.curatedDatasetId) : undefined
  return object && dataset ? { dataset, object } : null
}

interface DrawnLinkMapping {
  relation: LinkType
  mapping: OntologyLinkMapping
  sourceDataset: MappingDataset
  targetDataset: MappingDataset
  edgeDataset: MappingDataset | null
}

/** 每个关系最多画一条关系映射，两根外键线的数据集都要在资产列表里。 */
function drawnLinkMappings(workspace: MappingWorkspaceInput, ctx: Lookups): Map<string, DrawnLinkMapping> {
  const result = new Map<string, DrawnLinkMapping>()
  for (const relation of workspace.linkTypes) {
    const mapping = linkMappingFor(relation, workspace.linkMappings)
    if (!mapping) continue
    const sourceDataset = ctx.datasetById.get(mapping.edgeDatasetId ?? mapping.srcDatasetId ?? '')
    const targetDataset = ctx.datasetById.get(mapping.edgeDatasetId ?? mapping.tgtDatasetId ?? '')
    if (!sourceDataset || !targetDataset) continue
    const edgeDataset = mapping.edgeDatasetId ? sourceDataset : null
    result.set(relation.id, { relation, mapping, sourceDataset, targetDataset, edgeDataset })
  }
  return result
}

function autoApplyEnabled(dataset: MappingDataset, bag: MappingFieldBag): boolean {
  return dataset.source === 'curated' ? bag.__auto_apply_on_review__ === true : bag.__auto_apply_on_version__ === true
}

export interface CanvasBuild {
  nodes: MappingNode[]
  edges: MappingEdge[]
  /** 开启了自动灌入的数据集 id（成品 = 审核通过后，人工 = 新版本）。 */
  autoApply: Set<string>
}

export function buildCanvas(workspace: MappingWorkspaceInput, datasets: MappingDataset[]): CanvasBuild {
  const ctx = lookups(workspace, datasets)
  const wires: Array<WireLike & { id: string }> = []
  const datasetIds = new Set<string>()
  const objectIds = new Set<string>()
  const relationIds = new Set<string>()
  const policies = new Map<string, boolean[]>()
  const record = (dataset: MappingDataset, bag: MappingFieldBag) => {
    const list = policies.get(dataset.id) ?? []
    list.push(autoApplyEnabled(dataset, bag))
    policies.set(dataset.id, list)
  }

  for (const mapping of workspace.mappings) {
    const parts = objectMappingParts(mapping, ctx)
    if (!parts) continue
    datasetIds.add(parts.dataset.id)
    objectIds.add(parts.object.id)
    record(parts.dataset, mapping.fieldMapping)
    for (const [property, column] of Object.entries(visibleFieldMapping(mapping.fieldMapping))) {
      wires.push({
        id: `object:${mapping.id}:${property}`,
        source: toNodeId('dataset', parts.dataset.id),
        sourceHandle: column,
        target: toNodeId('object', parts.object.id),
        targetHandle: property,
      })
    }
  }

  for (const drawn of drawnLinkMappings(workspace, ctx).values()) {
    const { relation, mapping, sourceDataset, targetDataset, edgeDataset } = drawn
    const relationNodeId = toNodeId('relation', relation.id)
    relationIds.add(relation.id)
    datasetIds.add(sourceDataset.id)
    datasetIds.add(targetDataset.id)
    // 胖关系的灌入节奏跟着边数据集走；瘦关系两端数据集共用这条映射的开关。
    for (const dataset of edgeDataset ? [edgeDataset] : [...new Set([sourceDataset, targetDataset])]) record(dataset, mapping.fieldMapping)
    wires.push({ id: `relation:${mapping.id}:source`, source: toNodeId('dataset', sourceDataset.id), sourceHandle: mapping.srcKey, target: relationNodeId, targetHandle: REL_SOURCE })
    wires.push({ id: `relation:${mapping.id}:target`, source: toNodeId('dataset', targetDataset.id), sourceHandle: mapping.tgtKey, target: relationNodeId, targetHandle: REL_TARGET })
    for (const [property, column] of Object.entries(visibleFieldMapping(mapping.fieldMapping))) {
      // 瘦关系的属性列取自两端合并后的行，按列名落到所在的那个数据集上
      const owner = edgeDataset
        ?? (sourceDataset.columns.some((item) => item.name === column) || !targetDataset.columns.some((item) => item.name === column) ? sourceDataset : targetDataset)
      wires.push({ id: `relation:${mapping.id}:${property}`, source: toNodeId('dataset', owner.id), sourceHandle: column, target: relationNodeId, targetHandle: property })
    }
  }

  const nodes: MappingNode[] = [
    ...[...datasetIds].map((id) => createDatasetNode(ctx.datasetById.get(id)!, { x: 0, y: 0 })),
    ...[...objectIds].map((id) => createObjectNode(ctx.objectById.get(id)!, { x: 0, y: 0 })),
    ...[...relationIds].map((id) => createRelationNode(workspace.linkTypes.find((item) => item.id === id)!, workspace.objectTypes, { x: 0, y: 0 })),
  ]
  const lanes = autoLayout(nodes, wires)
  const saved = workspace.canvasLayout ?? {}
  const placed = nodes.map((node) => ({ ...node, position: saved[layoutKey(node.id)] ?? lanes.get(node.id) ?? node.position }))
  const nodeById = new Map(placed.map((node) => [node.id, node]))
  const autoApply = new Set([...policies].filter(([, values]) => values.length > 0 && values.every(Boolean)).map(([id]) => id))
  return { nodes: placed, edges: wires.map((wire) => createEdge(wire, nodeById, wire.id)), autoApply }
}

// ---------- 统计 ----------

export interface TargetProgress {
  mapped: number
  total: number
}

/** 右栏「已连 m/n」：对象按存储属性计，关系另加两个外键端口。 */
export function targetProgress(kind: 'object' | 'relation', item: ObjectType | LinkType, edges: readonly WireLike[]): TargetProgress {
  const nodeId = toNodeId(kind, item.id)
  const handles = storedProperties(item.properties).map((property) => property.name)
  if (kind === 'relation') handles.unshift(REL_SOURCE, REL_TARGET)
  const occupied = new Set(edges.filter((edge) => edge.target === nodeId).map((edge) => edge.targetHandle))
  return { mapped: handles.filter((handle) => occupied.has(handle)).length, total: handles.length }
}

// ---------- 保存 ----------

export interface SaveIssue {
  title: string
  detail: string
  /** 点击问题时定位的画布节点。 */
  nodeId: string | null
}

export interface SavePlanInput {
  workspace: MappingWorkspaceInput
  datasets: MappingDataset[]
  nodes: readonly MappingNode[]
  edges: readonly MappingEdge[]
  autoApply: ReadonlySet<string>
  newId: (prefix: 'map' | 'lm') => string
}

export interface SavePlan {
  issues: SaveIssue[]
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
}

/** 已有映射里不归画布管的隐藏键（如最近灌入的数据集版本）原样带回。 */
function carriedHiddenKeys(bag: MappingFieldBag | undefined): MappingFieldBag {
  const result: MappingFieldBag = {}
  for (const [key, value] of Object.entries(bag ?? {})) {
    if (isHiddenKey(key) && !MANAGED_HIDDEN_KEYS.has(key)) result[key] = value
  }
  return result
}

function datasetIdOf(nodeId: string): string {
  return nodeId.slice('dataset:'.length)
}

interface DesiredObjectMapping {
  dataset: MappingDataset
  object: ObjectType
  nodeId: string
  fieldMapping: Record<string, string>
}

export function planMappingSave(input: SavePlanInput): SavePlan {
  const { workspace, datasets, nodes, edges, autoApply, newId } = input
  const ctx = lookups(workspace, datasets)
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const issues: SaveIssue[] = []

  for (const edge of edges) {
    const issue = edgeIssue(edge, nodeById)
    if (issue) issues.push({ title: nodeLabel(nodeById.get(edge.target)), detail: issue, nodeId: nodeById.has(edge.target) ? edge.target : null })
  }

  // 对象映射：按「数据集 × 对象」分组收集连线
  const groups = new Map<string, DesiredObjectMapping>()
  for (const edge of edges) {
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (source?.data.kind !== 'dataset' || target?.data.kind !== 'object' || !edge.sourceHandle || !edge.targetHandle) continue
    const key = `${source.id}|${target.id}`
    const group = groups.get(key) ?? { dataset: source.data.dataset, object: target.data.object, nodeId: target.id, fieldMapping: {} }
    group.fieldMapping[edge.targetHandle] = edge.sourceHandle
    groups.set(key, group)
  }

  const existingObjectMapping = (datasetId: string, objectId: string) => workspace.mappings.find((item) =>
    item.curatedDatasetId === datasetId && mappingTargetId(item, workspace.objectTypes) === objectId)
  const primaryKeys = new Map<DesiredObjectMapping, string>()
  for (const group of groups.values()) {
    const title = group.object.displayName || group.object.name
    if (!group.dataset.primaryKeyColumns.length) {
      issues.push({ title, detail: `数据集「${group.dataset.name}」没有声明主键，不能保存对象映射`, nodeId: group.nodeId })
    }
    const resolution = resolveObjectMappingPrimaryKey(group.object, group.fieldMapping, existingObjectMapping(group.dataset.id, group.object.id)?.fieldMapping)
    if (resolution.ok) {
      primaryKeys.set(group, resolution.column)
      continue
    }
    const detail = resolution.issue === 'object_primary_key_missing'
      ? '对象还没有设置主键，请先在结构设计里设置'
      : resolution.issue === 'primary_key_property_missing'
        ? '对象的主键属性已失效，请先在结构设计里重新选择'
        : `主键属性「${resolution.property?.displayName || resolution.property?.name}」还没有连线，它决定实例的稳定身份`
    issues.push({ title, detail, nodeId: group.nodeId })
  }

  const preservedMappings = workspace.mappings.filter((item) => !objectMappingParts(item, ctx))
  const objectDatasetIds = (objectId: string): string[] => [
    ...[...groups.values()].filter((group) => group.object.id === objectId).map((group) => group.dataset.id),
    ...preservedMappings.filter((item) => mappingTargetId(item, workspace.objectTypes) === objectId && item.curatedDatasetId).map((item) => item.curatedDatasetId!),
  ]
  const objectName = (objectId: string) => {
    const object = ctx.objectById.get(objectId)
    return object?.displayName || object?.name || objectId
  }
  const datasetName = (datasetId: string) => ctx.datasetById.get(datasetId)?.name ?? datasetId

  // 关系映射
  const desiredLinks: Array<{ relation: LinkType; link: Omit<OntologyLinkMapping, 'id' | 'status' | 'relationType'> }> = []
  for (const node of nodes) {
    if (node.data.kind !== 'relation') continue
    const relation = node.data.relation
    const title = relation.displayName || relation.name
    const relationEdges = edges.filter((edge) => edge.target === node.id && nodeById.get(edge.source)?.data.kind === 'dataset')
    if (!relationEdges.length) continue
    const sourceEdge = relationEdges.find((edge) => edge.targetHandle === REL_SOURCE)
    const targetEdge = relationEdges.find((edge) => edge.targetHandle === REL_TARGET)
    if (!sourceEdge?.sourceHandle || !targetEdge?.sourceHandle) {
      issues.push({ title, detail: '源对象外键和目标对象外键都要连线', nodeId: node.id })
      continue
    }
    const sourceWire = datasetIdOf(sourceEdge.source)
    const targetWire = datasetIdOf(targetEdge.source)
    const isFat = sourceWire === targetWire
    let srcDatasetId: string | undefined
    let tgtDatasetId: string | undefined
    if (isFat) {
      // 两根外键线来自同一个数据集 = 边数据集（胖关系），两端对象各自的数据集从对象映射里取
      srcDatasetId = objectDatasetIds(relation.sourceObjectTypeId)[0]
      tgtDatasetId = objectDatasetIds(relation.targetObjectTypeId)[0]
      const missing = [
        ...(srcDatasetId ? [] : [objectName(relation.sourceObjectTypeId)]),
        ...(tgtDatasetId ? [] : [objectName(relation.targetObjectTypeId)]),
      ]
      if (missing.length) {
        issues.push({ title, detail: `请先为两端对象「${[...new Set(missing)].join('」「')}」配置数据映射`, nodeId: node.id })
        continue
      }
    } else {
      // 瘦关系按 src[srcKey] = tgt[tgtKey] 关联，再用两端数据集各自的对象映射主键定位实例
      srcDatasetId = sourceWire
      tgtDatasetId = targetWire
      const problems: string[] = []
      if (!objectDatasetIds(relation.sourceObjectTypeId).includes(sourceWire)) problems.push(`「${datasetName(sourceWire)}」→「${objectName(relation.sourceObjectTypeId)}」`)
      if (!objectDatasetIds(relation.targetObjectTypeId).includes(targetWire)) problems.push(`「${datasetName(targetWire)}」→「${objectName(relation.targetObjectTypeId)}」`)
      if (problems.length) {
        issues.push({ title, detail: `外键所在数据集要先映射到两端对象：${problems.join('、')}`, nodeId: node.id })
        continue
      }
    }
    const allowed = new Set(isFat ? [sourceWire] : [sourceWire, targetWire])
    const fieldMapping: Record<string, string> = {}
    let strayProperty = false
    for (const edge of relationEdges) {
      if (edge.targetHandle === REL_SOURCE || edge.targetHandle === REL_TARGET || !edge.targetHandle || !edge.sourceHandle) continue
      if (!allowed.has(datasetIdOf(edge.source))) {
        strayProperty = true
        continue
      }
      fieldMapping[edge.targetHandle] = edge.sourceHandle
    }
    if (strayProperty) {
      issues.push({ title, detail: '关系属性要从外键所在的数据集连线', nodeId: node.id })
      continue
    }
    desiredLinks.push({
      relation,
      link: {
        srcDatasetId,
        tgtDatasetId,
        edgeDatasetId: isFat ? sourceWire : null,
        srcKey: sourceEdge.sourceHandle,
        tgtKey: targetEdge.sourceHandle,
        linkTypeId: relation.id,
        fieldMapping,
      },
    })
  }

  if (issues.length) return { issues, mappings: [], linkMappings: [] }

  const flagged = (bag: MappingFieldBag, datasetIds: Array<string | null>) => {
    const related = datasetIds.filter((id): id is string => Boolean(id)).map((id) => ctx.datasetById.get(id)).filter((item): item is MappingDataset => Boolean(item))
    const curated = related.filter((item) => item.source === 'curated')
    const manual = related.filter((item) => item.source === 'manual')
    if (curated.length && curated.every((item) => autoApply.has(item.id))) bag.__auto_apply_on_review__ = true
    if (manual.length && manual.every((item) => autoApply.has(item.id))) bag.__auto_apply_on_version__ = true
    return bag
  }

  const mappings: OntologyMapping[] = [...groups.values()].map((group) => {
    const existing = existingObjectMapping(group.dataset.id, group.object.id)
    return {
      id: existing?.id ?? newId('map'),
      curatedDatasetId: group.dataset.id,
      entityClass: existing?.entityClass ?? group.object.name,
      fieldMapping: flagged({ ...carriedHiddenKeys(existing?.fieldMapping), ...group.fieldMapping, __primary_key__: primaryKeys.get(group)! }, [group.dataset.id]),
      targetObjectTypeId: group.object.id,
      status: existing?.status ?? 'draft',
      confidence: existing?.confidence ?? 1,
    }
  })

  const linkedRelations = new Set(desiredLinks.map((item) => item.relation.id))
  const linkMappings: OntologyLinkMapping[] = desiredLinks.map(({ relation, link }) => {
    const existing = linkMappingFor(relation, workspace.linkMappings)
    return {
      id: existing?.id ?? newId('lm'),
      ...link,
      relationType: existing?.relationType ?? relation.name,
      status: existing?.status ?? 'draft',
      fieldMapping: flagged(
        { ...carriedHiddenKeys(existing?.fieldMapping), ...link.fieldMapping },
        link.edgeDatasetId ? [link.edgeDatasetId] : [link.srcDatasetId, link.tgtDatasetId],
      ),
    }
  })

  // 画不出来的映射（自建类型、引用了资产列表外的数据集）原样保留，画布上的增删不该波及它们
  const drawn = drawnLinkMappings(workspace, ctx)
  const drawnLinkIds = new Set([...drawn.values()].map((item) => item.mapping.id))
  const preservedLinks = workspace.linkMappings.filter((item) => !drawnLinkIds.has(item.id) && !(item.linkTypeId && linkedRelations.has(item.linkTypeId)))

  return {
    issues: [],
    mappings: keepOrder([...mappings, ...preservedMappings], workspace.mappings),
    linkMappings: keepOrder([...linkMappings, ...preservedLinks], workspace.linkMappings),
  }
}

/** 已有映射保持原顺序，新建的排在后面，避免每次保存都打乱其它页面的列表。 */
function keepOrder<T extends { id: string }>(items: T[], original: Array<{ id: string }>): T[] {
  const rank = new Map(original.map((item, index) => [item.id, index]))
  return items
    .map((item, index) => ({ item, order: rank.get(item.id) ?? original.length + index }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item)
}
