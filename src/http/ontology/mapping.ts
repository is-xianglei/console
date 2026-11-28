import type { MappingSavePayload } from '@/interfaces/ontology/api'
import type { MappingWorkspace } from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { refreshHash, revisionOf, workspaceMode } from './mock-engine'
import { findOntology, findVersion, nowIso, settle } from './mock-store'

// 当前为 mock 实现（v2 接口，映射快照字段为 camelCase）。后端就绪后改为 request<T>('/v2/ontologies/.../workspace/mappings')，签名与返回值不变。

/**
 * 保存草稿映射（PUT /api/v2/ontologies/{id}/versions/{versionId}/workspace/mappings）。
 * 只有编辑中的草稿可写，否则 403 version_not_editable；baseRevision 落后时 409 conflict（details.currentRevision）。成功后 revision +1。
 */
export async function saveMappings(id: string, versionId: string, payload: MappingSavePayload): Promise<MappingWorkspace> {
  await settle()
  const ontology = findOntology(id)
  const version = findVersion(ontology, versionId)
  if (workspaceMode(version) !== 'draft') throw new ApiError('只有编辑中的草稿可以修改映射', 'version_not_editable', 403)
  const currentRevision = revisionOf(version)
  if (payload.baseRevision !== currentRevision) {
    throw new ApiError('其他会话已修改该草稿，请刷新后再保存', 'conflict', 409, { currentRevision })
  }
  version.snapshot.mappings = structuredClone(payload.mappings)
  version.snapshot.linkMappings = structuredClone(payload.linkMappings)
  version.node.revision += 1
  refreshHash(version)
  ontology.info.updated_at = nowIso()
  return structuredClone({
    mappings: version.snapshot.mappings,
    linkMappings: version.snapshot.linkMappings,
    sentinels: version.snapshot.sentinels,
    revision: revisionOf(version),
    versionId: version.node.id,
    versionNumber: version.node.version_number,
    workspaceMode: workspaceMode(version),
    editable: true,
    isCurrentRelease: false,
  })
}
