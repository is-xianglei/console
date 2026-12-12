import type { RunActionPayload, SetAutonomyPayload, TestFunctionPayload } from '@/interfaces/ontology/api'
import type { ActionExecutionLog, AutonomyActionStat, FunctionExecutionResult } from '@/interfaces/ontology/model'
import { request } from '../index'

// 图谱编辑器的运行时接口：执行动作、测试函数、切换自治等级。

export { listExecutionLogs } from './governance'

/**
 * 执行动作（POST /api/ontologies/{id}/actions/{action_id}/run，body { target_instance_id, parameters, dry_run }）。
 * 返回执行日志：参数/校验函数不通过 → status=failed + validation_errors；dry_run → validated（不写入）；
 * 需审批 → pending（进入待审批列表）；否则 success 并写入目标实例。未发布 409 current_release_missing。
 */
export function runAction(id: number, actionId: string, payload: RunActionPayload): Promise<ActionExecutionLog> {
  return request<ActionExecutionLog>(`/ontologies/${id}/actions/${encodeURIComponent(actionId)}/run`, {
    method: 'POST',
    body: JSON.stringify({ target_instance_id: payload.target_instance_id, parameters: payload.parameters, dry_run: payload.dry_run ?? false }),
  })
}

/**
 * 测试函数（POST /api/ontologies/{id}/functions/{function_id}/test，body { params, object_instance_id, object_props }）。
 * 在当前发布（未发布时用最新草稿）的函数上求值；失败时 success=false + error，不抛异常。
 */
export function testFunction(id: number, functionId: string, payload: TestFunctionPayload = {}): Promise<FunctionExecutionResult> {
  return request<FunctionExecutionResult>(`/ontologies/${id}/functions/${encodeURIComponent(functionId)}/test`, {
    method: 'POST',
    body: JSON.stringify({ params: payload.params ?? {}, object_instance_id: payload.object_instance_id, object_props: payload.object_props }),
  })
}

/**
 * 切换动作自治等级（PUT /api/ontologies/{id}/actions/{action_id}/autonomy，body { level }），返回该动作最新的自治统计。
 * L1=人审（requires_approval=true），L2=自动执行（false）。L0 由绑定哨兵全部静默决定，不能直接设置。
 */
export function setAutonomyLevel(id: number, actionId: string, payload: SetAutonomyPayload): Promise<AutonomyActionStat> {
  return request<AutonomyActionStat>(`/ontologies/${id}/actions/${encodeURIComponent(actionId)}/autonomy`, { method: 'PUT', body: JSON.stringify(payload) })
}
