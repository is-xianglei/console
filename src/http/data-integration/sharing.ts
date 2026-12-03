import type { CreateSharePayload, ReviewChangePayload, ShareChangeListParams } from '@/interfaces/data-integration/api'
import type { CreatedShare, ManualShare, ShareChange, ShareChangePage } from '@/interfaces/data-integration/model'
import { request } from '../index'
import { toQuery } from '../ontology/query'

// 人工数据集分享管理（/api/manual-dataset-sharing）：分享链接与外部修改审批。

/** 生成分享链接（POST /manual-dataset-sharing/{dataset_id}/shares）；令牌明文只在这里返回。 */
export function createShare(datasetId: number, payload: CreateSharePayload): Promise<CreatedShare> {
  return request<CreatedShare>(`/manual-dataset-sharing/${datasetId}/shares`, { method: 'POST', body: JSON.stringify(payload) })
}

/** 分享列表（GET /manual-dataset-sharing/{dataset_id}/shares），按创建时间倒序；非管理员只看到自己建的。 */
export function listShares(datasetId: number): Promise<ManualShare[]> {
  return request<ManualShare[]>(`/manual-dataset-sharing/${datasetId}/shares`)
}

/** 停用链接（DELETE /manual-dataset-sharing/shares/{share_id}），幂等；非创建者且非管理员 403。 */
export function revokeShare(shareId: number): Promise<{ status: 'revoked'; id: number }> {
  return request<{ status: 'revoked'; id: number }>(`/manual-dataset-sharing/shares/${shareId}`, { method: 'DELETE' })
}

/** 审批任务分页（GET /manual-dataset-sharing/changes），按提交时间倒序。 */
export function listShareChanges(params: ShareChangeListParams): Promise<ShareChangePage> {
  return request<ShareChangePage>(`/manual-dataset-sharing/changes${toQuery({
    dataset_id: params.dataset_id,
    status: params.status,
    search: params.search?.trim(),
    page: params.page,
    page_size: params.page_size,
  })}`)
}

/** 待审批数：只取一条，读 total。 */
export async function countPendingChanges(): Promise<number> {
  const page = await listShareChanges({ status: 'pending', page: 1, page_size: 1 })
  return page.total
}

/** 批准或驳回（POST /manual-dataset-sharing/changes/{change_id}/review）；驳回必须填意见。 */
export function reviewShareChange(changeId: number, payload: ReviewChangePayload): Promise<ShareChange> {
  return request<ShareChange>(`/manual-dataset-sharing/changes/${changeId}/review`, { method: 'POST', body: JSON.stringify(payload) })
}
