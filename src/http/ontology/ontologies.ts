import type {
  OntologyCreatePayload,
  OntologyDomainPayload,
  OntologyDomainUpdatePayload,
  OntologyListParams,
  OntologyUpdatePayload,
} from '@/interfaces/ontology/api'
import type {
  OntologyDetail,
  OntologyDomain,
  OntologyExportPackage,
  OntologyImportResult,
  OntologyPage,
} from '@/interfaces/ontology/model'
import { request } from '../index'
import { toQuery } from './query'

/** 本体列表（GET /api/ontologies?name&domain&page&page_size），按更新时间倒序；page_size 最大 100。 */
export function list(params: OntologyListParams = {}): Promise<OntologyPage> {
  return request<OntologyPage>(`/ontologies${toQuery({ name: params.name?.trim(), domain: params.domain, page: params.page, page_size: params.page_size })}`)
}

/** 本体详情（GET /api/ontologies/{id}）。 */
export function get(id: number): Promise<OntologyDetail> {
  return request<OntologyDetail>(`/ontologies/${id}`)
}

/** 新建本体（POST /api/ontologies），同时创建空的 v0 发布并设为当前发布；领域不存在时自动创建。 */
export function create(payload: OntologyCreatePayload): Promise<OntologyDetail> {
  return request<OntologyDetail>('/ontologies', { method: 'POST', body: JSON.stringify(payload) })
}

/** 更新本体基本信息（PUT /api/ontologies/{id}）。 */
export function update(id: number, payload: OntologyUpdatePayload): Promise<OntologyDetail> {
  return request<OntologyDetail>(`/ontologies/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
}

/** 删除本体（DELETE /api/ontologies/{id}）。 */
export async function remove(id: number): Promise<void> {
  await request<unknown>(`/ontologies/${id}`, { method: 'DELETE' })
}

/**
 * 导入结构（POST /api/ontologies/import），body 是导出包解析后的 JSON 对象；导入的结构直接成为 v0 发布。
 * 校验失败 422 ontology_import_validation_failed，details.errors 为问题列表。
 */
export function importStructure(body: unknown): Promise<OntologyImportResult> {
  return request<OntologyImportResult>('/ontologies/import', { method: 'POST', body: JSON.stringify(body) })
}

/** 导出结构（GET /api/ontologies/{id}/export）：当前发布，未发布时取最新草稿。页面自行转成 Blob 下载。 */
export function exportOntology(id: number): Promise<OntologyExportPackage> {
  return request<OntologyExportPackage>(`/ontologies/${id}/export`)
}

/** 领域列表（GET /api/ontology-domains?search=），按名称排序，每项带 ontology_count。 */
export function listDomains(search?: string): Promise<OntologyDomain[]> {
  return request<OntologyDomain[]>(`/ontology-domains${toQuery({ search: search?.trim() })}`)
}

/** 新建领域（POST /api/ontology-domains）；重名 409 domain_name_conflict。 */
export function createDomain(payload: OntologyDomainPayload): Promise<OntologyDomain> {
  return request<OntologyDomain>('/ontology-domains', { method: 'POST', body: JSON.stringify(payload) })
}

/** 修改领域（PUT /api/ontology-domains/{id}）；改名后本体读到的就是新名称。 */
export function updateDomain(id: number, payload: OntologyDomainUpdatePayload): Promise<OntologyDomain> {
  return request<OntologyDomain>(`/ontology-domains/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
}

/** 删除领域（DELETE /api/ontology-domains/{id}）；仍有本体在用时 409 domain_in_use。 */
export async function removeDomain(id: number): Promise<void> {
  await request<unknown>(`/ontology-domains/${id}`, { method: 'DELETE' })
}
