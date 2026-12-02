// 画布布局保存的状态文案与失败分类（照 OpenOntology saveStatus.ts，错误形状换成 console 的 ApiError）。
import { ApiError } from '@/http'

export type StructureSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

export const SAVE_COUNTDOWN_SECONDS = 3

/** 空闲时不出文案：拖动提示属于说明文字，状态条只报真实发生的保存状态。 */
export function saveStatusLabel(state: StructureSaveState, countdown: number): string {
  switch (state) {
    case 'pending': {
      const remaining = Math.max(1, Math.min(SAVE_COUNTDOWN_SECONDS, Math.round(countdown)))
      return `${remaining} 秒后自动保存`
    }
    case 'saving':
      return '正在保存布局'
    case 'saved':
      return '布局已保存'
    case 'error':
      return '保存失败'
    default:
      return ''
  }
}

export interface SaveErrorClassification {
  /** HTTP 状态码；网络错误（无响应）时为 undefined。 */
  status?: number
  code?: string
  reason: string
  /** true：不自动重试，停在错误态等用户点；false：3 秒后自动重试。 */
  permanent: boolean
  /** true：本批坐标永远过不了校验（422），丢弃，不再回排。 */
  discard: boolean
  /** true：版本已不存在（404），需要重拉当前发布。 */
  reload: boolean
}

/**
 * 网络错误、408/409/429 与 5xx 是瞬时错误，自动重试；其余 4xx 重试注定失败，停在错误态。
 * console 的网络失败表现为 status 0 的 ApiError 或 fetch 抛出的 TypeError。
 */
export function classifySaveError(error: unknown): SaveErrorClassification {
  const status = error instanceof ApiError && error.status > 0 ? error.status : undefined
  const code = error instanceof ApiError ? error.code : undefined
  const reason = error instanceof Error && error.message ? error.message : '布局保存失败'
  const permanent = status !== undefined && status >= 400 && status < 500
    && status !== 408 && status !== 409 && status !== 429
  return { status, code, reason, permanent, discard: status === 422, reload: status === 404 }
}

/** 404 且是版本不存在：保存时发布版本已被换掉，画布已在后台换成新发布。 */
export function isReleaseReplaced(error: Pick<SaveErrorClassification, 'status' | 'code'> | null): boolean {
  return error?.status === 404 && error.code === 'version_not_found'
}

/** 状态条上的失败文案（不含「点击重试」）。 */
export function saveErrorLabel(error: SaveErrorClassification | null): string {
  if (!error) return '保存失败：未知原因'
  return `保存失败：${isReleaseReplaced(error) ? '发布版本已更新，已刷新' : error.reason || '未知原因'}`
}

/** 悬停提示：带状态码与错误码的完整原因。 */
export function saveErrorTitle(error: SaveErrorClassification | null): string {
  if (!error) return '布局保存失败'
  const head = error.status === undefined ? `保存失败：${error.reason}` : `保存失败（${error.status}）：${error.reason}`
  return error.code ? `${head} · ${error.code}` : head
}
