import type { RowEditPayload } from '@/interfaces/data-integration/api'
import type { PublicManualDataset, ShareChange } from '@/interfaces/data-integration/model'
import { API_BASE, ApiError, errorFromBody } from '../index'
import { toQuery } from '../ontology/query'

// 人工数据集公开分享（/api/public/manual-datasets，免登录）：直接用 fetch，不带 Authorization，自己拆 {data, error} 外壳。

const PUBLIC_FALLBACK = '请求失败，请稍后重试'

async function publicRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let resp: Response
  try {
    resp = await fetch(API_BASE + path, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      credentials: 'omit',
    })
  } catch (error) {
    throw new ApiError(`网络请求失败: ${(error as Error).message}`, 'NETWORK_ERROR', 0)
  }

  let body: unknown
  try {
    body = await resp.json()
  } catch {
    throw new ApiError(resp.ok ? '响应不是合法 JSON' : PUBLIC_FALLBACK, resp.ok ? 'PARSE_ERROR' : 'HTTP_ERROR', resp.status)
  }

  const envelope = (typeof body === 'object' && body !== null ? body : {}) as { data?: T; error?: unknown }
  if (!resp.ok || envelope.error) {
    const error = errorFromBody(body, resp.status)
    if (error.message === `HTTP ${resp.status}`) error.message = PUBLIC_FALLBACK
    throw error
  }
  return envelope.data as T
}

/** 按令牌读最新版本（GET /public/manual-datasets/{token}?offset=&limit=），limit 1～500；不存在、停用、过期都是 404。 */
export function getPublicManualDataset(token: string, params: { offset: number; limit: number }): Promise<PublicManualDataset> {
  return publicRequest<PublicManualDataset>(`/public/manual-datasets/${encodeURIComponent(token)}${toQuery({ offset: params.offset, limit: params.limit })}`)
}

/** edit 链接提交修改（POST /public/manual-datasets/{token}/changes），校验通过后生成待审批变更。 */
export function submitPublicChanges(token: string, payload: RowEditPayload): Promise<ShareChange> {
  return publicRequest<ShareChange>(`/public/manual-datasets/${encodeURIComponent(token)}/changes`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
