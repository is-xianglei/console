// 数据映射标签的纯逻辑：行状态判定、字段对照、审核态、已灌入版本、链路全景模型。
// 由 OpenOntology 的 mapping-review.ts / mapping-data.ts 搬到 console；最大的差异在
// fieldMapping 的方向：console 快照里是「本体属性名 → 数据集列名」，原项目是反的。
import type {
  CuratedDataset,
  DatasetOverviewItem,
  DatasetSchemaColumn,
  DatasetVersionItem,
  LinkType,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
} from '@/interfaces/ontology/model'

export type DatasetReviewState = 'approved' | 'pending_review' | 'rejected' | 'na'
export type MappingKind = 'object' | 'relation'
export type MappingRowStatus = 'ready' | 'no-data' | 'incomplete' | 'type-risk' | 'unmapped' | 'missing-source'
export type MappingFilter = 'all' | 'issue' | 'object' | 'relation'
export type MappingViewMode = 'list' | 'panorama'

export interface MappingSelection {
  kind: MappingKind
  id: string
}

export interface MappingColumn {
  name: string
  displayName: string
  type: string
}

export interface MappingDataset {
  id: string
  name: string
  rows: number | null
  quality: number | null
  source: 'curated' | 'manual'
  sourceLabel: string
  review: DatasetReviewState
  columns: MappingColumn[]
}

export interface FieldPair {
  source: string
  target: string
  sourceType?: string
  targetType?: string
  /** false 表示来源列与本体属性类型对不上；undefined 表示缺一侧信息，无法判定。 */
  compatible?: boolean
}

export interface MappingRow {
  /** `object:<id>` / `relation:<id>`，同时是链路图节点 id 与 URL element 参数。 */
  key: string
  mappingId: string | null
  selection: MappingSelection
  kind: MappingKind
  name: string
  technicalName: string
  datasets: MappingDataset[]
  datasetIds: string[]
  /** 每个引用数据集最近一次灌入的版本 id（关系映射目前不记录，恒为 null）。 */
  appliedVersionByDataset: Record<string, string | null>
  mappingExists: boolean
  mappedFields: number
  totalFields: number
  instanceCount: number
  status: MappingRowStatus
  fieldPairs: FieldPair[]
  missingFields: string[]
}

export interface DatasetVersionRef {
  id: string
  versionNo: number
  processedAt: string | null
}

export interface AppliedVersionInfo {
  versionNo: number
  processedAt: string | null
}

export const STATUS_LABEL: Record<MappingRowStatus, string> = {
  ready: '已连通',
  'no-data': '暂无实例数据',
  incomplete: '字段待补齐',
  'type-risk': '字段类型风险',
  unmapped: '未配置',
  'missing-source': '数据源不可见',
}

export const STATUS_DETAIL: Record<MappingRowStatus, string> = {
  ready: '映射完整，且已产出实例数据',
  'no-data': '配置已发布，但当前还没有实例数据',
  incomplete: '仍有本体字段没有对应的数据列',
  'type-risk': '部分来源字段与本体字段类型不一致',
  unmapped: '本体元素尚未连接任何真实数据',
  'missing-source': '发布映射引用的数据资产当前不可用',
}

export const STATUS_ADVICE: Record<MappingRowStatus, string> = {
  ready: '调整字段连接或更换数据资产需在草稿版本中进行。',
  'no-data': '可直接灌入产出实例；调整映射配置需在草稿版本中进行。',
  incomplete: '缺失字段在实例中为空；补齐需在草稿版本中进行。',
  'type-risk': '灌入后可能产生异常值；修改需在草稿版本中进行。',
  unmapped: '建立映射需在草稿版本中配置。',
  'missing-source': '需在草稿版本中重新绑定数据资产。',
}

export const REVIEW_LABEL: Record<Exclude<DatasetReviewState, 'approved' | 'na'>, string> = {
  pending_review: '待审核',
  rejected: '已驳回',
}

export const REVIEW_REASON: Record<Exclude<DatasetReviewState, 'approved' | 'na'>, string> = {
  pending_review: '数据集待审核，审核通过前不可预览或灌入',
  rejected: '数据集已驳回，仅保留审计，不可预览或灌入',
}

/** 状态到提示色的映射，表格圆点与全景节点共用。 */
export type StatusTone = 'success' | 'info' | 'warning' | 'error' | 'muted'

