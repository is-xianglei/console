import type { OntologyOverview, RuntimeSummary } from '@/interfaces/ontology/model'
import { request } from '../index'
import { toQuery } from './query'

/**
 * 当前发布总览（GET /api/ontologies/{id}/overview）：模型计数、数据、近 7 天运行、事实、健康提示。
 * 未发布时 409 current_release_missing。
 */
export function getOverview(id: number): Promise<OntologyOverview> {
  return request<OntologyOverview>(`/ontologies/${id}/overview`)
}

/**
 * 运行汇总（GET /api/ontologies/{id}/runtime-summary?start=&end=）：按 UTC 日期分桶，start/end 为 YYYY-MM-DD（含两端），
 * 跨度最长 92 天；格式错误、结束早于开始或超长时 422 validation_failed。
 */
export function getRuntimeSummary(id: number, start: string, end: string): Promise<RuntimeSummary> {
  return request<RuntimeSummary>(`/ontologies/${id}/runtime-summary${toQuery({ start, end })}`)
}
