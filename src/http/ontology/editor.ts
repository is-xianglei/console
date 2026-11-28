import { FUNCTION_IMPLS } from '@/constants/ontology/functions'
import type { RunActionPayload, SettableAutonomyLevel, TestFunctionPayload } from '@/interfaces/ontology/api'
import type { ActionExecutionLog, FunctionExecutionResult } from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { actionEffects, applyActionEffects, validateActionRun } from './mock-engine'
import { effectiveVersion, findOntology, nextSeq, nowIso, requireCurrentRelease, settle } from './mock-store'

// 当前为 mock 实现（v2 formal 运行时接口）。后端就绪后改为 request<T>('/v2/formal/ontologies/...')，签名与返回值不变。

export { listExecutionLogs } from './governance'

const ACTOR = 'admin'

/**
 * 执行动作（POST /api/v2/formal/ontologies/{id}/run-action，请求体 { actionId, targetInstanceId, parameters, dryRun }）。
 * 返回执行日志：参数/校验函数不通过 → status=failed + validationErrors；dryRun → validated（不写入）；
 * 需审批 → pending（进入待审批列表）；否则 success 并把属性变更写入目标实例。未发布 409 current_release_missing。
 */
export async function runAction(id: string, actionId: string, payload: RunActionPayload): Promise<ActionExecutionLog> {
  await settle()
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  const action = release.snapshot.actions.find((item) => item.id === actionId)
  if (!action) throw new ApiError('动作不存在', 'action_not_found', 404)
  const target = payload.targetInstanceId ? ontology.runtime.instances.find((item) => item.id === payload.targetInstanceId) : undefined
  if (payload.targetInstanceId && (!target || target.objectTypeId !== action.objectTypeId)) {
    throw new ApiError('目标实例不存在或类型不匹配', 'instance_not_found', 404)
  }
  const now = nowIso()
  const validationErrors = validateActionRun(action, target, payload.parameters)
  const log: ActionExecutionLog = {
    id: `log-live-${nextSeq()}`,
    actionId: action.id,
    actionName: action.displayName,
    objectTypeId: action.objectTypeId,
    objectInstanceId: target?.id,
    parameters: structuredClone(payload.parameters),
    status: 'success',
    executedAt: now,
    durationMs: 120,
    dryRun: Boolean(payload.dryRun),
    triggerSource: 'manual',
    actorId: ACTOR,
    ontologyVersion: release.node.version_number,
    ontologyReleaseId: release.node.id,
    effects: actionEffects(action, target, payload.parameters, release.snapshot),
  }
  if (validationErrors.length) {
    log.status = 'failed'
    log.validationErrors = validationErrors
    log.errorMessage = '动作校验未通过'
  } else if (payload.dryRun) {
    log.status = 'validated'
  } else if (action.requiresApproval) {
    log.status = 'pending'
    log.pendingApproval = true
  }
  if (!payload.dryRun) {
    ontology.runtime.logs.unshift(log)
    if (log.status === 'success') applyActionEffects(ontology, release.snapshot, log, ACTOR, now)
  }
  return structuredClone(log)
}

/**
 * 测试函数（POST /api/v2/formal/ontologies/{id}/test-function，请求体 { functionId, params, objectInstanceId, objectProps }）。
 * 在当前发布（未发布时用最新草稿）的函数上求值；object_set 函数作用于该类型全部实例。失败时 success=false + error，不抛异常。
 */
export async function testFunction(id: string, functionId: string, payload: TestFunctionPayload = {}): Promise<FunctionExecutionResult> {
  await settle()
  const ontology = findOntology(id)
  const version = effectiveVersion(ontology)
  const fn = version?.snapshot.functions.find((item) => item.id === functionId)
  if (!fn) throw new ApiError('函数不存在', 'function_not_found', 404)
  const started = Date.now()
  const result = (body: Omit<FunctionExecutionResult, 'durationMs' | 'timestamp'>): FunctionExecutionResult => ({
    ...body, durationMs: Math.max(1, Date.now() - started), timestamp: nowIso(),
  })
  if (!fn.enabled) return result({ success: false, error: '函数未启用' })
  const impl = FUNCTION_IMPLS[fn.id]
  if (!impl) return result({ success: false, error: '该函数没有可用的执行器' })
  const instance = payload.objectInstanceId ? ontology.runtime.instances.find((item) => item.id === payload.objectInstanceId) : undefined
  if (payload.objectInstanceId && !instance) return result({ success: false, error: `实例 ${payload.objectInstanceId} 不存在` })
  const object = instance ? { ...instance.properties, ...instance.computed } : payload.objectProps
  const objects = fn.functionType === 'object_set' && fn.targetObjectTypeId
    ? ontology.runtime.instances.filter((item) => item.objectTypeId === fn.targetObjectTypeId).map((item) => ({ ...item.properties, ...item.computed }))
    : undefined
  try {
    const value = impl({ object, objects, params: payload.params ?? {} })
    const logs = fn.functionType === 'object_set' ? [`对象集合 ${objects?.length ?? 0} 条`] : instance ? [`目标实例 ${instance.id}`] : []
    return result({ success: true, result: value, logs })
  } catch (error) {
    return result({ success: false, error: (error as Error).message })
  }
}

/**
 * 切换动作自治等级（PUT /api/v2/formal/ontologies/{id}/actions/{actionId}，请求体 { requiresApproval }）：
 * L1=人审（requiresApproval=true），L2=自动执行（false）。L0 由绑定哨兵全部静默决定，不能直接设置。
 */
export async function setAutonomyLevel(id: string, actionId: string, level: SettableAutonomyLevel): Promise<void> {
  await settle()
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  const action = release.snapshot.actions.find((item) => item.id === actionId)
  if (!action) throw new ApiError('动作不存在', 'action_not_found', 404)
  if (level !== 'L1' && level !== 'L2') throw new ApiError('只能在 L1（人审）与 L2（自动）之间切换', 'validation_failed', 422)
  action.requiresApproval = level === 'L1'
  action.updatedAt = nowIso()
}