export const STATUS_TONE: Record<MappingRowStatus, StatusTone> = {
  ready: 'success',
  'no-data': 'info',
  incomplete: 'warning',
  'type-risk': 'error',
  unmapped: 'muted',
  'missing-source': 'error',
}

// ---------- 类型词表 ----------

export function normalizeType(value?: string): string {
  const type = (value || 'string').trim().toLowerCase().replace(/\(.*\)/, '')
  if (['string', 'text', 'varchar', 'char', 'uuid'].includes(type)) return 'string'
  if (['int', 'integer', 'bigint', 'smallint', 'number', 'float', 'double', 'decimal', 'decimal128'].includes(type)) return 'number'
  if (['date', 'datetime', 'timestamp', 'time'].includes(type)) return 'datetime'
  if (['bool', 'boolean'].includes(type)) return 'boolean'
  if (['array', 'list', 'set'].includes(type)) return 'array'
  if (['json', 'object', 'map'].includes(type)) return 'json'
  return type
}

export function typesCompatible(source?: string, target?: string): boolean {
  const sourceType = normalizeType(source)
  const targetType = normalizeType(target)
  // 人工数据集以 JSON 契约保存结构化值，JSON 数组应能映射到本体 array 属性。
  if (sourceType === 'json' && targetType === 'array') return true
  return sourceType === targetType
}

// ---------- 映射包 ----------

export function isHiddenMappingKey(key: string): boolean {
  return key.startsWith('__')
}

/** 用户字段：本体属性名 → 数据集列名，隐藏键与布尔值都剔掉。 */
export function userFieldMapping(bag: Record<string, string | boolean> | undefined): Record<string, string> {
  if (!bag) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(bag)) {
    if (isHiddenMappingKey(key) || typeof value !== 'string') continue
    result[key] = value
  }
  return result
}

export function appliedDatasetVersionId(bag: Record<string, string | boolean> | undefined): string | null {
  const value = bag?.__applied_dataset_version_id__
  return typeof value === 'string' && value ? value : null
}

// ---------- 数据集 ----------

export function normalizeCuratedStatus(status: string | null | undefined): DatasetReviewState {
  if (status === 'approved') return 'approved'
  if (status === 'rejected') return 'rejected'
  return 'pending_review'
}

export function isReviewIssue(state: DatasetReviewState): state is 'pending_review' | 'rejected' {
  return state === 'pending_review' || state === 'rejected'
}

/** 一行引用多个数据集时取最严重的审核异常：已驳回优先于待审核。 */
export function worstReviewState(datasets: MappingDataset[]): DatasetReviewState {
  const states = datasets.map((dataset) => dataset.review)
  if (states.includes('rejected')) return 'rejected'
  if (states.includes('pending_review')) return 'pending_review'
  return states.includes('approved') ? 'approved' : 'na'
}

export function qualityPercent(quality: number | null | undefined): number | null {
  if (quality == null || !Number.isFinite(Number(quality))) return null
  const value = Number(quality)
  return Math.round(value <= 1 ? value * 100 : value)
}

export function toMappingColumns(columns: DatasetSchemaColumn[]): MappingColumn[] {
  return columns.map((column) => ({ name: column.name, displayName: column.display_name || column.name, type: column.type }))
}

/** 映射引用的全部数据集 id（对象映射 + 关系映射的三种角色）。 */
export function referencedDatasetIds(
  mappings: readonly OntologyMapping[],
  linkMappings: readonly OntologyLinkMapping[],
): Set<string> {
  const ids = new Set<string>()
  for (const mapping of mappings) {
    if (mapping.curatedDatasetId) ids.add(mapping.curatedDatasetId)
  }
  for (const mapping of linkMappings) {
    for (const id of [mapping.srcDatasetId, mapping.tgtDatasetId, mapping.edgeDatasetId]) {
      if (id) ids.add(id)
    }
  }
  return ids
}

/**
 * 可出现在页面上的数据资产：成品数据集（已批准，或被映射引用——待审核/驳回时也要
 * 让审核人看到下游链路）+ 人工数据集。schema 由调用方补。
 */
