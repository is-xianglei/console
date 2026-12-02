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
  InstanceCatalog,
  InstanceAsOf,
  InstanceFact,
  ObjectSetAggregate,
  InstancePage,
  InstanceTypeStats,
  LinkRow,
  ObjectRow,
} from '@/interfaces/ontology/model'
import { request } from '../index'
import { toQuery } from './query'

// 实例浏览接口：全部读当前发布，本体未发布时 409 current_release_missing。
// 实例 id 是后端的 instance_key（oi_ + 24 位十六进制），对象行另带 primary_key_value 供展示。

/** filters 序列化成 JSON 字符串放进查询参数；没有任何取值时不传。 */
function serializeFilters(filters: InstanceFilters | undefined): string | undefined {
  if (!filters) return undefined
  const compact = Object.fromEntries(Object.entries(filters).filter(([, values]) => values.length > 0))
  return Object.keys(compact).length ? JSON.stringify(compact) : undefined
}

/** 实例目录（GET /api/ontologies/{id}/instances/catalog）：对象/关系类型、实例数、关联数据集与历史实例状态。 */
export function getCatalog(id: number): Promise<InstanceCatalog> {
  return request<InstanceCatalog>(`/ontologies/${id}/instances/catalog`)
}

/**
 * 对象实例分页（GET /api/ontologies/{id}/instances/objects?object_type_id&page&page_size&keyword&source&filters）。
 * 按更新时间倒序；keyword 匹配实例 ID 与任意属性值；filters 为「属性名 → 允许值」（含计算属性）；source 按数据出处过滤。
 */
export function listObjects(id: number, params: ObjectListParams): Promise<InstancePage<ObjectRow>> {
  const query = toQuery({
    object_type_id: params.object_type_id,
    page: params.page,
    page_size: params.page_size,
    keyword: params.keyword?.trim(),
    source: params.source,
    filters: serializeFilters(params.filters),
  })
  return request<InstancePage<ObjectRow>>(`/ontologies/${id}/instances/objects${query}`)
}

/** 关系实例分页（GET /api/ontologies/{id}/instances/links?link_type_id&page&page_size&keyword&filters），带两端实例摘要。 */
export function listLinks(id: number, params: LinkListParams): Promise<InstancePage<LinkRow>> {
  const query = toQuery({
    link_type_id: params.link_type_id,
    page: params.page,
    page_size: params.page_size,
    keyword: params.keyword?.trim(),
    filters: serializeFilters(params.filters),
  })
  return request<InstancePage<LinkRow>>(`/ontologies/${id}/instances/links${query}`)
}

/**
 * 类型数据画像（GET /api/ontologies/{id}/instances/stats?object_type_id= | link_type_id=）：
 * 字段覆盖率、分类取值、数值直方图、近 30 天新增/更新、来源构成。
 */
export function getStats(id: number, params: InstanceStatsParams): Promise<InstanceTypeStats> {
  const query = 'object_type_id' in params ? toQuery({ object_type_id: params.object_type_id }) : toQuery({ link_type_id: params.link_type_id })
  return request<InstanceTypeStats>(`/ontologies/${id}/instances/stats${query}`)
}

/** 实例属性级事实（GET /api/ontologies/{id}/instances/{instance_id}/facts?limit&offset&property_name），时间倒序；默认 limit 20。 */
export function getInstanceFacts(id: number, instanceId: string, params: InstanceFactsParams = {}): Promise<InstanceFact[]> {
  const query = toQuery({ limit: params.limit, offset: params.offset, property_name: params.property_name })
  return request<InstanceFact[]>(`/ontologies/${id}/instances/${encodeURIComponent(instanceId)}/facts${query}`)
}

/**
 * 认领历史实例（POST /api/ontologies/{id}/instances/adopt-legacy）：把未归属发布的历史实例归到当前发布。
 * 期望值与服务端不一致时 409 legacy_projection_changed；没有可认领实例时 409 legacy_projection_empty。
 * 只有工作区 owner、admin 能认领，其余 403 ontology_permission_denied。
 */
export function adoptLegacy(id: number, payload: AdoptLegacyPayload): Promise<AdoptLegacyResult> {
  return request<AdoptLegacyResult>(`/ontologies/${id}/instances/adopt-legacy`, { method: 'POST', body: JSON.stringify(payload) })
}

/** 集合指标（GET /api/ontologies/{id}/object-types/{type_id}/aggregates）：该类型下所有启用的对象集函数，在当前发布全部实例上求值。 */
export function getObjectSetAggregates(id: number, objectTypeId: string): Promise<ObjectSetAggregate[]> {
  return request<ObjectSetAggregate[]>(`/ontologies/${id}/object-types/${encodeURIComponent(objectTypeId)}/aggregates`)
}

/** 时态回放（GET /api/ontologies/{id}/instances/{instance_id}/as-of?t=ISO）：时刻 t 的实例属性、派生值和是否存在。 */
export function getInstanceAsOf(id: number, instanceId: string, at: string): Promise<InstanceAsOf> {
  return request<InstanceAsOf>(`/ontologies/${id}/instances/${encodeURIComponent(instanceId)}/as-of${toQuery({ t: at })}`)
}
