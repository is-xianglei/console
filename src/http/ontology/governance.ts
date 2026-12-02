import type { DecidePayload, RecentFactsParams, SentinelStatePayload } from '@/interfaces/ontology/api'
import type {
  ActionExecutionLog,
  AutonomyActionStat,
  DecideResult,
  RecentFact,
  Sentinel,
  SentinelCdcStatus,
  SentinelFiring,
  SentinelNotification,
  SentinelRunResult,
} from '@/interfaces/ontology/model'
import { request } from '../index'
import { toQuery } from './query'

// 治理接口：全部要求本体已发布（否则 409 current_release_missing）；传入 release_id 与当前发布不一致时 409 release_context_changed。

/** 待审批动作（GET /api/ontologies/{id}/pending-actions?release_id=），带可读目标 object_type_name / object_instance_label。 */
export function listPendingActions(id: number, releaseId?: number | null): Promise<ActionExecutionLog[]> {
  return request<ActionExecutionLog[]>(`/ontologies/${id}/pending-actions${toQuery({ release_id: releaseId })}`)
}

/** 各动作的自治等级与晋升建议（GET /api/ontologies/{id}/autonomy?release_id=）。 */
export function getAutonomy(id: number, releaseId?: number | null): Promise<AutonomyActionStat[]> {
  return request<AutonomyActionStat[]>(`/ontologies/${id}/autonomy${toQuery({ release_id: releaseId })}`)
}

/** 当前发布的哨兵（GET /api/ontologies/{id}/sentinels?release_id=）：快照定义叠加运行开关。 */
export function listSentinels(id: number, releaseId?: number | null): Promise<Sentinel[]> {
  return request<Sentinel[]>(`/ontologies/${id}/sentinels${toQuery({ release_id: releaseId })}`)
}

/**
 * 当前发布哨兵的启停与静默（PATCH /api/ontologies/{id}/sentinels/{sentinel_id}/operational-state），返回更新后的哨兵。
 * 发布已变化 409 release_context_changed；enable_generation 已变化 409 sentinel_state_conflict；哨兵不在当前发布 404 sentinel_not_found。
 */
export function updateSentinelState(id: number, sentinelId: string, payload: SentinelStatePayload): Promise<Sentinel> {
  return request<Sentinel>(`/ontologies/${id}/sentinels/${sentinelId}/operational-state`, { method: 'PATCH', body: JSON.stringify(payload) })
}

/** 变化执行链状态（GET /api/ontologies/{id}/sentinels/cdc-status?release_id&include_history），默认只统计当前发布。 */
export function getSentinelCdcStatus(id: number, releaseId?: number | null, includeHistory?: boolean): Promise<SentinelCdcStatus> {
  return request<SentinelCdcStatus>(
    `/ontologies/${id}/sentinels/cdc-status${toQuery({ release_id: releaseId, include_history: includeHistory || undefined })}`,
  )
}

/** 站内通知（GET /api/ontologies/{id}/sentinels/notifications?release_id&include_history&limit），时间倒序，默认当前发布最近 50 条。 */
export function listNotifications(id: number, releaseId?: number | null, limit?: number): Promise<SentinelNotification[]> {
  return request<SentinelNotification[]>(`/ontologies/${id}/sentinels/notifications${toQuery({ release_id: releaseId, limit })}`)
}

/** 手动触发（POST /api/ontologies/{id}/sentinels/run）：当场评估当前发布里所有启用的哨兵，触发来源记为 manual。 */
export function runSentinels(id: number): Promise<SentinelRunResult> {
  return request<SentinelRunResult>(`/ontologies/${id}/sentinels/run`, { method: 'POST' })
}

/** 哨兵触发记录（GET /api/ontologies/{id}/sentinel-firings?release_id&limit），时间倒序，默认最多 100 条。 */
export function listSentinelFirings(id: number, releaseId?: number | null, limit?: number): Promise<SentinelFiring[]> {
  return request<SentinelFiring[]>(`/ontologies/${id}/sentinel-firings${toQuery({ release_id: releaseId, limit })}`)
}

/** 本体级事实流（GET /api/ontologies/{id}/facts/recent?limit&kind&release_id），时间倒序，默认 limit 30。 */
export function listRecentFacts(id: number, params: RecentFactsParams = {}): Promise<RecentFact[]> {
  return request<RecentFact[]>(`/ontologies/${id}/facts/recent${toQuery({ limit: params.limit, kind: params.kind, release_id: params.release_id })}`)
}

/** 动作执行日志（GET /api/ontologies/{id}/action-logs?limit），时间倒序，默认最近 200 条（含待审批、已批准/已拒绝的决策记录）。 */
export function listExecutionLogs(id: number, limit?: number): Promise<ActionExecutionLog[]> {
  return request<ActionExecutionLog[]>(`/ontologies/${id}/action-logs${toQuery({ limit })}`)
}

/**
 * 审批裁决（POST /api/ontologies/{id}/action-logs/{log_id}/decision，body { decision, reason, release_id }）。
 * 批准时另生成一条真正执行的日志（execution_log）并写决策事实；已裁决过 409 decision_already_made；日志不存在 404。
 * 只有工作区 owner、admin 能裁决，其余 403 ontology_permission_denied。
 */
export function decide(id: number, logId: number, payload: DecidePayload): Promise<DecideResult> {
  return request<DecideResult>(`/ontologies/${id}/action-logs/${logId}/decision`, { method: 'POST', body: JSON.stringify(payload) })
}
