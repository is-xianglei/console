import type { MockOntology, MockSnapshot, MockVersion } from '@/constants/ontology'
import { lastDays } from './mock-engine'
import { instanceLabel } from '@/constants/ontology/runtime'
import { utcDate } from '@/constants/ontology/random'
import type {
  AdoptLegacyPayload,
  InstanceFactsParams,
  InstanceFilters,
  InstanceStatsParams,
  LinkListParams,
  ObjectListParams,
} from '@/interfaces/ontology/api'
import type {
  AdoptLegacyResult,
  AssociatedDataset,
  InstanceCatalog,
  InstanceFact,
  InstancePage,
  InstanceStatsField,
  InstanceTypeStats,
  LinkRow,
  ObjectInstance,
  ObjectRow,
  OntologyProperty,
  ReleaseSummary,
  SchemaProperty,
  StatsDailyPoint,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { findOntology, requireCurrentRelease, respond, settle, store } from './mock-store'

// 当前为 mock 实现（v2 formal instance-browser，camelCase）。后端就绪后改为
// request<T>('/v2/formal/ontologies/{id}/instance-browser/...')，签名与返回值不变。
// 所有函数在本体未发布时抛 409 current_release_missing。

function releaseSummary(release: MockVersion): ReleaseSummary {
  return { id: release.node.id, version: release.node.version_number, publishedAt: release.node.published_at }
}

function schemaProperties(properties: OntologyProperty[] = []): SchemaProperty[] {
  return properties.map((item) => ({ id: item.id, name: item.name, displayName: item.displayName, type: item.type, required: item.required, source: item.source ?? 'stored' }))
}

function associatedDatasets(snapshot: MockSnapshot, kind: 'object' | 'link', typeId: string): AssociatedDataset[] {
  const datasets = new Map(store().datasets.map((item) => [item.id, item]))
  const roles = new Map<string, Set<string>>()
  const add = (datasetId: string | null, role: string) => {
    if (!datasetId) return
    const set = roles.get(datasetId) ?? new Set<string>()
    set.add(role)
    roles.set(datasetId, set)
  }
  if (kind === 'object') {
    for (const mapping of snapshot.mappings) {
      const target = mapping.targetObjectTypeId ?? snapshot.objectTypes.find((item) => item.name === mapping.entityClass)?.id
      if (target === typeId) add(mapping.curatedDatasetId, 'object')
    }
  } else {
    for (const mapping of snapshot.linkMappings.filter((item) => item.linkTypeId === typeId)) {
      add(mapping.srcDatasetId, 'source')
      add(mapping.tgtDatasetId, 'target')
      add(mapping.edgeDatasetId, 'edge')
    }
  }
  return [...roles.entries()].map(([id, set]) => {
    const dataset = datasets.get(id)
    return {
      id,
      name: dataset?.name ?? id,
      kind: dataset ? (dataset.kind === 'curated' ? 'curated' : 'manual') : null,
      roles: [...set],
      available: Boolean(dataset) && (dataset!.kind !== 'curated' || dataset!.status === 'approved'),
    }
  })
}

function matchesFilters(values: Record<string, unknown>, filters: InstanceFilters | undefined): boolean {
  if (!filters) return true
  return Object.entries(filters).every(([name, allowed]) => !allowed.length || allowed.some((value) => String(values[name]) === String(value)))
}

function matchesKeyword(values: Array<unknown>, keyword: string): boolean {
  if (!keyword) return true
  return values.some((value) => value !== null && value !== undefined && String(value).toLowerCase().includes(keyword))
}

function paginate<T>(items: T[], page = 1, pageSize = 20): { items: T[]; page: number; pageSize: number } {
  const safePage = Math.max(1, page)
  const safeSize = Math.max(1, Math.min(200, pageSize))
  return { items: items.slice((safePage - 1) * safeSize, safePage * safeSize), page: safePage, pageSize: safeSize }
}

function legacyStatus(ontology: MockOntology): InstanceCatalog['legacyProjection'] {
  const objectInstances = ontology.runtime.legacyInstances.length
  const linkInstances = ontology.runtime.legacyLinks.length
  const total = objectInstances + linkInstances
  return {
    objectInstances,
    linkInstances,
    total,
    canAdopt: total > 0,
    recommendedAction: total > 0 ? 'adopt_legacy' : 'none',
    blockingReasons: [],
  }
}

/** 实例目录（GET /api/v2/formal/ontologies/{id}/instance-browser/catalog）：对象/关系类型、实例数、关联数据集与历史实例状态。 */
export async function getCatalog(id: string): Promise<InstanceCatalog> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  const snapshot = release.snapshot
  const objectCounts = new Map<string, number>()
  for (const item of ontology.runtime.instances) objectCounts.set(item.objectTypeId, (objectCounts.get(item.objectTypeId) ?? 0) + 1)
  const linkCounts = new Map<string, number>()
  for (const item of ontology.runtime.links) linkCounts.set(item.linkTypeId, (linkCounts.get(item.linkTypeId) ?? 0) + 1)
  return respond({
    release: releaseSummary(release),
    objectTypes: snapshot.objectTypes.map((item) => ({
      id: item.id, name: item.name, displayName: item.displayName, description: item.description, icon: item.icon ?? null, color: item.color ?? null,
      primaryKey: item.primaryKey, properties: schemaProperties(item.properties), instanceCount: objectCounts.get(item.id) ?? 0,
      associatedDatasets: associatedDatasets(snapshot, 'object', item.id),
    })),
    linkTypes: snapshot.linkTypes.map((item) => ({
      id: item.id, name: item.name, displayName: item.displayName, description: item.description, icon: null,
      color: snapshot.objectTypes.find((type) => type.id === item.sourceObjectTypeId)?.color ?? null,
      sourceObjectTypeId: item.sourceObjectTypeId, targetObjectTypeId: item.targetObjectTypeId, cardinality: item.cardinality,
      properties: schemaProperties(item.properties), instanceCount: linkCounts.get(item.id) ?? 0,
      associatedDatasets: associatedDatasets(snapshot, 'link', item.id),
    })),
    legacyProjection: legacyStatus(ontology),
  })
}

