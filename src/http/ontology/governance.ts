import { instanceLabel } from '@/constants/ontology/runtime'
import type { DecidePayload, RecentFactsParams } from '@/interfaces/ontology/api'
import type {
  ActionExecutionLog,
  AutonomyActionStat,
  DecideResult,
  RecentFact,
  Sentinel,
  SentinelFiring,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { applyActionEffects, autonomyStats, labelOf, objectTypeOf, recordFact } from './mock-engine'
import { findOntology, nextSeq, nowIso, requireCurrentRelease, respond, settle } from './mock-store'

// 当前为 mock 实现（v2 formal 治理接口 + v1 哨兵接口）。后端就绪后改为 request<T>()，签名与返回值不变。
// 全部要求本体已发布（否则 409 current_release_missing）；传入 releaseId 与当前发布不一致时 409 release_context_changed。

const DECIDER = 'admin'

/** 待审批动作（GET /api/v2/formal/ontologies/{id}/pending-actions?release_id=），带可读目标 objectTypeName / objectInstanceLabel。 */
export async function listPendingActions(id: string, releaseId?: string | null): Promise<ActionExecutionLog[]> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology, releaseId)
  const pending = ontology.runtime.logs
    .filter((item) => item.status === 'pending')
    .map((item) => ({
      ...item,
      objectTypeName: objectTypeOf(release.snapshot, item.objectTypeId)?.displayName ?? null,
      objectInstanceLabel: labelOf(ontology, release.snapshot, item.objectInstanceId),
    }))
  return respond(pending)
}

/** 各动作的自治等级与晋升建议（GET /api/v2/formal/ontologies/{id}/autonomy?release_id=）。 */
export async function getAutonomy(id: string, releaseId?: string | null): Promise<AutonomyActionStat[]> {
  const ontology = findOntology(id)
  return respond(autonomyStats(ontology, requireCurrentRelease(ontology, releaseId)))
}

/** 当前发布的哨兵（GET /api/v1/ontologies/{id}/sentinels/?release_id=），lastScannedAt 取最近一次触发时间。 */
export async function listSentinels(id: string, releaseId?: string | null): Promise<Sentinel[]> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology, releaseId)
  return respond(release.snapshot.sentinels.map((item) => ({
    ...item,
    releaseId: release.node.id,
    lastScannedAt: ontology.runtime.firings.find((firing) => firing.sentinelId === item.id)?.createdAt,
  })))
}

/** 哨兵触发记录（GET /api/v1/ontologies/{id}/sentinels/firings?release_id=），时间倒序最多 100 条；传 releaseId 只看该发布的触发。 */
export async function listSentinelFirings(id: string, releaseId?: string | null): Promise<SentinelFiring[]> {
  const ontology = findOntology(id)
  requireCurrentRelease(ontology)
  return respond(ontology.runtime.firings.filter((item) => !releaseId || item.ontologyReleaseId === releaseId).slice(0, 100))
}

/** 本体级事实流（GET /api/v2/formal/ontologies/{id}/facts/recent?limit=&kind=），时间倒序，默认 limit 30。 */
export async function listRecentFacts(id: string, params: RecentFactsParams = {}): Promise<RecentFact[]> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology, params.release_id)
  const limit = Math.max(1, Math.min(200, params.limit ?? 30))
  const byId = new Map(ontology.runtime.instances.map((item) => [item.id, item]))
  const sentinels = new Map(release.snapshot.sentinels.map((item) => [`sentinel:${item.id}`, item.displayName]))
  const facts = ontology.runtime.facts
    .filter((item) => !params.kind || item.kind === params.kind)
    .slice()
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
    .slice(0, limit)
    .map((fact) => {
      const instance = byId.get(fact.instanceId)
      const objectType = instance ? objectTypeOf(release.snapshot, instance.objectTypeId) : undefined
      const subjectLabel = instance
        ? `${objectType?.displayName ?? '对象'} · ${instanceLabel(objectType, instance)}`
        : sentinels.has(fact.instanceId) ? `哨兵 · ${sentinels.get(fact.instanceId)}` : fact.instanceId
      return {
        id: fact.id, instanceId: fact.instanceId, subjectLabel, propertyName: fact.propertyName, value: fact.value, present: fact.present,
        kind: fact.kind, source: fact.source, actorId: fact.actorId ?? null, causedBy: fact.causedBy ?? null, supersedesId: fact.supersedesId ?? null,
        recordedAt: fact.recordedAt, ontologyVersion: release.node.version_number,
      }
    })
  return respond(facts)
}

/** 动作执行日志（GET /api/v2/formal/ontologies/{id}/logs），时间倒序最近 200 条（含待审批、已批准/已拒绝的决策记录）。 */
export async function listExecutionLogs(id: string): Promise<ActionExecutionLog[]> {
  const ontology = findOntology(id)
  requireCurrentRelease(ontology)
  return respond([...ontology.runtime.logs].sort((a, b) => b.executedAt.localeCompare(a.executedAt)).slice(0, 200))
}

/**
 * 审批裁决（POST /api/v2/formal/ontologies/{id}/action-logs/{logId}/decide）。
 * 批准：写决策事实，生成一条真正执行的日志（success）并把属性变更写入实例；拒绝：只写决策事实。两者都从待审批移除。
 * 已裁决过 409 decision_already_made；日志不存在 404。
 */
export async function decide(id: string, logId: string, payload: DecidePayload): Promise<DecideResult> {
  await settle()
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology, payload.releaseId)
  const log = ontology.runtime.logs.find((item) => item.id === logId)
  if (!log) throw new ApiError('审批记录不存在', 'action_log_not_found', 404)
  if (log.status !== 'pending') throw new ApiError('该动作已被裁决，请刷新待办', 'decision_already_made', 409)
  if (payload.decision !== 'approved' && payload.decision !== 'rejected') throw new ApiError('decision 只能是 approved 或 rejected', 'validation_failed', 422)
  const now = nowIso()
  log.status = payload.decision
  log.pendingApproval = false
  log.decidedBy = DECIDER
  log.decidedAt = now
  log.decisionReason = payload.reason?.trim() || null
  const fact = recordFact(ontology, {
    instanceId: log.objectInstanceId ?? `action:${log.actionId}`,
    propertyName: `decision:${log.actionId}`,
    value: payload.decision === 'approved' ? { decision: 'APPROVED', reason: log.decisionReason ?? undefined } : { decision: 'REJECTED', reason: log.decisionReason ?? undefined },
    present: true,
    kind: 'decision',
    source: `user://${DECIDER}`,
    actorId: DECIDER,
    causedBy: log.id,
    recordedAt: now,
  })
  let executionLog: ActionExecutionLog | undefined
  if (payload.decision === 'approved') {
    executionLog = {
      ...structuredClone(log),
      id: `log-live-${nextSeq()}`,
      status: 'success',
      executedAt: now,
      durationMs: 180,
      actorId: DECIDER,
      relatedLogId: log.id,
      ontologyVersion: release.node.version_number,
      ontologyReleaseId: release.node.id,
      decidedBy: null,
      decidedAt: null,
      decisionReason: null,
    }
    log.relatedLogId = executionLog.id
    ontology.runtime.logs.unshift(executionLog)
    applyActionEffects(ontology, release.snapshot, executionLog, DECIDER, now)
  }
  ontology.info.updated_at = now
  return structuredClone({ pendingLog: log, executionLog, decisionFactId: fact.id })
}
