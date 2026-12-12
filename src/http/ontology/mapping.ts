import type { MappingSavePayload } from '@/interfaces/ontology/api'
import type { MappingWorkspace } from '@/interfaces/ontology/model'
import { request } from '../index'

/**
 * 保存草稿映射（PUT /api/ontologies/{id}/versions/{version_id}/workspace/mappings）。
 * 只有编辑中的草稿可写，否则 403 version_not_editable；base_revision 落后时 409 conflict（details.current_revision）。成功后 revision +1。
 */
export function saveMappings(id: number, versionId: number, payload: MappingSavePayload): Promise<MappingWorkspace> {
  return request<MappingWorkspace>(`/ontologies/${id}/versions/${versionId}/workspace/mappings`, { method: 'PUT', body: JSON.stringify(payload) })
}
