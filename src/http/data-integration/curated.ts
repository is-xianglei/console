import type { CuratedListParams, ExportFormat, ReviewDiffParams } from '@/interfaces/data-integration/api'
import type {
  CuratedDataset,
  CuratedDatasetPage,
  DeleteDatasetResult,
  ReviewDecisionResult,
  ReviewDiff,
  ReviewEditsResult,
  ReviewRowEdit,
  ReviewSession,
} from '@/interfaces/data-integration/model'
import { request, requestFile } from '../index'
import { toQuery } from '../ontology/query'

// 资产湖 · 成品数据集接口（/api/curated）：分页列表、审核差异、行级修正、批准与驳回、导出、删除。
// 不分页的成品列表（KPI、本体映射用）是 listCurated，在 ../ontology/datasets。

/** 成品数据集分页（GET /curated?paginated=true&pipeline=&task_id=&status=&page=&page_size=），按更新时间倒序。 */
export function listCuratedPage(params: CuratedListParams): Promise<CuratedDatasetPage> {
  return request<CuratedDatasetPage>(`/curated${toQuery({
    paginated: true,
    pipeline: params.pipeline,
    task_id: params.task_id,
    status: params.status,
    page: params.page,
    page_size: params.page_size,
  })}`)
}

/** 单个成品数据集（GET /curated/{id}），深链不在当前页时用。 */
export function getCurated(datasetId: number): Promise<CuratedDataset> {
  return request<CuratedDataset>(`/curated/${datasetId}`)
}

/** 审核视图（GET /curated/{id}/review-diff?limit=&offset=&review_id=）：审核影响、上一已批准版本全量、本次接受后全量。 */
export function getReviewDiff(datasetId: number, params: ReviewDiffParams): Promise<ReviewDiff> {
  return request<ReviewDiff>(`/curated/${datasetId}/review-diff${toQuery({
    limit: params.limit,
    offset: params.offset,
    review_id: params.review_id,
  })}`)
}

/** 发起（或复用）对最新版本的审核（POST /curated/{id}/reviews），没有请求体；已决定的版本 409。 */
export function startReview(datasetId: number): Promise<ReviewSession> {
  return request<ReviewSession>(`/curated/${datasetId}/reviews`, { method: 'POST' })
}

/** 保存行级修正（POST /curated/reviews/{review_id}/edits），整批原子。 */
export function saveReviewEdits(reviewId: number, edits: readonly ReviewRowEdit[]): Promise<ReviewEditsResult> {
  return request<ReviewEditsResult>(`/curated/reviews/${reviewId}/edits`, {
    method: 'POST',
    body: JSON.stringify({ edits }),
  })
}

/** notes 是查询参数，空串也要带上（toQuery 会跳过空串，这里手拼）。 */
function decisionPath(reviewId: number, decision: 'approve' | 'reject', notes: string): string {
  return `/curated/reviews/${reviewId}/${decision}?notes=${encodeURIComponent(notes)}`
}

/** 批准（POST /curated/reviews/{review_id}/approve?notes=），要工作区管理员；同一事务写入修正与灌入事件。 */
export function approveReview(reviewId: number, notes = ''): Promise<ReviewDecisionResult> {
  return request<ReviewDecisionResult>(decisionPath(reviewId, 'approve', notes), { method: 'POST' })
}

/** 驳回（POST /curated/reviews/{review_id}/reject?notes=），要工作区管理员，意见可空。 */
export function rejectReview(reviewId: number, notes = ''): Promise<ReviewDecisionResult> {
  return request<ReviewDecisionResult>(decisionPath(reviewId, 'reject', notes), { method: 'POST' })
}

/** 导出最新版本（GET /curated/{id}/export?format=csv|xlsx），要求已批准，否则 409。 */
export function exportCurated(datasetId: number, format: ExportFormat): Promise<{ blob: Blob; fileName: string | null }> {
  return requestFile(`/curated/${datasetId}/export${toQuery({ format })}`)
}

/**
 * 完整删除成品数据集（DELETE /curated/{id}），要工作区管理员。
 * 被流水线或本体映射引用时 409 in_use，error.details = {pipelines, mappings}。
 */
export function deleteCurated(datasetId: number): Promise<DeleteDatasetResult> {
  return request<DeleteDatasetResult>(`/curated/${datasetId}`, { method: 'DELETE' })
}