/**
 * 对象实例分页（GET /api/v2/formal/ontologies/{id}/instance-browser/objects）。按更新时间倒序；
 * keyword 匹配实例 ID 与任意属性值；filters 为「属性名 → 允许值」（含计算属性）；source 按数据出处过滤。
 */
export async function listObjects(id: string, params: ObjectListParams): Promise<InstancePage<ObjectRow>> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  if (!release.snapshot.objectTypes.some((item) => item.id === params.object_type_id)) throw new ApiError('对象类型不存在', 'object_type_not_found', 404)
  const keyword = params.keyword?.trim().toLowerCase() ?? ''
  const rows = ontology.runtime.instances
    .filter((item) => item.objectTypeId === params.object_type_id)
    .filter((item) => !params.source || item.source === params.source)
    .filter((item) => matchesKeyword([item.id, ...Object.values(item.properties)], keyword))
    .filter((item) => matchesFilters({ ...item.properties, ...item.computed }, params.filters))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const page = paginate(rows, params.page, params.page_size)
  return respond({ release: releaseSummary(release), items: page.items, total: rows.length, page: page.page, pageSize: page.pageSize })
}

/** 关系实例分页（GET /api/v2/formal/ontologies/{id}/instance-browser/links），带两端实例摘要。 */
export async function listLinks(id: string, params: LinkListParams): Promise<InstancePage<LinkRow>> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  if (!release.snapshot.linkTypes.some((item) => item.id === params.link_type_id)) throw new ApiError('关系类型不存在', 'link_type_not_found', 404)
  const byId = new Map(ontology.runtime.instances.map((item) => [item.id, item]))
  const endpoint = (instanceId: string) => {
    const instance = byId.get(instanceId)
    if (!instance) return null
    const objectType = release.snapshot.objectTypes.find((item) => item.id === instance.objectTypeId)
    return { id: instance.id, objectTypeId: instance.objectTypeId, label: instanceLabel(objectType, instance), externalId: instance.externalId }
  }
  const keyword = params.keyword?.trim().toLowerCase() ?? ''
  const rows: LinkRow[] = ontology.runtime.links
    .filter((item) => item.linkTypeId === params.link_type_id)
    .map((item) => ({ ...item, sourceObject: endpoint(item.sourceObjectId), targetObject: endpoint(item.targetObjectId) }))
    .filter((item) => matchesKeyword([item.id, item.sourceObjectId, item.targetObjectId, item.sourceObject?.label, item.targetObject?.label, ...Object.values(item.properties)], keyword))
    .filter((item) => matchesFilters(item.properties, params.filters))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const page = paginate(rows, params.page, params.page_size)
  return respond({ release: releaseSummary(release), items: page.items, total: rows.length, page: page.page, pageSize: page.pageSize })
}

