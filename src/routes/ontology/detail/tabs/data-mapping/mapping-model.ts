// 数据映射标签的纯逻辑：行状态判定、字段对照、审核态、已灌入版本、链路全景模型。
// 由 OpenOntology 的 mapping-review.ts / mapping-data.ts 搬到 console；最大的差异在
// fieldMapping 的方向：console 快照里是「本体属性名 → 数据集列名」，原项目是反的。
import type {
  CuratedDataset,
  DatasetOverviewItem,
  DatasetSchemaColumn,
  DatasetVersionItem,
  LinkType,
  MappingApplyResult,
  MappingFieldBag,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
} from '@/interfaces/ontology/model'
import { mappingTargetId } from '../../../mapping-target'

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
  id: number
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
  datasetIds: number[]
  /** 每个引用数据集最近一次灌入的版本 id；关系映射按边、源、目标角色取，后端没回填时为 null。 */
  appliedVersionByDataset: Record<number, number | null>
  mappingExists: boolean
  mappedFields: number
  totalFields: number
  instanceCount: number
  status: MappingRowStatus
  fieldPairs: FieldPair[]
  missingFields: string[]
}

export interface DatasetVersionRef {
  id: number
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

/** 血缘弹窗「下一步」的文案，照参考原文。 */
export const STATUS_NEXT_STEP: Record<MappingRowStatus, string> = {
  ready: '数据链路已连通并持续产出实例。如需调整字段连接或更换数据资产，需在草稿版本中修改。',
  'no-data': '映射已连通但尚未灌入数据，可直接灌入产出实例；如需调整映射配置，需在草稿版本中修改。',
  unmapped: '该元素尚未连接数据资产。建立映射需在草稿版本中进行：前往图谱页，基于当前发布创建草稿后即可配置。',
  incomplete: '仍有字段未连接数据列。可先查看字段级映射定位缺口；补齐需在草稿版本中进行。',
  'type-risk': '部分来源字段与本体字段类型不一致，灌入后可能产生异常值。可查看字段级映射核对；修改需在草稿版本中进行。',
  'missing-source': '映射引用的数据资产当前不可见，可能被删除或已失效。需在草稿版本中重新绑定数据资产。',
}

export const REVIEW_LABEL: Record<Exclude<DatasetReviewState, 'approved' | 'na'>, string> = {
  pending_review: '待审核',
  rejected: '已拒绝',
}

export const REVIEW_REASON: Record<Exclude<DatasetReviewState, 'approved' | 'na'>, string> = {
  pending_review: '数据集待审核，批准后可预览',
  rejected: '数据集已拒绝，仅保留审计，不可预览',
}

/** 状态徽标的颜色（UBadge color），清单、血缘弹窗与全景节点共用；照参考，待补齐、类型风险、暂无实例都是警告色。 */
export type StatusColor = 'success' | 'warning' | 'error' | 'neutral'

export const STATUS_COLOR: Record<MappingRowStatus, StatusColor> = {
  ready: 'success',
  'no-data': 'warning',
  incomplete: 'warning',
  'type-risk': 'warning',
  unmapped: 'neutral',
  'missing-source': 'error',
}

/** 审核异常徽标的颜色：已拒绝用错误色，待审核用警告色。 */
export const REVIEW_COLOR: Record<Exclude<DatasetReviewState, 'approved' | 'na'>, StatusColor> = {
  pending_review: 'warning',
  rejected: 'error',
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
export function userFieldMapping(bag: MappingFieldBag | undefined): Record<string, string> {
  if (!bag) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(bag)) {
    if (isHiddenMappingKey(key) || typeof value !== 'string') continue
    result[key] = value
  }
  return result
}

function numberField(bag: MappingFieldBag | undefined, key: string): number | null {
  const value = bag?.[key]
  return typeof value === 'number' ? value : null
}

/** 对象映射最近一次灌入所用的数据集版本。 */
export function appliedDatasetVersionId(bag: MappingFieldBag | undefined): number | null {
  return numberField(bag, '__applied_dataset_version_id__')
}

export interface LinkDatasetRoles {
  srcDatasetId?: number | null
  tgtDatasetId?: number | null
  edgeDatasetId?: number | null
}

/** 关系映射按数据集角色取最近一次灌入版本；胖关系的审核生命周期挂在边数据集上，边优先于源、目标。 */
export function appliedLinkVersionId(bag: MappingFieldBag | undefined, roles: LinkDatasetRoles, datasetId: number): number | null {
  if (roles.edgeDatasetId && datasetId === roles.edgeDatasetId) return numberField(bag, '__applied_edge_version_id__')
  if (roles.srcDatasetId && datasetId === roles.srcDatasetId) return numberField(bag, '__applied_source_version_id__')
  if (roles.tgtDatasetId && datasetId === roles.tgtDatasetId) return numberField(bag, '__applied_target_version_id__')
  return null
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

/** 来源数据平均质量：只算有质量分的数据集，先换成百分制再取平均、最后取整；都没有时返回 null。 */
export function averageQuality(datasets: readonly Pick<MappingDataset, 'quality'>[]): number | null {
  const values = datasets
    .map((dataset) => dataset.quality)
    .filter((quality): quality is number => quality != null && Number.isFinite(Number(quality)))
    .map((quality) => (Number(quality) <= 1 ? Number(quality) * 100 : Number(quality)))
  if (!values.length) return null
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

export function toMappingColumns(columns: DatasetSchemaColumn[]): MappingColumn[] {
  return columns.map((column) => ({ name: column.name, displayName: column.display_name || column.name, type: column.type }))
}

/** 数据预览的列：接口没返回列名时退回数据集 schema 里的列（照参考）。 */
export function previewColumns(resultColumns: readonly string[] | null | undefined, dataset: Pick<MappingDataset, 'columns'>): string[] {
  return resultColumns?.length ? [...resultColumns] : dataset.columns.map((column) => column.name)
}

/** 映射引用的全部数据集 id（对象映射 + 关系映射的三种角色）。 */
export function referencedDatasetIds(
  mappings: readonly OntologyMapping[],
  linkMappings: readonly OntologyLinkMapping[],
): Set<number> {
  const ids = new Set<number>()
  for (const mapping of mappings) {
    if (mapping.curated_dataset_id) ids.add(mapping.curated_dataset_id)
  }
  for (const mapping of linkMappings) {
    for (const id of [mapping.src_dataset_id, mapping.tgt_dataset_id, mapping.edge_dataset_id]) {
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
  referenced: ReadonlySet<number>,
): MappingDataset[] {
  const unique = new Map<number, MappingDataset>()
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
  appliedId: number | null,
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

/** 实例数据标签的 `type` 参数：对象 `object:<id>`，关系在实例侧叫 link，写 `link:<id>`。 */
export function instanceTypeParam(selection: MappingSelection): string {
  return `${selection.kind === 'object' ? 'object' : 'link'}:${selection.id}`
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
export function readSessionView(ontologyId: number): MappingViewMode {
  try {
    return sessionStorage.getItem(sessionKey('view', ontologyId)) === 'panorama' ? 'panorama' : 'list'
  } catch {
    return 'list'
  }
}

export function writeSessionView(ontologyId: number, value: MappingViewMode): void {
  writeSession('view', ontologyId, value)
}

export function readSessionFilter(ontologyId: number): MappingFilter {
  try {
    const value = sessionStorage.getItem(sessionKey('filter', ontologyId))
    return value === 'issue' || value === 'object' || value === 'relation' ? value : 'all'
  } catch {
    return 'all'
  }
}

export function writeSessionFilter(ontologyId: number, value: MappingFilter): void {
  writeSession('filter', ontologyId, value)
}

export function readSessionSearch(ontologyId: number): string {
  try {
    return sessionStorage.getItem(sessionKey('search', ontologyId)) ?? ''
  } catch {
    return ''
  }
}

export function writeSessionSearch(ontologyId: number, value: string): void {
  writeSession('search', ontologyId, value)
}

function sessionKey(field: 'view' | 'filter' | 'search', ontologyId: number): string {
  return `onto:mapping-${field}:${ontologyId}`
}

function writeSession(field: 'view' | 'filter' | 'search', ontologyId: number, value: string): void {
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
  return property?.display_name || property?.name || fallback
}

/** 照参考 mappingTargetId：本地绑定优先，其次后端解析结果（见 routes/ontology/mapping-target.ts）。 */
export function resolveMappingTargetId(mapping: OntologyMapping, objectTypes: readonly ObjectType[]): string | null {
  return mappingTargetId(mapping, objectTypes)
}

export function linkMappingForType(
  type: LinkType,
  mappings: readonly OntologyLinkMapping[],
): OntologyLinkMapping | undefined {
  return mappings.find((mapping) => mapping.link_type_id === type.id)
    ?? mappings.find((mapping) => mapping.relation_type === type.name || mapping.relation_type === type.display_name)
}

export function resolveRowStatus(
  mappingExists: boolean,
  datasetIds: number[],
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
    const fields = userFieldMapping(mapping?.field_mapping)
    const properties = targetProperties(type.properties)
    const datasetIds = mapping?.curated_dataset_id ? [mapping.curated_dataset_id] : []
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
    const appliedVersionByDataset: Record<number, number | null> = {}
    if (mapping?.curated_dataset_id) appliedVersionByDataset[mapping.curated_dataset_id] = appliedDatasetVersionId(mapping.field_mapping)

    return {
      key: `object:${type.id}`,
      mappingId: mapping?.id ?? null,
      selection: { kind: 'object', id: type.id },
      kind: 'object',
      name: type.display_name || type.name,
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
      mapping?.edge_dataset_id,
      mapping?.src_dataset_id,
      mapping?.tgt_dataset_id,
    ].filter((id): id is number => Boolean(id)))]
    const datasets = datasetIds.map((id) => datasetById.get(id)).filter((item): item is MappingDataset => Boolean(item))
    const columns = datasets.flatMap((dataset) => dataset.columns)
    const fieldPairs: FieldPair[] = []
    if (mapping?.src_key) fieldPairs.push({ source: mapping.src_key, target: '源对象关联键' })
    if (mapping?.tgt_key) fieldPairs.push({ source: mapping.tgt_key, target: '目标对象关联键' })
    for (const [propertyName, columnName] of Object.entries(userFieldMapping(mapping?.field_mapping))) {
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
    const mappedNames = new Set(Object.keys(userFieldMapping(mapping?.field_mapping)))
    const missingFields = [
      ...(!mapping?.src_key ? ['源对象关联键'] : []),
      ...(!mapping?.tgt_key ? ['目标对象关联键'] : []),
      ...properties
        .filter((property) => !mappedNames.has(property.name) && !mappedNames.has(property.id))
        .map((property) => propertyLabel(property, property.name)),
    ]
    const instanceCount = input.linkCounts.get(type.id) ?? 0
    const mappingExists = Boolean(mapping)
    const totalFields = properties.length + 2
    const roles: LinkDatasetRoles = {
      srcDatasetId: mapping?.src_dataset_id,
      tgtDatasetId: mapping?.tgt_dataset_id,
      edgeDatasetId: mapping?.edge_dataset_id,
    }
    const appliedVersionByDataset: Record<number, number | null> = {}
    for (const datasetId of datasetIds) appliedVersionByDataset[datasetId] = appliedLinkVersionId(mapping?.field_mapping, roles, datasetId)

    return {
      key: `relation:${type.id}`,
      mappingId: mapping?.id ?? null,
      selection: { kind: 'relation', id: type.id },
      kind: 'relation',
      name: type.display_name || type.name,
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
  const datasets = new Map<number, MappingDataset>()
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

export interface ReadinessView {
  /** ready：全部可用；review：链路都通，只有来源数据集审核异常；issue：有本体元素需要处理。 */
  state: 'ready' | 'review' | 'issue'
  title: string
  /** 各状态计数，只有 issue 时有；另两种的参考副行是释义句，按「少副文字」不放。 */
  detail: string
}

/** 汇总区的结论：照参考分三种口径，只有审核异常时单独成句。 */
export function readinessView(summary: MappingSummary): ReadinessView {
  if (summary.allHealthy) {
    return {
      state: 'ready',
      title: '当前数据链路可用',
      detail: '',
    }
  }
  if (summary.issueRows.length === 0) {
    return {
      state: 'review',
      title: `数据链路已连通，但 ${summary.reviewIssueCount} 个来源数据集审核状态异常`,
      detail: '',
    }
  }
  return {
    state: 'issue',
    title: `${summary.issueRows.length} 个本体元素需要处理`,
    detail: [
      ...summary.issueCounts.map((item) => `${item.label} ${item.count}`),
      ...(summary.reviewIssueCount > 0 ? [`审核异常 ${summary.reviewIssueCount}`] : []),
    ].join(' · '),
  }
}

/** 清单里的字段连接进度：本体字段总数为 0 时照参考画满。 */
export function fieldPercent(row: Pick<MappingRow, 'mappedFields' | 'totalFields'>): number {
  return row.totalFields ? Math.min(100, Math.round((row.mappedFields / row.totalFields) * 100)) : 100
}

/** 重新灌入的结果，照参考留在血缘弹窗里显示。 */
export interface ReconcileFeedback {
  mappingId: string
  tone: 'success' | 'error'
  message: string
}

/** 重新灌入成功后留在弹窗里的结果句。 */
export function reconcileSuccessMessage(result: MappingApplyResult): string {
  const evaluated = result.sentinel_dispatch?.evaluated ?? 0
  const fired = result.sentinel_dispatch?.fired ?? 0
  return `灌入完成：对象实例 ${result.total_entities ?? 0} 条、关系实例 ${result.total_relations ?? 0} 条已更新；哨兵评估 ${evaluated} 次、触发 ${fired} 次。`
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
  | { type: 'preview-dataset'; id: number }
  | { type: 'select-element'; key: string }
  | null

export function resolveChainNodeClick(node: { id?: string; kind?: string } | undefined): ChainNodeClick {
  if (!node?.id || !node.kind) return null
  if (node.kind === 'dataset') return { type: 'preview-dataset', id: Number(node.id.replace(/^dataset:/, '')) }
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

/** 两列列头上的数量：来源数据资产数、本体元素数。 */
export function chainColumnCounts(model: ChainModel): { datasets: number; elements: number } {
  const datasets = model.nodes.filter((node) => node.kind === 'dataset').length
  return { datasets, elements: model.nodes.length - datasets }
}

// ---------- 全景节点拖拽位置（localStorage，按本体隔离） ----------

export type ChainPositions = Record<string, { x: number; y: number }>

function chainPositionsKey(ontologyId: number): string {
  return `onto:mapping-chain-positions:${ontologyId}`
}

/** 只留下坐标是有限数字的条目，存储被改坏时不让节点飞出画布。 */
export function sanitizeChainPositions(value: unknown): ChainPositions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: ChainPositions = {}
  for (const [id, point] of Object.entries(value as Record<string, unknown>)) {
    if (!point || typeof point !== 'object') continue
    const { x, y } = point as { x?: unknown; y?: unknown }
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) result[id] = { x, y }
  }
  return result
}

/** 读写都容错：隐私模式或存储写满时退回自动布局，不影响使用。 */
export function readChainPositions(ontologyId: number): ChainPositions {
  try {
    const raw = localStorage.getItem(chainPositionsKey(ontologyId))
    return raw ? sanitizeChainPositions(JSON.parse(raw)) : {}
  } catch {
    return {}
  }
}

export function writeChainPositions(ontologyId: number, positions: ChainPositions): void {
  try {
    localStorage.setItem(chainPositionsKey(ontologyId), JSON.stringify(positions))
  } catch {
    // 存不下不影响使用
  }
}
