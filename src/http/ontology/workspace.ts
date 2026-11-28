import type { CanvasLayoutSavePayload, WorkspaceSavePayload } from '@/interfaces/ontology/api'
import type {
  BusinessModelSnapshot,
  CanvasLayoutSaveResult,
  DynamicSentinel,
  OntologyWorkspace,
  SentinelSkillExport,
  VersionSemantic,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { refreshHash, revisionOf, semanticIssues, semanticOverview, toWorkspace, workspaceMode } from './mock-engine'
import { findOntology, findVersion, nowIso, requireCurrentRelease, respond, settle } from './mock-store'

// 当前为 mock 实现（v2 接口，camelCase）。后端就绪后各函数改为 request<T>('/v2/ontologies/...')，签名与返回值不变。

/** 当前发布的结构快照（GET /api/v2/ontologies/{id}/current-release/workspace）；未发布时 409 current_release_missing。 */
export async function getCurrentReleaseWorkspace(id: string): Promise<OntologyWorkspace> {
  const ontology = findOntology(id)
  return respond(toWorkspace(ontology, requireCurrentRelease(ontology)))
}

/** 指定版本的工作区（GET /api/v2/ontologies/{id}/versions/{versionId}/workspace）。 */
export async function getVersionWorkspace(id: string, versionId: string): Promise<OntologyWorkspace> {
  const ontology = findOntology(id)
  return respond(toWorkspace(ontology, findVersion(ontology, versionId)))
}

/**
 * 整体保存草稿结构（PUT /api/v2/ontologies/{id}/versions/{versionId}/workspace）。
 * 只有编辑中的草稿可写，否则 403 version_not_editable；baseRevision 落后时 409 conflict（details.currentRevision）。
 * 成功后 revision +1；sentinels / mappings / linkMappings 省略时保持原值。
 */
export async function saveVersionWorkspace(id: string, versionId: string, payload: WorkspaceSavePayload): Promise<OntologyWorkspace> {
  await settle()
  const ontology = findOntology(id)
  const version = findVersion(ontology, versionId)
  if (workspaceMode(version) !== 'draft') throw new ApiError('只有编辑中的草稿可以修改，发布版与试跑版本为只读快照', 'version_not_editable', 403)
  const currentRevision = revisionOf(version)
  if (payload.baseRevision !== currentRevision) {
    throw new ApiError('其他会话已修改该草稿，请刷新后再保存', 'conflict', 409, { currentRevision })
  }
  version.snapshot = structuredClone({
    objectTypes: payload.objectTypes,
    linkTypes: payload.linkTypes,
    actions: payload.actions,
    functions: payload.functions,
    sentinels: payload.sentinels ?? version.snapshot.sentinels,
    mappings: payload.mappings ?? version.snapshot.mappings,
    linkMappings: payload.linkMappings ?? version.snapshot.linkMappings,
  })
  version.node.revision += 1
  refreshHash(version)
  ontology.info.updated_at = nowIso()
  return structuredClone(toWorkspace(ontology, version))
}

/**
 * 保存画布布局（PUT /api/v2/ontologies/{id}/layout）。只写布局，不改 revision；
 * versionId 省略时写当前发布版。键必须以 `l1:` 或 `l2:` 开头。返回合并后的完整布局。
 */
export async function saveLayout(id: string, payload: CanvasLayoutSavePayload): Promise<CanvasLayoutSaveResult> {
  await settle()
  const ontology = findOntology(id)
  const version = payload.versionId ? findVersion(ontology, payload.versionId) : requireCurrentRelease(ontology)
  const invalid = Object.keys(payload.positions).filter((key) => !/^l[12]:/.test(key))
  if (invalid.length) throw new ApiError(`布局键不合法：${invalid.join('、')}`, 'validation_failed', 422, { keys: invalid })
  for (const [key, position] of Object.entries(payload.positions)) {
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) continue
    version.canvasLayout[key] = { x: Math.round(position.x), y: Math.round(position.y) }
  }
  return structuredClone({ versionId: version.node.id, positions: version.canvasLayout })
}

/** 助手创建的动态哨兵（GET /api/v2/formal/ontologies/{id}/agent/dynamic-sentinels?release_id=）。 */
export async function getDynamicSentinels(id: string, releaseId?: string | null): Promise<DynamicSentinel[]> {
  const ontology = findOntology(id)
  requireCurrentRelease(ontology, releaseId)
  return respond(ontology.runtime.dynamicSentinels)
}

/** 导出哨兵为标准 Skill（GET /api/v1/ontologies/{id}/sentinels/{sentinelId}/export-skill）。真实接口返回 zip，mock 返回 SKILL.md 文本。 */
export async function exportSentinelSkill(id: string, sentinelId: string): Promise<SentinelSkillExport> {
  const ontology = findOntology(id)
  const release = requireCurrentRelease(ontology)
  const sentinel = release.snapshot.sentinels.find((item) => item.id === sentinelId)
    ?? ontology.runtime.dynamicSentinels.find((item) => item.id === sentinelId)
  if (!sentinel) throw new ApiError('哨兵不存在', 'sentinel_not_found', 404)
  const typeName = (objectTypeId: string) => release.snapshot.objectTypes.find((item) => item.id === objectTypeId)?.displayName ?? objectTypeId
  const actionName = (actionId: string) => release.snapshot.actions.find((item) => item.id === actionId)?.displayName ?? actionId
  const content = [
    '---',
    `name: ${sentinel.name}`,
    `description: ${sentinel.description ?? sentinel.displayName}`,
    `ontology: ${ontology.info.name} ${release.node.version_number}`,
    '---',
    '',
    `# ${sentinel.displayName}`,
    '',
    '## 绑定范围',
    '',
    ...sentinel.bindings.map((item) => `- \`${item.alias}\`：${typeName(item.objectTypeId)}${item.filter ? `（过滤：\`${item.filter}\`）` : ''}`),
    '',
    '## 判定条件',
    '',
    '```',
    sentinel.condition ?? '（事件模式）',
    '```',
    '',
    '## 处置动作',
    '',
    ...(sentinel.actionIds.length ? sentinel.actionIds.map((item) => `- ${actionName(item)}`) : ['- 仅记录，不执行动作']),
    '',
    `触发方式：${sentinel.onSchedule ? `每 ${Math.round(sentinel.scanIntervalSeconds / 60)} 分钟扫描` : '数据变化时'}；当前状态：${sentinel.status}`,
    '',
  ].join('\n')
  return respond({ fileName: `${sentinel.name}.skill.md`, content })
}

/**
 * 版本业务语义层（GET /api/v2/ontologies/{id}/versions/{versionId}/semantic）：
 * semantic.documentMd 为业务文档 Markdown；semantic 为 null 表示该版本没有业务语义层。
 */
export async function getVersionSemantic(id: string, versionId: string): Promise<VersionSemantic> {
  const ontology = findOntology(id)
  const version = findVersion(ontology, versionId)
  const issues = semanticIssues(ontology, version)
  return respond({ semantic: version.semantic, overview: semanticOverview(ontology, version, issues), issues })
}

/**
 * 业务模型（七类：对象/主体/行为/事件/规则/流程/场景）。真实流程为
 * GET /api/v2/exploration/sessions 取绑定本体的最近会话，再 GET /api/v2/exploration/sessions/{sid}/canvas。
 * 没有绑定会话时返回 null（空态）。
 */
export async function getBusinessModel(id: string): Promise<BusinessModelSnapshot | null> {
  return respond(findOntology(id).businessModel)
}
