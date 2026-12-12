// 映射工作台的纯逻辑：画布节点 / 连线的构建、连线校验、自动布局与保存前校验。不依赖组件，便于单测。

import type { Edge, Node } from '@xyflow/vue'
import { mappingTargetId } from '../mapping-target'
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

/** 同参考：资产行和数据集节点上的来源名。 */
export const DATASET_SOURCE_LABEL: Record<DatasetSource, string> = { curated: '成品数据集', manual: '人工数据集' }

export interface MappingDataset {
  id: number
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

/** 工作台用到的工作区字段（与 OntologyWorkspace 同名）。 */
export interface MappingWorkspaceInput {
  object_types: ObjectType[]
  link_types: LinkType[]
  mappings: OntologyMapping[]
  link_mappings: OntologyLinkMapping[]
  canvas_layout?: CanvasLayout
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
/** 节点头：标题 + 一行「来源 · N 行」之类的副信息。 */
export const NODE_HEADER_HEIGHT = 52
export const NODE_ROW_HEIGHT = 30
/** 关系节点头下面的「源对象 → 目标对象」条。 */
export const RELATION_ENDPOINTS_HEIGHT = 26
const LANE_X: Record<MappingNodeKind, number> = { dataset: 0, object: 380, relation: 760 }
const LANE_TOP = 0
const LANE_GAP = 32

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

export function toNodeId(kind: MappingNodeKind, id: string | number): string {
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

export { mappingTargetId }

export function linkMappingFor(linkType: LinkType, linkMappings: OntologyLinkMapping[]): OntologyLinkMapping | undefined {
  return linkMappings.find((item) => item.link_type_id === linkType.id)
    ?? linkMappings.find((item) => !item.link_type_id && (item.relation_type === linkType.name || item.relation_type === linkType.display_name))
}

export function referencedDatasetIds(workspace: Pick<MappingWorkspaceInput, 'mappings' | 'link_mappings'>): Set<number> {
  const ids = new Set<number>()
  for (const item of workspace.mappings) if (item.curated_dataset_id) ids.add(item.curated_dataset_id)
  for (const item of workspace.link_mappings) {
    for (const id of [item.src_dataset_id, item.tgt_dataset_id, item.edge_dataset_id]) if (id) ids.add(id)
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
  referenced: ReadonlySet<number>,
): Omit<MappingDataset, 'columns'>[] {
  const result = new Map<number, Omit<MappingDataset, 'columns'>>()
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
  return object.properties.find((item) => item.name === object.primary_key || item.id === object.primary_key)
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
  const source = objectTypes.find((item) => item.id === relation.source_object_type_id)
  const target = objectTypes.find((item) => item.id === relation.target_object_type_id)
  return {
    id: toNodeId('relation', relation.id),
    type: 'relation',
    position,
    data: {
      kind: 'relation',
      relation,
      sourceName: source?.display_name ?? relation.source_object_type_id,
      targetName: target?.display_name ?? relation.target_object_type_id,
      sourceKey: keyPropertyOf(source),
      targetKey: keyPropertyOf(target),
    },
  }
}

export function nodeLabel(node: MappingNode | undefined): string {
  if (!node) return '未知节点'
  if (node.data.kind === 'dataset') return node.data.dataset.name
  if (node.data.kind === 'object') return node.data.object.display_name || node.data.object.name
  return node.data.relation.display_name || node.data.relation.name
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

// ---------- 连线 ----------

/** 已存在连线的问题（端点、字段、属性缺失或类型不兼容，文案同参考 edgeIssues）；无问题返回 null。 */
export function edgeIssue(edge: WireLike, nodeById: ReadonlyMap<string, MappingNode>): string | null {
  const source = nodeById.get(edge.source)
  const target = nodeById.get(edge.target)
  if (!source || !target || source.data.kind !== 'dataset' || target.data.kind === 'dataset') return '映射端点已不存在'
  const column = sourceColumn(source, edge.sourceHandle)
  const property = targetProperty(target, edge.targetHandle)
  if (!column) return '数据资产字段已不存在或结构暂不可用'
  if (!property) return '本体目标属性已不存在'
  if (!typesCompatible(column.type, property.type)) return '源字段与目标属性类型不兼容'
  return null
}

/** 操作反馈提示条（同参考 notice）：good=成功，bad=失败，warn=提醒。 */
export type NoticeTone = 'good' | 'bad' | 'warn'
export interface MappingNotice {
  tone: NoticeTone
  text: string
}

/**
 * 新连线的校验（同参考 onConnect）：能连返回 null，否则返回提示条内容。
 * 顺序：方向 → 类型（字段或属性不存在也按类型不兼容提示）→ 目标属性已占用 → 同一字段重复连到同一元素。
 */
export function validateConnection(
  connection: WireLike,
  nodeById: ReadonlyMap<string, MappingNode>,
  edges: readonly WireLike[],
): MappingNotice | null {
  const source = nodeById.get(connection.source)
  const target = nodeById.get(connection.target)
  if (!source || !target || source.data.kind !== 'dataset' || target.data.kind === 'dataset' || !connection.sourceHandle || !connection.targetHandle) {
    return { tone: 'warn', text: '请从左侧数据字段连接到右侧本体属性。' }
  }
  const column = sourceColumn(source, connection.sourceHandle)
  const property = targetProperty(target, connection.targetHandle)
  if (!column || !property || !typesCompatible(column.type, property.type)) {
    const propertyName = property?.display_name || property?.name || '目标属性'
    return {
      tone: 'bad',
      text: `类型不兼容：${column?.name || '源字段'}（${typeLabel(column?.type)}）不能连接到 ${propertyName}（${typeLabel(property?.type)}）。`,
    }
  }
  if (edges.some((edge) => edge.target === connection.target && edge.targetHandle === connection.targetHandle)) {
    return { tone: 'warn', text: '该本体属性已经建立映射，请先删除原连线。' }
  }
  if (edges.some((edge) => edge.source === connection.source && edge.target === connection.target && edge.sourceHandle === connection.sourceHandle)) {
    return { tone: 'warn', text: '同一数据字段不能重复映射到同一个本体元素。' }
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

/** 一条连线两端的名称，连线标签和画布顶部的连线追踪面板共用（同参考 edgeDetails）。 */
export interface EdgeTrace {
  sourceName: string
  sourceField: string
  targetName: string
  /** 目标属性显示名；关系外键端口取端点对象的主键属性。 */
  targetField: string
  relation: boolean
  issue: string | null
}

export function edgeTrace(edge: WireLike, nodeById: ReadonlyMap<string, MappingNode>): EdgeTrace {
  const source = nodeById.get(edge.source)
  const target = nodeById.get(edge.target)
  const property = targetProperty(target, edge.targetHandle)
  return {
    sourceName: source?.data.kind === 'dataset' ? source.data.dataset.name : '未知数据资产',
    sourceField: edge.sourceHandle || '未知字段',
    targetName: target && target.data.kind !== 'dataset' ? nodeLabel(target) : '未知本体元素',
    targetField: property?.display_name || property?.name || edge.targetHandle || '未知属性',
    relation: edge.target.startsWith('relation:'),
    issue: edgeIssue(edge, nodeById),
  }
}

/** 连线悬停标签：「列名 → 属性显示名」，与连线追踪面板同口径（关系外键端口显示端点对象的主键属性）。 */
export function describeEdge(edge: WireLike, nodeById: ReadonlyMap<string, MappingNode>): string {
  const detail = edgeTrace(edge, nodeById)
  return `${detail.sourceField} → ${detail.targetField}`
}

/** 连线追踪面板显示什么：悬停或选中的连线优先，其次是聚焦的节点，都没有时显示图例。 */
export type TraceState =
  | { kind: 'edge'; detail: EdgeTrace }
  | { kind: 'node'; name: string; edgeCount: number }
  | { kind: 'idle' }

export function traceState(
  activeEdgeId: string | null,
  focusedNodeId: string | null,
  nodeById: ReadonlyMap<string, MappingNode>,
  edges: ReadonlyArray<WireLike & { id: string }>,
): TraceState {
  const edge = activeEdgeId ? edges.find((item) => item.id === activeEdgeId) : undefined
  if (edge) return { kind: 'edge', detail: edgeTrace(edge, nodeById) }
  const node = focusedNodeId ? nodeById.get(focusedNodeId) : undefined
  if (node) {
    const edgeCount = edges.filter((item) => item.source === node.id || item.target === node.id).length
    return { kind: 'node', name: nodeLabel(node), edgeCount }
  }
  return { kind: 'idle' }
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
  const extra = node.data.kind === 'relation' ? RELATION_ENDPOINTS_HEIGHT : 0
  return NODE_HEADER_HEIGHT + extra + Math.max(rows, 1) * NODE_ROW_HEIGHT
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

/**
 * 位置能落库的节点（同参考 persistableNodeIds）：只有已保存映射引用到的数据集、对象和关系，
 * 画布上还没存过连线的草稿节点不写，刷新后它们本来也不会出现。
 */
export function persistableNodeIds(workspace: Pick<MappingWorkspaceInput, 'object_types' | 'link_types' | 'mappings' | 'link_mappings'>): Set<string> {
  const ids = new Set<string>()
  for (const mapping of workspace.mappings) {
    const objectId = mappingTargetId(mapping, workspace.object_types)
    if (objectId) ids.add(toNodeId('object', objectId))
    if (mapping.curated_dataset_id) ids.add(toNodeId('dataset', mapping.curated_dataset_id))
  }
  for (const relation of workspace.link_types) {
    const mapping = linkMappingFor(relation, workspace.link_mappings)
    if (!mapping) continue
    ids.add(toNodeId('relation', relation.id))
    for (const id of [mapping.src_dataset_id, mapping.tgt_dataset_id, mapping.edge_dataset_id]) {
      if (id) ids.add(toNodeId('dataset', id))
    }
  }
  return ids
}

/** 要写进 canvas_layout 的位置：只取能落库的节点，键加 l2:mapping: 前缀（后端只收 l1: / l2: 开头的键）。 */
export function layoutPositions(nodes: readonly Pick<MappingNode, 'id' | 'position'>[], persistable: ReadonlySet<string>): CanvasLayout {
  const positions: CanvasLayout = {}
  for (const node of nodes) {
    if (!persistable.has(node.id)) continue
    positions[layoutKey(node.id)] = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
  }
  return positions
}

// ---------- 从快照构建画布 ----------

interface Lookups {
  objectTypes: ObjectType[]
  objectById: Map<string, ObjectType>
  datasetById: Map<number, MappingDataset>
}

function lookups(workspace: MappingWorkspaceInput, datasets: MappingDataset[]): Lookups {
  return {
    objectTypes: workspace.object_types,
    objectById: new Map(workspace.object_types.map((item) => [item.id, item])),
    datasetById: new Map(datasets.map((item) => [item.id, item])),
  }
}

/** 能画到画布上的对象映射：数据集在资产列表里，目标对象能解析出来。其余映射保存时原样保留。 */
function objectMappingParts(mapping: OntologyMapping, ctx: Lookups): { dataset: MappingDataset; object: ObjectType } | null {
  const objectId = mappingTargetId(mapping, ctx.objectTypes)
  const object = objectId ? ctx.objectById.get(objectId) : undefined
  const dataset = mapping.curated_dataset_id ? ctx.datasetById.get(mapping.curated_dataset_id) : undefined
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
  for (const relation of workspace.link_types) {
    const mapping = linkMappingFor(relation, workspace.link_mappings)
    if (!mapping) continue
    const sourceDataset = ctx.datasetById.get(mapping.edge_dataset_id ?? mapping.src_dataset_id ?? Number.NaN)
    const targetDataset = ctx.datasetById.get(mapping.edge_dataset_id ?? mapping.tgt_dataset_id ?? Number.NaN)
    if (!sourceDataset || !targetDataset) continue
    const edgeDataset = mapping.edge_dataset_id ? sourceDataset : null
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
  autoApply: Set<number>
  /** 没写 __primary_key__、要靠主键连线补齐稳定身份列的历史对象映射数（同参考 primaryKeyMigrationCount）。 */
  primaryKeyMigrations: number
}

export function buildCanvas(workspace: MappingWorkspaceInput, datasets: MappingDataset[]): CanvasBuild {
  const ctx = lookups(workspace, datasets)
  const wires: Array<WireLike & { id: string }> = []
  const datasetIds = new Set<number>()
  const objectIds = new Set<string>()
  const relationIds = new Set<string>()
  const policies = new Map<number, boolean[]>()
  const record = (dataset: MappingDataset, bag: MappingFieldBag) => {
    const list = policies.get(dataset.id) ?? []
    list.push(autoApplyEnabled(dataset, bag))
    policies.set(dataset.id, list)
  }
  let primaryKeyMigrations = 0

  for (const mapping of workspace.mappings) {
    const parts = objectMappingParts(mapping, ctx)
    if (!parts) continue
    datasetIds.add(parts.dataset.id)
    objectIds.add(parts.object.id)
    record(parts.dataset, mapping.field_mapping)
    const visible = visibleFieldMapping(mapping.field_mapping)
    const primaryKey = resolveObjectMappingPrimaryKey(parts.object, visible, mapping.field_mapping)
    if (primaryKey.ok && primaryKey.source === 'edge') primaryKeyMigrations += 1
    for (const [property, column] of Object.entries(visible)) {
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
    for (const dataset of edgeDataset ? [edgeDataset] : [...new Set([sourceDataset, targetDataset])]) record(dataset, mapping.field_mapping)
    wires.push({ id: `relation:${mapping.id}:source`, source: toNodeId('dataset', sourceDataset.id), sourceHandle: mapping.src_key, target: relationNodeId, targetHandle: REL_SOURCE })
    wires.push({ id: `relation:${mapping.id}:target`, source: toNodeId('dataset', targetDataset.id), sourceHandle: mapping.tgt_key, target: relationNodeId, targetHandle: REL_TARGET })
    for (const [property, column] of Object.entries(visibleFieldMapping(mapping.field_mapping))) {
      // 瘦关系的属性列取自两端合并后的行，按列名落到所在的那个数据集上
      const owner = edgeDataset
        ?? (sourceDataset.columns.some((item) => item.name === column) || !targetDataset.columns.some((item) => item.name === column) ? sourceDataset : targetDataset)
      wires.push({ id: `relation:${mapping.id}:${property}`, source: toNodeId('dataset', owner.id), sourceHandle: column, target: relationNodeId, targetHandle: property })
    }
  }

  const nodes: MappingNode[] = [
    ...[...datasetIds].map((id) => createDatasetNode(ctx.datasetById.get(id)!, { x: 0, y: 0 })),
    ...[...objectIds].map((id) => createObjectNode(ctx.objectById.get(id)!, { x: 0, y: 0 })),
    ...[...relationIds].map((id) => createRelationNode(workspace.link_types.find((item) => item.id === id)!, workspace.object_types, { x: 0, y: 0 })),
  ]
  const lanes = autoLayout(nodes, wires)
  const saved = workspace.canvas_layout ?? {}
  const placed = nodes.map((node) => ({ ...node, position: saved[layoutKey(node.id)] ?? lanes.get(node.id) ?? node.position }))
  const nodeById = new Map(placed.map((node) => [node.id, node]))
  const autoApply = new Set([...policies].filter(([, values]) => values.length > 0 && values.every(Boolean)).map(([id]) => id))
  return { nodes: placed, edges: wires.map((wire) => createEdge(wire, nodeById, wire.id)), autoApply, primaryKeyMigrations }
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

/** 右栏「N 个尚未配置」（同参考）：不在画布上、也没有已保存映射的对象 / 关系，按标签分开计。 */
export function unconfiguredCounts(
  workspace: Pick<MappingWorkspaceInput, 'object_types' | 'link_types' | 'mappings' | 'link_mappings'>,
  onCanvas: ReadonlySet<string>,
): Record<'object' | 'relation', number> {
  const object = workspace.object_types.filter((item) =>
    !onCanvas.has(toNodeId('object', item.id))
    && !workspace.mappings.some((mapping) => mappingTargetId(mapping, workspace.object_types) === item.id)).length
  const relation = workspace.link_types.filter((item) =>
    !onCanvas.has(toNodeId('relation', item.id)) && !linkMappingFor(item, workspace.link_mappings)).length
  return { object, relation }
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
  autoApply: ReadonlySet<number>
  /** 新映射的元素 ID（页面里生成 UUID v4；测试可注入固定值）。 */
  newId: (prefix: 'map' | 'lm') => string
}

export interface SavePlan {
  issues: SaveIssue[]
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
}

function datasetIdOf(nodeId: string): number {
  return Number(nodeId.slice('dataset:'.length))
}

interface DesiredObjectMapping {
  dataset: MappingDataset
  object: ObjectType
  nodeId: string
  fieldMapping: Record<string, string>
}

/**
 * 保存前校验并生成载荷（同参考 saveAll）。问题顺序同参考：关系 → 异常连线（合并成一条）→ 对象。
 * 两处没照参考：画不出来的已有映射原样保留，不在保存时悄悄删掉；关系多两条校验，因为后端灌入依赖它们
 * （瘦关系按外键所在数据集的对象映射主键定位两端实例，关系属性只从边数据集或两端数据集的行里取值）。
 */
export function planMappingSave(input: SavePlanInput): SavePlan {
  const { workspace, datasets, nodes, edges, autoApply, newId } = input
  const ctx = lookups(workspace, datasets)
  const nodeById = new Map(nodes.map((node) => [node.id, node]))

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

  const preservedMappings = workspace.mappings.filter((item) => !objectMappingParts(item, ctx))
  const objectDatasetIds = (objectId: string): number[] => [
    ...[...groups.values()].filter((group) => group.object.id === objectId).map((group) => group.dataset.id),
    ...preservedMappings.filter((item) => mappingTargetId(item, workspace.object_types) === objectId && item.curated_dataset_id).map((item) => item.curated_dataset_id!),
  ]
  const objectName = (objectId: string) => {
    const object = ctx.objectById.get(objectId)
    return object?.display_name || object?.name || objectId
  }
  const datasetName = (datasetId: number) => ctx.datasetById.get(datasetId)?.name ?? String(datasetId)

  // 关系映射
  const linkIssues: SaveIssue[] = []
  const desiredLinks: Array<{ relation: LinkType; link: Omit<OntologyLinkMapping, 'id' | 'status' | 'relation_type'> }> = []
  for (const node of nodes) {
    if (node.data.kind !== 'relation') continue
    const relation = node.data.relation
    const title = relation.display_name || relation.name
    const relationEdges = edges.filter((edge) => edge.target === node.id && nodeById.get(edge.source)?.data.kind === 'dataset')
    if (!relationEdges.length) continue
    const sourceEdge = relationEdges.find((edge) => edge.targetHandle === REL_SOURCE)
    const targetEdge = relationEdges.find((edge) => edge.targetHandle === REL_TARGET)
    if (!sourceEdge?.sourceHandle || !targetEdge?.sourceHandle) {
      linkIssues.push({ title, detail: '实体关系必须同时配置源对象外键和目标对象外键。', nodeId: node.id })
      continue
    }
    const sourceWire = datasetIdOf(sourceEdge.source)
    const targetWire = datasetIdOf(targetEdge.source)
    const isFat = sourceWire === targetWire
    let srcDatasetId: number | undefined
    let tgtDatasetId: number | undefined
    if (isFat) {
      // 两根外键线来自同一个数据集 = 边数据集（胖关系），两端对象各自的数据集从对象映射里取
      srcDatasetId = objectDatasetIds(relation.source_object_type_id)[0]
      tgtDatasetId = objectDatasetIds(relation.target_object_type_id)[0]
      if (!srcDatasetId || !tgtDatasetId) {
        linkIssues.push({ title, detail: '请先为关系两端的对象实体配置数据映射。', nodeId: node.id })
        continue
      }
    } else {
      // 瘦关系按 src[srcKey] = tgt[tgtKey] 关联，再用两端数据集各自的对象映射主键定位实例
      srcDatasetId = sourceWire
      tgtDatasetId = targetWire
      const problems: string[] = []
      if (!objectDatasetIds(relation.source_object_type_id).includes(sourceWire)) problems.push(`「${datasetName(sourceWire)}」→「${objectName(relation.source_object_type_id)}」`)
      if (!objectDatasetIds(relation.target_object_type_id).includes(targetWire)) problems.push(`「${datasetName(targetWire)}」→「${objectName(relation.target_object_type_id)}」`)
      if (problems.length) {
        linkIssues.push({ title, detail: `外键所在数据集要先映射到两端对象：${problems.join('、')}`, nodeId: node.id })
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
      linkIssues.push({ title, detail: '关系属性要从外键所在的数据集连线', nodeId: node.id })
      continue
    }
    desiredLinks.push({
      relation,
      link: {
        src_dataset_id: srcDatasetId,
        tgt_dataset_id: tgtDatasetId,
        edge_dataset_id: isFat ? sourceWire : null,
        src_key: sourceEdge.sourceHandle,
        tgt_key: targetEdge.sourceHandle,
        link_type_id: relation.id,
        field_mapping: fieldMapping,
      },
    })
  }

  // 异常连线（端点、字段、属性缺失或类型不兼容）合并成一条；点击定位到第一条异常连线的本体元素
  const invalidEdges = edges.filter((edge) => edgeIssue(edge, nodeById) !== null)
  const edgeIssues: SaveIssue[] = invalidEdges.length
    ? [{
        title: '字段类型不兼容',
        detail: `存在 ${invalidEdges.length} 条历史或草稿连线类型不一致，请删除后重新连接。`,
        nodeId: invalidEdges.map((edge) => edge.target).find((id) => nodeById.has(id)) ?? null,
      }]
    : []

  const existingObjectMapping = (datasetId: number, objectId: string) => workspace.mappings.find((item) =>
    item.curated_dataset_id === datasetId && mappingTargetId(item, workspace.object_types) === objectId)
  const objectIssues: SaveIssue[] = []
  const primaryKeys = new Map<DesiredObjectMapping, string>()
  for (const group of groups.values()) {
    const title = group.object.display_name || group.object.name
    if (!group.dataset.primaryKeyColumns.length) {
      objectIssues.push({ title, detail: `数据集「${group.dataset.name}」尚未声明资产主键，不能保存对象映射。`, nodeId: group.nodeId })
    }
    const resolution = resolveObjectMappingPrimaryKey(group.object, group.fieldMapping, existingObjectMapping(group.dataset.id, group.object.id)?.field_mapping)
    if (resolution.ok) {
      primaryKeys.set(group, resolution.column)
      continue
    }
    const detail = resolution.issue === 'object_primary_key_missing'
      ? '对象实体尚未设置主键，请先返回模型结构设置主键。'
      : resolution.issue === 'primary_key_property_missing'
        ? '对象实体的主键定义已失效，请先返回模型结构重新选择主键属性。'
        : `请将数据字段连接到主键属性「${resolution.property?.display_name || resolution.property?.name || group.object.primary_key}」，用于生成稳定对象身份。`
    objectIssues.push({ title, detail, nodeId: group.nodeId })
  }

  const issues = [...linkIssues, ...edgeIssues, ...objectIssues]
  if (issues.length) return { issues, mappings: [], linkMappings: [] }

  const flagged = (bag: MappingFieldBag, datasetIds: Array<number | null>) => {
    const related = datasetIds.filter((id): id is number => Boolean(id)).map((id) => ctx.datasetById.get(id)).filter((item): item is MappingDataset => Boolean(item))
    const curated = related.filter((item) => item.source === 'curated')
    const manual = related.filter((item) => item.source === 'manual')
    if (curated.length && curated.every((item) => autoApply.has(item.id))) bag.__auto_apply_on_review__ = true
    if (manual.length && manual.every((item) => autoApply.has(item.id))) bag.__auto_apply_on_version__ = true
    return bag
  }

  // 同参考：entity_class 写对象名、status 写 draft、confidence 写 1，field_mapping 只带画布管的键。
  // 后端只在没有 target_object_type_id 时才按 entity_class 匹配，不读 status / confidence；
  // 其它隐藏键是运行态回填的 __applied_* / __last_apply_error__，后端保存时本来就会剥掉。
  const mappings: OntologyMapping[] = [...groups.values()].map((group) => ({
    id: existingObjectMapping(group.dataset.id, group.object.id)?.id ?? newId('map'),
    curated_dataset_id: group.dataset.id,
    entity_class: group.object.name,
    field_mapping: flagged({ ...group.fieldMapping, __primary_key__: primaryKeys.get(group)! }, [group.dataset.id]),
    target_object_type_id: group.object.id,
    status: 'draft',
    confidence: 1,
  }))

  const linkedRelations = new Set(desiredLinks.map((item) => item.relation.id))
  const linkMappings: OntologyLinkMapping[] = desiredLinks.map(({ relation, link }) => ({
    id: linkMappingFor(relation, workspace.link_mappings)?.id ?? newId('lm'),
    ...link,
    relation_type: relation.name,
    status: 'draft',
    field_mapping: flagged(
      { ...link.field_mapping },
      link.edge_dataset_id ? [link.edge_dataset_id] : [link.src_dataset_id, link.tgt_dataset_id],
    ),
  }))

  // 画不出来的映射（自建类型、引用了资产列表外的数据集）原样保留，画布上的增删不该波及它们
  const drawn = drawnLinkMappings(workspace, ctx)
  const drawnLinkIds = new Set([...drawn.values()].map((item) => item.mapping.id))
  const preservedLinks = workspace.link_mappings.filter((item) => !drawnLinkIds.has(item.id) && !(item.link_type_id && linkedRelations.has(item.link_type_id)))

  return {
    issues: [],
    mappings: keepOrder([...mappings, ...preservedMappings], workspace.mappings),
    linkMappings: keepOrder([...linkMappings, ...preservedLinks], workspace.link_mappings),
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