export function buildDatasetBase(
  curated: readonly CuratedDataset[],
  overview: readonly DatasetOverviewItem[],
  referenced: ReadonlySet<string>,
): MappingDataset[] {
  const unique = new Map<string, MappingDataset>()
  for (const item of curated) {
    if (item.status !== 'approved' && !referenced.has(item.id)) continue
    unique.set(item.id, {
      id: item.id,
      name: item.name,
      rows: item.row_count,
      quality: item.quality_score,
      source: 'curated',
      sourceLabel: '成品数据集',
      review: normalizeCuratedStatus(item.status),
      columns: [],
    })
  }
  for (const item of overview) {
    if (item.source !== 'upload' && item.source !== 'manual') continue
    if (unique.has(item.id)) continue
    unique.set(item.id, {
      id: item.id,
      name: item.name,
      rows: item.rowcount,
      quality: null,
      source: 'manual',
      sourceLabel: '人工数据集',
      review: 'na',
      columns: [],
    })
  }
  return [...unique.values()]
}

export function toVersionRefs(versions: readonly DatasetVersionItem[]): DatasetVersionRef[] {
  return versions.map((item) => ({ id: item.id, versionNo: item.version_no, processedAt: item.processed_at }))
}

/** 在版本列表里定位「已灌入版本」；找不到（历史数据缺失）返回 null，调用方静默降级。 */
export function matchAppliedVersion(
  versions: readonly DatasetVersionRef[],
  appliedId: string | null,
): AppliedVersionInfo | null {
  if (!appliedId) return null
  const hit = versions.find((version) => version.id === appliedId)
  if (!hit || typeof hit.versionNo !== 'number') return null
  return { versionNo: hit.versionNo, processedAt: hit.processedAt ?? null }
}

// ---------- 格式化 ----------

