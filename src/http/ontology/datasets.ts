import type { DatasetOverviewParams, DatasetPreviewParams } from '@/interfaces/ontology/api'
import type {
  CuratedDataset,
  DatasetOverviewPage,
  DatasetPreview,
  DatasetSchema,
  DatasetVersionItem,
  MappingApplyResult,
  Pipeline,
} from '@/interfaces/ontology/model'
import { request } from '../index'
import { toQuery } from './query'

/** 数据集总览一页最多 200 条（后端上限）。 */
const OVERVIEW_PAGE_SIZE = 200

// 成品数据集（kind=curated）走审核：approved / pending_review / rejected；人工数据集（source=upload|manual）无审核。

/** 成品数据集全量（GET /api/curated，不带 paginated 时返回数组）；分页列表见 data-integration/curated。 */
export function listCurated(): Promise<CuratedDataset[]> {
  return request<CuratedDataset[]>('/curated')
}

/**
 * 资产湖数据集总览（GET /api/datasets?page&page_size&source）：人工数据集（upload / manual）与同步落地表（sync）等。
 * 传了 page 时只取这一页；不传时逐页取完，返回的 items 是全部数据集（页面要在全集里找映射引用的数据集）。
 */
export async function getDatasetsOverview(params: DatasetOverviewParams = {}): Promise<DatasetOverviewPage> {
  const fetchPage = (page: number, pageSize: number) =>
    request<DatasetOverviewPage>(`/datasets${toQuery({ page, page_size: pageSize, source: params.source })}`)
  if (params.page !== undefined) return fetchPage(params.page, params.page_size ?? OVERVIEW_PAGE_SIZE)
  const first = await fetchPage(1, OVERVIEW_PAGE_SIZE)
  const items = [...first.items]
  for (let page = 2; items.length < first.total; page += 1) {
    const next = await fetchPage(page, OVERVIEW_PAGE_SIZE)
    if (!next.items.length) break
    items.push(...next.items)
  }
  return { items, total: first.total, page: 1, page_size: items.length }
}

/** 数据集字段（GET /api/datasets/{dataset_id}/schema），成品与人工数据集通用；is_primary_key 标主键列。 */
export function getDatasetSchema(datasetId: number): Promise<DatasetSchema> {
  return request<DatasetSchema>(`/datasets/${datasetId}/schema`)
}

/** 数据集版本（GET /api/datasets/{dataset_id}/versions）。 */
export function getDatasetVersions(datasetId: number): Promise<DatasetVersionItem[]> {
  return request<DatasetVersionItem[]>(`/datasets/${datasetId}/versions`)
}

/** 最新版本数据预览（GET /api/datasets/{dataset_id}/preview?limit=&offset=），默认 limit 20；待审核 / 已驳回的成品数据集 409。 */
export function previewDataset(datasetId: number, params: DatasetPreviewParams = {}): Promise<DatasetPreview> {
  return request<DatasetPreview>(`/datasets/${datasetId}/preview${toQuery({ limit: params.limit, offset: params.offset })}`)
}

/**
 * 按映射从数据集重新灌入（POST /api/ontologies/{id}/mappings/{mapping_id}/apply），同步执行并等待哨兵评估。
 * 只作用于当前发布的映射；数据集待审核 / 已驳回 409；映射未绑定对象类型 409 mapping_target_unbound。
 */
export function applyMappingFromDataset(ontologyId: number, mappingId: string): Promise<MappingApplyResult> {
  return request<MappingApplyResult>(`/ontologies/${ontologyId}/mappings/${encodeURIComponent(mappingId)}/apply`, { method: 'POST' })
}

/** 流水线列表（GET /api/pipelines）。target_curated_ids 为产出的成品数据集。 */
export function listPipelines(): Promise<Pipeline[]> {
  return request<Pipeline[]>('/pipelines')
}
