import type {
  CreateTablePayload,
  ExportFormat,
  ManualDatasetListParams,
  PreviewParams,
  RowEditPayload,
} from '@/interfaces/data-integration/api'
import type {
  CreateTableResult,
  DatasetImportJob,
  DatasetMigrationJob,
  DatasetOverviewPage,
  DeclareContractResult,
  DeleteDatasetResult,
  ManualDatasetPreview,
  RowEditResult,
  UploadVersionResult,
} from '@/interfaces/data-integration/model'
import { request, requestFile, requestUpload, type UploadOptions } from '../index'
import { toQuery } from '../ontology/query'

// 资产湖 · 数据集接口（/api/datasets）。成品列表、数据集总览全量、字段、流水线复用本体模块已有的请求。
export { getDatasetSchema, getDatasetsOverview, listCurated, listPipelines } from '../ontology/datasets'

/** 人工数据集分页（GET /datasets?source=manual&search=&sort_by=&page=&page_size=），按 sort_by 倒序。 */
export function listManualDatasets(params: ManualDatasetListParams): Promise<DatasetOverviewPage> {
  const search = params.search?.trim()
  return request<DatasetOverviewPage>(`/datasets${toQuery({
    source: 'manual',
    search,
    sort_by: params.sort_by,
    page: params.page,
    page_size: params.page_size,
  })}`)
}

function fileForm(file: File): FormData {
  const form = new FormData()
  form.append('file', file)
  return form
}

/**
 * 上传表格并异步解析（POST /datasets/imports，multipart 字段 file）。走 XHR 以回报上传进度；
 * 后端只收 csv/xlsx/xls、不超过 200MB，MinIO 或 NATS 不可用时 503。
 */
export function startImport(file: File, options: Pick<UploadOptions, 'onProgress' | 'signal'> = {}): Promise<DatasetImportJob> {
  return requestUpload<DatasetImportJob>('/datasets/imports', fileForm(file), options)
}

/** 查询导入进度（GET /datasets/imports/{job_id}）。 */
export function getImportJob(jobId: string): Promise<DatasetImportJob> {
  return request<DatasetImportJob>(`/datasets/imports/${encodeURIComponent(jobId)}`)
}

/** 确认字段契约并异步导入（POST /datasets/imports/{job_id}/commit）；失败但已解析出列的任务可改字段后重提。 */
export function commitImport(jobId: string, payload: CreateTablePayload): Promise<DatasetImportJob> {
  return request<DatasetImportJob>(`/datasets/imports/${encodeURIComponent(jobId)}/commit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** 直接定义空表（POST /datasets/create-table），v1 零行。 */
export function createTable(payload: CreateTablePayload): Promise<CreateTableResult> {
  return request<CreateTableResult>('/datasets/create-table', { method: 'POST', body: JSON.stringify(payload) })
}

/** 人工数据集上传新版本（POST /datasets/{id}/upload，multipart 字段 file，csv/xlsx/xls/json）。 */
export function uploadVersion(datasetId: number, file: File): Promise<UploadVersionResult> {
  return request<UploadVersionResult>(`/datasets/${datasetId}/upload`, { method: 'POST', body: fileForm(file) })
}

/** 声明主键（PUT /datasets/{id}/contract），全量校验，不出新版本；被映射绑定后锁定。 */
export function declareContract(datasetId: number, primaryKey: string): Promise<DeclareContractResult> {
  return request<DeclareContractResult>(`/datasets/${datasetId}/contract`, {
    method: 'PUT',
    body: JSON.stringify({ primary_key: primaryKey }),
  })
}

/** 在线编辑生成新版本（POST /datasets/{id}/rows/edit）；基线版本过期时 409（details.current_version_no）。 */
export function editRows(datasetId: number, payload: RowEditPayload): Promise<RowEditResult> {
  return request<RowEditResult>(`/datasets/${datasetId}/rows/edit`, { method: 'POST', body: JSON.stringify(payload) })
}

/** 最新版本分页预览（GET /datasets/{id}/preview?limit=&offset=），limit 上限 1000。 */
export function previewManualDataset(datasetId: number, params: PreviewParams = {}): Promise<ManualDatasetPreview> {
  return request<ManualDatasetPreview>(`/datasets/${datasetId}/preview${toQuery({ limit: params.limit, offset: params.offset })}`)
}

/** 导出人工数据集最新版本（GET /datasets/{id}/export?format=csv|xlsx），带回服务端文件名。 */
export function exportDataset(datasetId: number, format: ExportFormat): Promise<{ blob: Blob; fileName: string | null }> {
  return requestFile(`/datasets/${datasetId}/export${toQuery({ format })}`)
}

/**
 * 删除人工数据集（DELETE /datasets/{id}），要工作区管理员。
 * 被流水线或本体映射引用时 409，error.details = {consumers, mappings}；没有强制删除。
 */
export function deleteDataset(datasetId: number): Promise<DeleteDatasetResult> {
  return request<DeleteDatasetResult>(`/datasets/${datasetId}`, { method: 'DELETE' })
}

/**
 * 把成品数据集迁移为人工数据集（POST /datasets/migrations），经 NATS 异步执行，只拷最新已批准版本。
 * 没有已批准版本 409；NATS 不可用 503。
 */
export function startMigration(curatedDatasetId: number): Promise<DatasetMigrationJob> {
  return request<DatasetMigrationJob>('/datasets/migrations', {
    method: 'POST',
    body: JSON.stringify({ curated_dataset_id: curatedDatasetId }),
  })
}

/** 当前用户的迁移任务（GET /datasets/migrations?limit=），新的在前，limit 1～100。 */
export function listMigrations(limit = 20): Promise<DatasetMigrationJob[]> {
  return request<DatasetMigrationJob[]>(`/datasets/migrations${toQuery({ limit })}`)
}