export function formatCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return String(Math.trunc(Number(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const pad2 = (value: number) => String(value).padStart(2, '0')

/** 短日期时间 `MM-DD HH:mm`；非法输入返回空串，调用方自行省略该段。 */
export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/** 完整日期时间 `YYYY-MM-DD HH:mm`，用于 title 悬浮提示。 */
export function formatFullDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

// ---------- URL 参数 ----------

export function formatSelection(selection: MappingSelection): string {
  return `${selection.kind}:${selection.id}`
}

/** URL element 参数解析：`object:<id>` / `relation:<id>`，其余一律忽略。 */
export function parseSelection(raw: string | null | undefined): MappingSelection | null {
  if (!raw) return null
  const separator = raw.indexOf(':')
  if (separator <= 0 || separator === raw.length - 1) return null
  const kind = raw.slice(0, separator)
  const id = raw.slice(separator + 1)
  return kind === 'object' || kind === 'relation' ? { kind, id } : null
}

/** 视图 / 筛选 / 搜索词按本体存在 sessionStorage，读写都容错（隐私模式会抛）。 */
export function readSessionView(ontologyId: string): MappingViewMode {
  try {
    return sessionStorage.getItem(sessionKey('view', ontologyId)) === 'panorama' ? 'panorama' : 'list'
  } catch {
    return 'list'
  }
}

export function writeSessionView(ontologyId: string, value: MappingViewMode): void {
  writeSession('view', ontologyId, value)
}

export function readSessionFilter(ontologyId: string): MappingFilter {
  try {
    const value = sessionStorage.getItem(sessionKey('filter', ontologyId))
    return value === 'issue' || value === 'object' || value === 'relation' ? value : 'all'
  } catch {
    return 'all'
  }
}

export function writeSessionFilter(ontologyId: string, value: MappingFilter): void {
  writeSession('filter', ontologyId, value)
}

export function readSessionSearch(ontologyId: string): string {
  try {
    return sessionStorage.getItem(sessionKey('search', ontologyId)) ?? ''
  } catch {
    return ''
  }
}

export function writeSessionSearch(ontologyId: string, value: string): void {
  writeSession('search', ontologyId, value)
}

function sessionKey(field: 'view' | 'filter' | 'search', ontologyId: string): string {
  return `onto:mapping-${field}:${ontologyId}`
}

function writeSession(field: 'view' | 'filter' | 'search', ontologyId: string, value: string): void {
  try {
    sessionStorage.setItem(sessionKey(field, ontologyId), value)
  } catch {
    // 存不下不影响使用
  }
}

// ---------- 行模型 ----------

function targetProperties(properties: readonly OntologyProperty[] = []): OntologyProperty[] {
  return properties.filter((property) => property.source !== 'computed')
}

function propertyLabel(property: OntologyProperty | undefined, fallback: string): string {
  return property?.displayName || property?.name || fallback
}

export function resolveMappingTargetId(mapping: OntologyMapping, objectTypes: readonly ObjectType[]): string | null {
  if (mapping.targetObjectTypeId) return mapping.targetObjectTypeId
  const byName = objectTypes.find((type) => type.name === mapping.entityClass)
  return byName?.id ?? null
}

export function linkMappingForType(
  type: LinkType,
  mappings: readonly OntologyLinkMapping[],
): OntologyLinkMapping | undefined {
  return mappings.find((mapping) => mapping.linkTypeId === type.id)
    ?? mappings.find((mapping) => mapping.relationType === type.name || mapping.relationType === type.displayName)
}

export function resolveRowStatus(
  mappingExists: boolean,
  datasetIds: string[],
  datasets: MappingDataset[],
  mappedFields: number,
  totalFields: number,
  instanceCount: number,
  fieldPairs: FieldPair[],
): MappingRowStatus {
  if (!mappingExists) return 'unmapped'
  if (datasetIds.length === 0 || datasets.length !== datasetIds.length) return 'missing-source'
  if (fieldPairs.some((pair) => pair.compatible === false)) return 'type-risk'
  if (mappedFields < totalFields) return 'incomplete'
  if (instanceCount === 0) return 'no-data'
  return 'ready'
}

export interface RowBuildInput {
  objectTypes: readonly ObjectType[]
  linkTypes: readonly LinkType[]
  mappings: readonly OntologyMapping[]
  linkMappings: readonly OntologyLinkMapping[]
  datasets: readonly MappingDataset[]
  objectCounts: ReadonlyMap<string, number>
  linkCounts: ReadonlyMap<string, number>
}

export interface RowBuildResult {
  objectRows: MappingRow[]
  relationRows: MappingRow[]
  rows: MappingRow[]
}

export function buildRows(input: RowBuildInput): RowBuildResult {
  const datasetById = new Map(input.datasets.map((dataset) => [dataset.id, dataset]))

  const objectRows = input.objectTypes.map((type): MappingRow => {
    const mapping = input.mappings.find((candidate) => resolveMappingTargetId(candidate, input.objectTypes) === type.id)
    const fields = userFieldMapping(mapping?.fieldMapping)
    const properties = targetProperties(type.properties)
    const datasetIds = mapping?.curatedDatasetId ? [mapping.curatedDatasetId] : []
    const datasets = datasetIds.map((id) => datasetById.get(id)).filter((item): item is MappingDataset => Boolean(item))
    const columns = datasets.flatMap((dataset) => dataset.columns)
    const fieldPairs = Object.entries(fields).map(([propertyName, columnName]): FieldPair => {
      const sourceColumn = columns.find((column) => column.name === columnName)
      const targetProperty = properties.find((property) => property.name === propertyName || property.id === propertyName)
      return {
        source: columnName,
        target: propertyLabel(targetProperty, propertyName),
        sourceType: sourceColumn?.type,
        targetType: targetProperty?.type,
        compatible: sourceColumn && targetProperty ? typesCompatible(sourceColumn.type, targetProperty.type) : undefined,
      }
    })
    const mappedNames = new Set(Object.keys(fields))
    const missingFields = properties
      .filter((property) => !mappedNames.has(property.name) && !mappedNames.has(property.id))
      .map((property) => propertyLabel(property, property.name))
    const instanceCount = input.objectCounts.get(type.id) ?? 0
    const mappingExists = Boolean(mapping)
    const appliedVersionByDataset: Record<string, string | null> = {}
    if (mapping?.curatedDatasetId) appliedVersionByDataset[mapping.curatedDatasetId] = appliedDatasetVersionId(mapping.fieldMapping)

    return {
      key: `object:${type.id}`,
      mappingId: mapping?.id ?? null,
      selection: { kind: 'object', id: type.id },
      kind: 'object',
      name: type.displayName || type.name,
      technicalName: type.name,
      datasets,
      datasetIds,
      appliedVersionByDataset,
      mappingExists,
      mappedFields: fieldPairs.length,
      totalFields: properties.length,
      instanceCount,
      status: resolveRowStatus(mappingExists, datasetIds, datasets, fieldPairs.length, properties.length, instanceCount, fieldPairs),
      fieldPairs,
      missingFields,
    }
  })

  const relationRows = input.linkTypes.map((type): MappingRow => {
    const mapping = linkMappingForType(type, input.linkMappings)
    const properties = targetProperties(type.properties)
    const datasetIds = [...new Set([
      mapping?.edgeDatasetId,
      mapping?.srcDatasetId,
      mapping?.tgtDatasetId,
    ].filter((id): id is string => Boolean(id)))]
    const datasets = datasetIds.map((id) => datasetById.get(id)).filter((item): item is MappingDataset => Boolean(item))
    const columns = datasets.flatMap((dataset) => dataset.columns)
    const fieldPairs: FieldPair[] = []
    if (mapping?.srcKey) fieldPairs.push({ source: mapping.srcKey, target: '源对象关联键' })
    if (mapping?.tgtKey) fieldPairs.push({ source: mapping.tgtKey, target: '目标对象关联键' })
    for (const [propertyName, columnName] of Object.entries(userFieldMapping(mapping?.fieldMapping))) {
      const sourceColumn = columns.find((column) => column.name === columnName)
      const targetProperty = properties.find((property) => property.name === propertyName || property.id === propertyName)
      fieldPairs.push({
        source: columnName,
        target: propertyLabel(targetProperty, propertyName),
        sourceType: sourceColumn?.type,
        targetType: targetProperty?.type,
        compatible: sourceColumn && targetProperty ? typesCompatible(sourceColumn.type, targetProperty.type) : undefined,
      })
    }
    const mappedNames = new Set(Object.keys(userFieldMapping(mapping?.fieldMapping)))
    const missingFields = [
      ...(!mapping?.srcKey ? ['源对象关联键'] : []),
      ...(!mapping?.tgtKey ? ['目标对象关联键'] : []),
      ...properties
        .filter((property) => !mappedNames.has(property.name) && !mappedNames.has(property.id))
        .map((property) => propertyLabel(property, property.name)),
    ]
    const instanceCount = input.linkCounts.get(type.id) ?? 0
    const mappingExists = Boolean(mapping)
    const totalFields = properties.length + 2
    const appliedVersionByDataset: Record<string, string | null> = {}
    for (const datasetId of datasetIds) appliedVersionByDataset[datasetId] = null

    return {
      key: `relation:${type.id}`,
      mappingId: mapping?.id ?? null,
      selection: { kind: 'relation', id: type.id },
      kind: 'relation',
      name: type.displayName || type.name,
      technicalName: type.name,
      datasets,
      datasetIds,
      appliedVersionByDataset,
      mappingExists,
      mappedFields: fieldPairs.length,
      totalFields,
      instanceCount,
      status: resolveRowStatus(mappingExists, datasetIds, datasets, fieldPairs.length, totalFields, instanceCount, fieldPairs),
      fieldPairs,
      missingFields,
    }
  })

  return { objectRows, relationRows, rows: [...objectRows, ...relationRows] }
}

export function filterRows(rows: readonly MappingRow[], filter: MappingFilter, search: string): MappingRow[] {
  const keyword = search.trim().toLowerCase()
  return rows.filter((row) => {
    if (filter === 'issue' && row.status === 'ready') return false
    if (filter === 'object' && row.kind !== 'object') return false
    if (filter === 'relation' && row.kind !== 'relation') return false
    if (!keyword) return true
    return [row.name, row.technicalName, ...row.datasets.map((dataset) => dataset.name)]
      .some((value) => value.toLowerCase().includes(keyword))
  })
}

export interface MappingSummary {
  readyCount: number
  totalCount: number
  fieldCoverage: number
  mappedFields: number
  totalFields: number
  totalInstances: number
  datasetCount: number
  curatedCount: number
  manualCount: number
  reviewIssueCount: number
  issueRows: MappingRow[]
  issueCounts: Array<{ status: MappingRowStatus; label: string; count: number }>
  allHealthy: boolean
}

const ISSUE_ORDER: readonly MappingRowStatus[] = ['unmapped', 'missing-source', 'type-risk', 'incomplete', 'no-data']

export function summarize(rows: readonly MappingRow[]): MappingSummary {
  const mappedFields = rows.reduce((sum, row) => sum + row.mappedFields, 0)
  const totalFields = rows.reduce((sum, row) => sum + row.totalFields, 0)
  const datasets = new Map<string, MappingDataset>()
  for (const row of rows) {
    for (const dataset of row.datasets) datasets.set(dataset.id, dataset)
  }
  const datasetList = [...datasets.values()]
  const curatedCount = datasetList.filter((dataset) => dataset.source === 'curated').length
  const reviewIssueCount = datasetList.filter((dataset) => isReviewIssue(dataset.review)).length
  const issueRows = rows.filter((row) => row.status !== 'ready')
  const issueCounts = ISSUE_ORDER
    .map((status) => ({ status, label: STATUS_LABEL[status], count: rows.filter((row) => row.status === status).length }))
    .filter((item) => item.count > 0)

  return {
    readyCount: rows.filter((row) => row.status === 'ready').length,
    totalCount: rows.length,
    fieldCoverage: totalFields ? Math.min(100, Math.round((mappedFields / totalFields) * 100)) : 0,
    mappedFields,
    totalFields,
    totalInstances: rows.reduce((sum, row) => sum + row.instanceCount, 0),
    datasetCount: datasetList.length,
    curatedCount,
    manualCount: datasetList.length - curatedCount,
    reviewIssueCount,
    issueRows,
    issueCounts,
    allHealthy: issueRows.length === 0 && reviewIssueCount === 0,
  }
}

// ---------- 链路全景 ----------

export type ChainNodeKind = 'dataset' | 'object' | 'relation'

export interface ChainNode {
  /** 数据集节点 `dataset:<id>`，元素节点就是行的 key。 */
  id: string
  kind: ChainNodeKind
}

export interface ChainLink {
  source: string
  target: string
}

export interface ChainModel {
  nodes: ChainNode[]
  links: ChainLink[]
  /** 有映射且可见数据集元素数；0 时渲染空态。 */
  mappedCount: number
}

export function buildChainModel(rows: readonly MappingRow[]): ChainModel {
  const nodes: ChainNode[] = []
  const links: ChainLink[] = []
  const seen = new Set<string>()
  let mappedCount = 0
  for (const row of rows) {
    if (!row.mappingExists || row.datasets.length === 0) continue
    mappedCount += 1
    nodes.push({ id: row.key, kind: row.kind })
    seen.add(row.key)
    for (const dataset of row.datasets) {
      const id = `dataset:${dataset.id}`
      if (!seen.has(id)) {
        seen.add(id)
        nodes.push({ id, kind: 'dataset' })
      }
      links.push({ source: id, target: row.key })
    }
  }
  return { nodes, links, mappedCount }
}

export type ChainNodeClick =
  | { type: 'preview-dataset'; id: string }
  | { type: 'select-element'; key: string }
  | null

export function resolveChainNodeClick(node: { id?: string; kind?: string } | undefined): ChainNodeClick {
  if (!node?.id || !node.kind) return null
  if (node.kind === 'dataset') return { type: 'preview-dataset', id: node.id.replace(/^dataset:/, '') }
  if (node.kind === 'object' || node.kind === 'relation') return { type: 'select-element', key: node.id }
  return null
}

/** 二分图的直接上下游：节点自身 + 与之相连的节点。 */
export function collectNeighborhood(nodeId: string, links: readonly ChainLink[]): Set<string> {
  const ids = new Set<string>([nodeId])
  for (const link of links) {
    if (link.source === nodeId) ids.add(link.target)
    if (link.target === nodeId) ids.add(link.source)
  }
  return ids
}

export interface ChainLayoutOptions {
  /** 右列相对左列的横向间距。 */
  columnX: number
  nodeHeight: number
  gap: number
  headerHeight: number
}

export interface ChainLayout {
  positions: Record<string, { x: number; y: number }>
  height: number
}

/** 两列布局：矮列相对最高列垂直居中，让整图重心均衡。 */
export function layoutChain(model: ChainModel, options: ChainLayoutOptions): ChainLayout {
  const { columnX, nodeHeight, gap, headerHeight } = options
  const datasets = model.nodes.filter((node) => node.kind === 'dataset')
  const elements = model.nodes.filter((node) => node.kind !== 'dataset')
  const stack = (count: number) => count * nodeHeight + Math.max(count - 1, 0) * gap
  const tallest = Math.max(datasets.length, elements.length)
  const positions: Record<string, { x: number; y: number }> = {}
  const place = (list: ChainNode[], column: number) => {
    const offset = (stack(tallest) - stack(list.length)) / 2
    list.forEach((node, index) => {
      positions[node.id] = { x: column * columnX, y: headerHeight + offset + index * (nodeHeight + gap) }
    })
  }
  place(datasets, 0)
  place(elements, 1)
  return { positions, height: headerHeight + stack(tallest) }
}
