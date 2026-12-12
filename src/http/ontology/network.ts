import type { NetworkGraphParams, NetworkImpactPayload, NetworkPathPayload } from '@/interfaces/ontology/api'
import type {
  NetworkGraphData,
  NetworkImpactResult,
  NetworkInstanceDetail,
  NetworkOntologySection,
  NetworkPathResult,
} from '@/interfaces/ontology/model'
import { request } from '../index'
import { toQuery } from './query'

// 本体网络接口（/api/ontology-network/*）。节点 ID 全局唯一：
// `<ontology_id>:type:<object_type_id>`、`<ontology_id>:instance:<instance_id>`、`<ontology_id>:property:<instance_id>:<序号>`。

/** 手动刷新后的短时间窗内带 fresh=true，后端跳过缓存直接查库，计数是最新的。 */
export interface NetworkFreshOption {
  fresh?: boolean
}

/** 本体网络总览（GET /api/ontology-network/overview?fresh）：每个本体的发布状态与规模；未发布的本体读最新草稿结构，实例数为 0。 */
export function getOverview(options: NetworkFreshOption = {}): Promise<NetworkOntologySection[]> {
  return request<NetworkOntologySection[]>(`/ontology-network/overview${toQuery({ fresh: options.fresh || undefined })}`)
}

/**
 * 跨本体全局图（GET /api/ontology-network/graph?ontology_ids=1,2&level&query&limit_per_type&bridge_same_name&fresh）。
 * 一次最多 12 个本体，超过 422 validation_failed。level=1 只有对象类型与 schema_relation；level=2 每类最多 limit_per_type 个实例；
 * 带 query 时只保留匹配的实例（实例 ID、外部 ID、主键、属性、派生值）并展开属性节点。
 * bridge_same_name（默认 true）把不同本体里技术名或显示名归一化后相同的对象类型用 bridge 边相连；超过 800 节点 / 2000 边时截断并置 meta.truncated。
 */
export function getGraph(params: NetworkGraphParams, options: NetworkFreshOption = {}): Promise<NetworkGraphData> {
  const query = toQuery({
    ontology_ids: params.ontology_ids,
    level: params.level,
    query: params.query?.trim(),
    limit_per_type: params.limit_per_type,
    bridge_same_name: params.bridge_same_name,
    fresh: options.fresh || undefined,
  })
  return request<NetworkGraphData>(`/ontology-network/graph${query}`)
}

/**
 * 实例详情（GET /api/ontology-network/{ontology_id}/instances/{instance_id}?release_id），instance_id 为节点的 entity_id。
 * releaseId 传建图时该本体所用的发布；当前发布已经换了时 409 release_context_changed。
 */
export function getInstanceDetail(ontologyId: number, instanceId: string, releaseId?: number | null): Promise<NetworkInstanceDetail> {
  const query = toQuery({ release_id: releaseId ?? undefined })
  return request<NetworkInstanceDetail>(`/ontology-network/${ontologyId}/instances/${encodeURIComponent(instanceId)}${query}`)
}

/**
 * 路径查找（POST /api/ontology-network/{ontology_id}/paths）：两实例之间最多 max_paths 条（默认 3，上限 5）、
 * 不超过 max_depth 跳（默认 5，上限 6）的简单路径，按跳数升序。paths 里的 node_ids / edge_ids 与 getGraph 的 ID 一致。
 * body.release_id 传建图时所用发布，不是当前发布时 409 release_context_changed（推演同）。
 */
export function findPaths(ontologyId: number, body: NetworkPathPayload): Promise<NetworkPathResult> {
  return request<NetworkPathResult>(`/ontology-network/${ontologyId}/paths`, { method: 'POST', body: JSON.stringify(body) })
}

/**
 * 变更影响分析（POST /api/ontology-network/{ontology_id}/impact）：假设修改某实例的某属性，沿关系可达性列出受影响实例。
 * impacts 第一项为被修改实例本身（classification=changed, depth=0），其后 direct（1 跳）/ indirect（≥2 跳）；属性不存在时 422。
 */
export function analyzeImpact(ontologyId: number, body: NetworkImpactPayload): Promise<NetworkImpactResult> {
  return request<NetworkImpactResult>(`/ontology-network/${ontologyId}/impact`, { method: 'POST', body: JSON.stringify(body) })
}
