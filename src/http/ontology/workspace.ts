import type { CanvasLayoutSavePayload, WorkspaceSavePayload } from '@/interfaces/ontology/api'
import type {
  BusinessModelSnapshot,
  CanvasLayoutSaveResult,
  DynamicSentinel,
  OntologyWorkspace,
  SentinelSkillExport,
  VersionSemantic,
} from '@/interfaces/ontology/model'
import { request, requestFile } from '../index'
import { toQuery } from './query'

/** 当前发布的工作区（GET /api/ontologies/{id}/current-release/workspace）；未发布时 409 current_release_missing。 */
export function getCurrentReleaseWorkspace(id: number): Promise<OntologyWorkspace> {
  return request<OntologyWorkspace>(`/ontologies/${id}/current-release/workspace`)
}

/** 指定版本的工作区（GET /api/ontologies/{id}/versions/{version_id}/workspace）；试跑版本附带试跑投影样例。 */
export function getVersionWorkspace(id: number, versionId: number): Promise<OntologyWorkspace> {
  return request<OntologyWorkspace>(`/ontologies/${id}/versions/${versionId}/workspace`)
}

/**
 * 整体保存草稿结构（PUT /api/ontologies/{id}/versions/{version_id}/workspace）。
 * 只有编辑中的草稿可写，否则 403 version_not_editable；base_revision 落后时 409 conflict（details.current_revision）。
 * base_revision 传 null 是强制覆盖，跳过版本比对（照参考，用户在冲突提示里确认后才用）。
 * 成功后 revision +1；sentinels / mappings / link_mappings 省略时保持原值。
 */
export function saveVersionWorkspace(id: number, versionId: number, payload: WorkspaceSavePayload): Promise<OntologyWorkspace> {
  return request<OntologyWorkspace>(`/ontologies/${id}/versions/${versionId}/workspace`, { method: 'PUT', body: JSON.stringify(payload) })
}

/**
 * 保存画布布局（PUT /api/ontologies/{id}/layout，body { version_id, positions }）。只写布局，不改 revision；
 * version_id 省略时写当前发布版。键必须以 `l1:` 或 `l2:` 开头。返回合并后的完整布局。
 */
export function saveLayout(id: number, payload: CanvasLayoutSavePayload): Promise<CanvasLayoutSaveResult> {
  return request<CanvasLayoutSaveResult>(`/ontologies/${id}/layout`, { method: 'PUT', body: JSON.stringify(payload) })
}

/** 助手创建的动态哨兵（GET /api/ontologies/{id}/dynamic-sentinels?release_id=）。 */
export function getDynamicSentinels(id: number, releaseId?: number | null): Promise<DynamicSentinel[]> {
  return request<DynamicSentinel[]>(`/ontologies/${id}/dynamic-sentinels${toQuery({ release_id: releaseId })}`)
}

/**
 * 导出哨兵为标准 Skill（GET /api/ontologies/{id}/sentinels/{sentinel_id}/skill）。
 * 响应是 application/zip，不走统一外壳；文件名取 Content-Disposition，缺失时用哨兵 ID 兜底。
 */
export async function exportSentinelSkill(id: number, sentinelId: string): Promise<SentinelSkillExport> {
  const { blob, fileName } = await requestFile(`/ontologies/${id}/sentinels/${encodeURIComponent(sentinelId)}/skill`)
  return { file_name: fileName ?? `${sentinelId}.zip`, blob }
}

/**
 * 版本业务语义层（GET /api/ontologies/{id}/versions/{version_id}/semantic）：
 * semantic.document_md 为业务文档 Markdown；semantic 为 null 表示该版本没有业务语义层。
 */
export function getVersionSemantic(id: number, versionId: number): Promise<VersionSemantic> {
  return request<VersionSemantic>(`/ontologies/${id}/versions/${versionId}/semantic`)
}

/** 业务模型画布（GET /api/ontologies/{id}/business-model，七类业务模型）：本体各版本里最后一次写入的那份；都没有时为 null。 */
export function getBusinessModel(id: number): Promise<BusinessModelSnapshot | null> {
  return request<BusinessModelSnapshot | null>(`/ontologies/${id}/business-model`)
}
