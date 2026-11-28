import type { MockOntology, MockSnapshot } from '@/constants/ontology'
import { gridLayout } from '@/constants/ontology/snapshot'
import type { OntologyCreatePayload, OntologyListParams, OntologyUpdatePayload } from '@/interfaces/ontology/api'
import type {
  CanvasLayout,
  OntologyDetail,
  OntologyDomain,
  OntologyExportPackage,
  OntologyImportResult,
  OntologyPage,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { refreshHash } from './mock-engine'
import { effectiveVersion, findOntology, nextSeq, nowIso, respond, settle, store, toListItem } from './mock-store'

// 当前为 mock 实现：读写内存里的模拟世界并模拟网络延迟（v1 接口，snake_case）。
// 后端就绪后各函数改为 request<T>('/v1/ontologies/...')，签名与返回值不变。

function emptyRuntime(): MockOntology['runtime'] {
  return { instances: [], links: [], facts: [], logs: [], firings: [], legacyInstances: [], legacyLinks: [], dynamicSentinels: [] }
}

function ensureUniqueName(name: string, exceptId?: string): void {
  if (store().ontologies.some((item) => item.info.name === name && item.info.id !== exceptId)) {
    throw new ApiError(`本体名称「${name}」已存在`, 'ontology_name_conflict', 409)
  }
}

/** 新建本体：带一个空的 v0 草稿。 */
function createOntologyRecord(payload: OntologyCreatePayload, snapshot: MockSnapshot, canvasLayout: CanvasLayout | null, label: string): MockOntology {
  const now = nowIso()
  const id = `ont-custom-${nextSeq()}`
  const versionId = `ver-${id.slice(4)}-v0`
  const ontology: MockOntology = {
    info: {
      id,
      name: payload.name.trim(),
      domain: payload.domain,
      description: payload.description?.trim() ?? '',
      icon: payload.icon || 'i-lucide-network',
      status: 'draft',
      version: 'v0',
      current_release_id: null,
      current_release_version: null,
      build_mode: payload.build_mode ?? 'manual',
      created_by: 'admin',
      created_at: now,
      updated_at: now,
    },
    versions: [{
      node: {
        id: versionId,
        version_number: 'v0',
        version_label: label,
        description: '',
        parent_version_id: null,
        base_release_id: null,
        promoted_from_id: null,
        node_kind: 'draft',
        lifecycle_status: 'editing',
        revision: 1,
        snapshot_hash: '',
        hasSemanticLayer: false,
        semanticRevision: 0,
        created_by: 'admin',
        created_at: now,
        published_at: null,
        latest_trial: null,
      },
      snapshot,
      canvasLayout: canvasLayout ?? gridLayout(snapshot),
      semantic: null,
      semanticStale: false,
    }],
    runtime: emptyRuntime(),
    businessModel: null,
    worldModelServices: [],
    runtimeConflicts: {},
  }
  refreshHash(ontology.versions[0])
  return ontology
}

/** 本体列表（GET /api/v1/ontologies），按更新时间倒序。 */
export async function list(params: OntologyListParams = {}): Promise<OntologyPage> {
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.max(1, Math.min(200, params.page_size ?? 20))
  const keyword = params.name?.trim().toLowerCase() ?? ''
  const items = store().ontologies
    .filter((item) => !keyword || item.info.name.toLowerCase().includes(keyword))
    .filter((item) => !params.domain || item.info.domain === params.domain)
    .sort((a, b) => b.info.updated_at.localeCompare(a.info.updated_at))
    .map(toListItem)
  return respond({ items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, page_size: pageSize })
}

/** 本体详情（GET /api/v1/ontologies/{id}）。 */
export async function get(id: string): Promise<OntologyDetail> {
  return respond(toListItem(findOntology(id)))
}

/** 新建本体（POST /api/v1/ontologies），同时创建 v0 草稿。 */
export async function create(payload: OntologyCreatePayload): Promise<OntologyDetail> {
  await settle()
  if (!payload.name?.trim()) throw new ApiError('本体名称不能为空', 'validation_failed', 422)
  if (!payload.domain?.trim()) throw new ApiError('请选择所属领域', 'validation_failed', 422)
  ensureUniqueName(payload.name.trim())
  const ontology = createOntologyRecord(payload, { objectTypes: [], linkTypes: [], actions: [], functions: [], sentinels: [], mappings: [], linkMappings: [] }, null, '')
  store().ontologies.push(ontology)
  return structuredClone(toListItem(ontology))
}

/** 更新本体基本信息（PUT /api/v1/ontologies/{id}）。 */
export async function update(id: string, payload: OntologyUpdatePayload): Promise<OntologyDetail> {
  await settle()
  const ontology = findOntology(id)
  if (payload.name !== undefined) {
    if (!payload.name.trim()) throw new ApiError('本体名称不能为空', 'validation_failed', 422)
    ensureUniqueName(payload.name.trim(), id)
    ontology.info.name = payload.name.trim()
  }
  if (payload.domain !== undefined) ontology.info.domain = payload.domain
  if (payload.description !== undefined) ontology.info.description = payload.description
  if (payload.icon !== undefined) ontology.info.icon = payload.icon
  if (payload.status !== undefined) ontology.info.status = payload.status
  ontology.info.updated_at = nowIso()
  return structuredClone(toListItem(ontology))
}

/** 删除本体（DELETE /api/v1/ontologies/{id}）。 */
export async function remove(id: string): Promise<void> {
  await settle()
  findOntology(id)
  const world = store()
  world.ontologies = world.ontologies.filter((item) => item.info.id !== id)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 导入结构（POST /api/v1/ontologies/import）。body 为导出包解析后的 JSON 对象；
 * 校验失败抛 422 ontology_import_validation_failed，details.errors 为问题列表。
 */
export async function importStructure(body: unknown): Promise<OntologyImportResult> {
  await settle()
  const errors: Array<{ code: string; message: string }> = []
  const pkg = isRecord(body) ? body : {}
  const meta = isRecord(pkg.ontology) ? pkg.ontology : {}
  const structure = isRecord(pkg.structure) ? pkg.structure : {}
  if (pkg.format !== 'ontology-structure') errors.push({ code: 'format_invalid', message: '不是本体结构导出文件（format 应为 ontology-structure）' })
  const list = (key: string) => (Array.isArray(structure[key]) ? structure[key] as unknown[] : [])
  if (!list('objectTypes').length) errors.push({ code: 'object_type_required', message: '导入的本体至少需要一个对象类型' })
  if (typeof meta.name !== 'string' || !meta.name.trim()) errors.push({ code: 'name_required', message: '导出包缺少本体名称' })
  if (errors.length) {
    throw new ApiError(`导入文件中的本体结构未通过校验（${errors.length} 个错误）`, 'ontology_import_validation_failed', 422, { errors })
  }
  let name = String(meta.name).trim()
  for (let index = 2; store().ontologies.some((item) => item.info.name === name); index += 1) name = `${String(meta.name).trim()}（${index}）`
  const snapshot = structuredClone({
    objectTypes: list('objectTypes'),
    linkTypes: list('linkTypes'),
    actions: list('actions'),
    functions: list('functions'),
    sentinels: [],
    mappings: [],
    linkMappings: [],
  }) as MockSnapshot
  const canvasLayout = isRecord(pkg.canvasLayout) ? structuredClone(pkg.canvasLayout) as CanvasLayout : null
  const ontology = createOntologyRecord({
    name,
    domain: typeof meta.domain === 'string' && meta.domain ? meta.domain : '其他',
    description: typeof meta.description === 'string' ? meta.description : '',
    icon: typeof meta.icon === 'string' ? meta.icon : undefined,
    build_mode: 'import',
  }, snapshot, canvasLayout, '本地导入')
  store().ontologies.push(ontology)
  const version = ontology.versions[0].node
  return structuredClone({
    ontology: toListItem(ontology),
    version: { id: version.id, version_number: 'v0' as const, version_label: version.version_label },
    counts: {
      objectTypes: snapshot.objectTypes.length,
      linkTypes: snapshot.linkTypes.length,
      actions: snapshot.actions.length,
      functions: snapshot.functions.length,
    },
  })
}

/** 导出结构（GET /api/v1/ontologies/{id}/export）：当前发布，未发布时取最新草稿。页面自行转成 Blob 下载。 */
export async function exportOntology(id: string): Promise<OntologyExportPackage> {
  const ontology = findOntology(id)
  const version = effectiveVersion(ontology)
  const snapshot = version?.snapshot
  return respond({
    format: 'ontology-structure',
    formatVersion: 1,
    exportedAt: nowIso(),
    ontology: {
      id: ontology.info.id,
      name: ontology.info.name,
      domain: ontology.info.domain,
      description: ontology.info.description,
      icon: ontology.info.icon ?? 'i-lucide-network',
      sourceVersion: ontology.info.version,
      sourceStatus: ontology.info.status,
    },
    structure: {
      objectTypes: snapshot?.objectTypes ?? [],
      linkTypes: snapshot?.linkTypes ?? [],
      actions: snapshot?.actions ?? [],
      functions: snapshot?.functions ?? [],
    },
    canvasLayout: version?.canvasLayout ?? null,
  })
}

/** 领域列表（GET /api/v1/domains?search=）。 */
export async function listDomains(search?: string): Promise<OntologyDomain[]> {
  const keyword = search?.trim() ?? ''
  return respond(store().domains.filter((item) => !keyword || item.name.includes(keyword) || item.description.includes(keyword)))
}
