import type { DraftCreatePayload, PromotePayload } from '@/interfaces/ontology/api'
import type {
  ImpactReport,
  TrialPreflight,
  TrialRun,
  VersionDeleteResult,
  VersionNode,
  VersionTree,
} from '@/interfaces/ontology/model'
import { request } from '../index'

/** 版本树（GET /api/ontologies/{id}/version-tree）。从未发布的本体 current_release_* 为 null。 */
export function getVersionTree(id: number): Promise<VersionTree> {
  return request<VersionTree>(`/ontologies/${id}/version-tree`)
}

/**
 * 从任意版本分出草稿（POST /api/ontologies/{id}/versions/{version_id}/drafts），复制结构、布局与业务文档。
 * 从历史发布恢复时带 recovery_mode 与 expected_current_release_id，草稿的 base_release_id 取当前发布。
 */
export function createDraft(id: number, sourceVersionId: number, payload: DraftCreatePayload = {}): Promise<VersionNode> {
  const recovery = payload.recovery_mode
    ? { recovery_mode: payload.recovery_mode, expected_current_release_id: payload.expected_current_release_id }
    : {}
  return request<VersionNode>(`/ontologies/${id}/versions/${sourceVersionId}/drafts`, {
    method: 'POST',
    body: JSON.stringify({ version_label: payload.version_label ?? '', description: payload.description ?? '', ...recovery }),
  })
}

/** 删除草稿（DELETE /api/ontologies/{id}/versions/{version_id}）：有下级分支或运行中的试跑时 409 version_not_deletable。 */
export function deleteVersion(id: number, versionId: number): Promise<VersionDeleteResult> {
  return request<VersionDeleteResult>(`/ontologies/${id}/versions/${versionId}`, { method: 'DELETE' })
}

/**
 * 隔离试跑（POST /api/ontologies/{id}/versions/{version_id}/trial-runs），在请求内同步执行并返回终态。
 * 只有编辑中的草稿可试跑（否则 409 trial_requires_editing_draft）；门禁不通过时 status=failed、result.errors 非空。
 */
export function runTrial(id: number, versionId: number): Promise<TrialRun> {
  return request<TrialRun>(`/ontologies/${id}/versions/${versionId}/trial-runs`, { method: 'POST' })
}

/** 试跑预检（POST /api/ontologies/{id}/versions/{version_id}/trial-preflight，只读）：逐项给出 pass / fail 与问题。 */
export function trialPreflight(id: number, versionId: number): Promise<TrialPreflight> {
  return request<TrialPreflight>(`/ontologies/${id}/versions/${versionId}/trial-preflight`, { method: 'POST' })
}

/** 发布前影响分析（GET /api/ontologies/{id}/versions/{version_id}/impact），只有草稿可以分析（否则 409 impact_requires_draft）。 */
export function getImpact(id: number, versionId: number): Promise<ImpactReport> {
  return request<ImpactReport>(`/ontologies/${id}/versions/${versionId}/impact`)
}

/**
 * 发布（POST /api/ontologies/{id}/versions/{version_id}/promote）：需 trial_ready，trial_run_id 与 impact_hash 都与最新一致、无阻断项。
 * 返回新发布节点；影响分析过期时 409 impact_hash_mismatch（details.impact_hash 为最新值）。
 * 试跑候选会覆盖非数据湖的运行态事实时 409 runtime_state_conflict（details.runtime_state_conflicts 为冲突明细），发布在写入前停止。
 * 只有工作区 owner、admin 能发布，其余 403 ontology_permission_denied。
 */
export function promote(id: number, versionId: number, payload: PromotePayload): Promise<VersionNode> {
  return request<VersionNode>(`/ontologies/${id}/versions/${versionId}/promote`, { method: 'POST', body: JSON.stringify(payload) })
}