function dailyCounts(dates: string[], times: string[]): StatsDailyPoint[] {
  const counts = new Map(dates.map((date) => [date, 0]))
  for (const time of times) {
    const date = utcDate(time)
    if (counts.has(date)) counts.set(date, counts.get(date)! + 1)
  }
  return dates.map((date) => ({ date, count: counts.get(date)! }))
}

function fieldStats(properties: OntologyProperty[], records: Array<Record<string, unknown>>): InstanceStatsField[] {
  const total = records.length
  return properties.map((property) => {
    const values = records.map((item) => item[property.name]).filter((value) => value !== null && value !== undefined && value !== '')
    const coverage = total ? values.length / total : 0
    const base = { name: property.name, label: property.displayName, type: property.type, coverage }
    if (property.type === 'number') {
      const numbers = values.map(Number).filter((value) => Number.isFinite(value))
      if (!numbers.length) return { ...base, kind: 'number' as const }
      const min = Math.min(...numbers)
      const max = Math.max(...numbers)
      const buckets = max > min ? 8 : 1
      const width = max > min ? (max - min) / buckets : 1
      const counts = new Array<number>(buckets).fill(0)
      for (const value of numbers) counts[Math.min(buckets - 1, Math.floor((value - min) / width))] += 1
      const histogram = counts.map((count, index) => ({
        from: Number((min + index * width).toFixed(2)),
        to: Number((min + (index + 1) * width).toFixed(2)),
        count,
      }))
      return { ...base, kind: 'number' as const, min, max, avg: Number((numbers.reduce((sum, value) => sum + value, 0) / numbers.length).toFixed(2)), histogram }
    }
    if (property.type === 'date' || property.type === 'datetime') {
      const sorted = values.map(String).sort()
      return { ...base, kind: 'date' as const, min: sorted[0], max: sorted[sorted.length - 1] }
    }
    const counts = new Map<string, { value: string | number | boolean; count: number }>()
    for (const value of values) {
      const keyValue = typeof value === 'boolean' || typeof value === 'number' ? value : String(value)
      const entry = counts.get(String(keyValue)) ?? { value: keyValue, count: 0 }
      entry.count += 1
      counts.set(String(keyValue), entry)
    }
    const distinct = counts.size
    if (property.type === 'boolean' || property.validation?.enum || distinct <= 12) {
      const sorted = [...counts.values()].sort((a, b) => b.count - a.count)
      const top = sorted.slice(0, 10)
      return { ...base, kind: 'category' as const, distinct, values: top, otherCount: sorted.slice(10).reduce((sum, item) => sum + item.count, 0) }
    }
    return { ...base, kind: 'text' as const, distinct }
  })
}

/**
 * 类型数据画像（GET /api/v2/formal/ontologies/{id}/instance-browser/stats?object_type_id= | link_type_id=）：
 * 字段覆盖率、分类取值、数值直方图、近 30 天新增/更新、来源构成。
 */
