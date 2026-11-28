import { utcDateRange } from '@/constants/ontology/random'
import type { OntologyOverview, RuntimeSummary } from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { buildOverview, dailyRuntime } from './mock-engine'
import { findOntology, requireCurrentRelease, respond, store } from './mock-store'

// 当前为 mock 实现（v2 formal 接口，camelCase）。后端就绪后改为 request<T>('/v2/formal/ontologies/...')，签名与返回值不变。

const MAX_SPAN_DAYS = 92
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * 当前发布总览（GET /api/v2/formal/ontologies/{id}/overview）：模型计数、数据、近 7 天运行、事实、健康提示。
 * 未发布时 409 current_release_missing。
 */
export async function getOverview(id: string): Promise<OntologyOverview> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  return respond(buildOverview(store(), ontology, release, new Date()))
}

/**
 * 运行汇总（GET /api/v2/formal/ontologies/{id}/runtime-summary?start=&end=）：按 UTC 日期分桶，start/end 为 YYYY-MM-DD（含两端），
 * 跨度最长 92 天；格式错误、结束早于开始或超长时 422 validation_failed。
 */
export async function getRuntimeSummary(id: string, start: string, end: string): Promise<RuntimeSummary> {
  const ontology = findOntology(id)
  requireCurrentRelease(ontology)
  if (!DATE_PATTERN.test(start) || !DATE_PATTERN.test(end) || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) {
    throw new ApiError('运行汇总时间窗不合法：日期格式须为 YYYY-MM-DD', 'validation_failed', 422)
  }
  if (end < start) throw new ApiError('运行汇总时间窗不合法：结束日期早于开始日期', 'validation_failed', 422)
  const dates = utcDateRange(start, end)
  if (dates.length > MAX_SPAN_DAYS) throw new ApiError(`运行汇总时间窗过长：跨度不能超过 ${MAX_SPAN_DAYS} 天`, 'validation_failed', 422)
  return respond({ start, end, days: dailyRuntime(ontology, dates) })
}