export async function getStats(id: string, params: InstanceStatsParams): Promise<InstanceTypeStats> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  const dates = lastDays(new Date(), 30)
  if ('object_type_id' in params) {
    const objectType = release.snapshot.objectTypes.find((item) => item.id === params.object_type_id)
    if (!objectType) throw new ApiError('对象类型不存在', 'object_type_not_found', 404)
    const instances = ontology.runtime.instances.filter((item) => item.objectTypeId === objectType.id)
    const bySource = new Map<string, number>()
    for (const item of instances) bySource.set(item.source, (bySource.get(item.source) ?? 0) + 1)
    return respond({
      release: releaseSummary(release),
      kind: 'object',
      objectTypeId: objectType.id,
      total: instances.length,
      truncated: false,
      createdDaily: dailyCounts(dates, instances.map((item) => item.createdAt)),
      updatedDaily: dailyCounts(dates, instances.filter((item) => item.updatedAt !== item.createdAt).map((item) => item.updatedAt)),
      bySource: [...bySource.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
      fields: fieldStats(objectType.properties, instances.map((item) => ({ ...item.properties, ...item.computed }))),
    })
  }
  const linkType = release.snapshot.linkTypes.find((item) => item.id === params.link_type_id)
  if (!linkType) throw new ApiError('关系类型不存在', 'link_type_not_found', 404)
  const links = ontology.runtime.links.filter((item) => item.linkTypeId === linkType.id)
  return respond({
    release: releaseSummary(release),
    kind: 'link',
    linkTypeId: linkType.id,
    total: links.length,
    truncated: false,
    createdDaily: dailyCounts(dates, links.map((item) => item.createdAt)),
    fields: fieldStats(linkType.properties ?? [], links.map((item) => item.properties)),
  })
}

/** 实例属性级事实（GET /api/v2/formal/ontologies/{id}/instances/{instanceId}/facts?limit=&offset=），时间倒序；默认 limit 20。 */
export async function getInstanceFacts(id: string, instanceId: string, params: InstanceFactsParams = {}): Promise<InstanceFact[]> {
  const ontology = findOntology(id)
  requireCurrentRelease(ontology)
  if (!ontology.runtime.instances.some((item) => item.id === instanceId)) throw new ApiError('实例不存在', 'instance_not_found', 404)
  const offset = Math.max(0, params.offset ?? 0)
  const limit = Math.max(1, Math.min(200, params.limit ?? 20))
  const facts = ontology.runtime.facts
    .filter((item) => item.instanceId === instanceId)
    .filter((item) => !params.property_name || item.propertyName === params.property_name)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
  return respond(facts.slice(offset, offset + limit))
}

/**
 * 把未归属的历史实例归属到当前发布（POST /api/v2/formal/ontologies/{id}/instance-browser/adopt-legacy）。
 * 期望值与服务端不一致时 409 legacy_projection_changed；没有可归属实例时 409 legacy_projection_empty。
 */
export async function adoptLegacy(id: string, payload: AdoptLegacyPayload): Promise<AdoptLegacyResult> {
  await settle()
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology, payload.expectedReleaseId)
  const runtime = ontology.runtime
  if (!runtime.legacyInstances.length && !runtime.legacyLinks.length) throw new ApiError('没有需要归属的历史实例', 'legacy_projection_empty', 409)
  if (payload.expectedObjectInstances !== runtime.legacyInstances.length || payload.expectedLinkInstances !== runtime.legacyLinks.length) {
    throw new ApiError('历史实例数量已变化，请刷新后重试', 'legacy_projection_changed', 409, {
      objectInstances: runtime.legacyInstances.length,
      linkInstances: runtime.legacyLinks.length,
    })
  }
  const adopted: ObjectInstance[] = runtime.legacyInstances
  runtime.instances.push(...adopted)
  runtime.links.push(...runtime.legacyLinks)
  const result = { releaseId: release.node.id, adoptedObjectInstances: adopted.length, adoptedLinkInstances: runtime.legacyLinks.length }
  runtime.legacyInstances = []
  runtime.legacyLinks = []
  return structuredClone(result)
}
