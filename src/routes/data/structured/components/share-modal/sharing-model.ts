// 分享弹窗与审批弹窗的纯逻辑：分享链接、有效期、状态文案、逐行明细、分页文案。

import type { ManualShare, RowEditOp, ShareChange, ShareChangeEdits, ShareChangeStatus, SharePermission } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'

/**
 * 分享链接用 history 路由：{origin}{BASE_URL}share/manual/{token}。
 * BASE_URL 缺结尾斜杠时补上，避免拼成 /consoleshare/...。
 */
export function shareUrl(token: string, origin: string, baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const prefix = base.startsWith('/') ? base : `/${base}`
  return `${origin}${prefix}share/manual/${encodeURIComponent(token)}`
}

export const SHARE_PERMISSION_ITEMS: ReadonlyArray<{ value: SharePermission; label: string }> = [
  { value: 'view', label: '仅查看' },
  { value: 'edit', label: '可编辑（需审批）' },
]

/** 有效期下拉；「长期有效」提交 null。 */
export const SHARE_EXPIRY_ITEMS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
  { value: '90', label: '90 天' },
  { value: 'forever', label: '长期有效' },
]

export function expiryDays(value: string): number | null {
  return value === 'forever' ? null : Number(value)
}

/** 分享卡片的说明行：「备注 · 到期时间」，没有备注写「未命名分享」，没有到期时间写「长期有效」。 */
export function shareMetaText(share: Pick<ManualShare, 'label' | 'expires_at'>): string {
  const expires = share.expires_at ? formatDateTime(share.expires_at) : '长期有效'
  return `${share.label || '未命名分享'} · ${expires}`
}

export function permissionBadge(permission: SharePermission): { label: string; color: 'warning' | 'info' } {
  return permission === 'edit' ? { label: '可编辑', color: 'warning' } : { label: '仅查看', color: 'info' }
}

// ============================================================
// 审批
// ============================================================

export type ApprovalFilter = ShareChangeStatus | 'all'

export const APPROVAL_STATUS_ITEMS: ReadonlyArray<{ value: ApprovalFilter; label: string }> = [
  { value: 'pending', label: '待审批' },
  { value: 'approved', label: '已批准' },
  { value: 'rejected', label: '已驳回' },
  { value: 'all', label: '全部状态' },
]

export const APPROVAL_PAGE_SIZES = [5, 10, 20, 50]

export type ChangeTone = 'warning' | 'success' | 'error'

/** 状态胶囊与图标：待审批时钟（警告色）、已批准对勾（成功色）、已驳回叉号（错误色）。 */
export function changeStatusView(status: ShareChangeStatus): { label: string; tone: ChangeTone; icon: string } {
  if (status === 'approved') return { label: '已批准', tone: 'success', icon: 'i-lucide-circle-check' }
  if (status === 'rejected') return { label: '已驳回', tone: 'error', icon: 'i-lucide-circle-x' }
  return { label: '待审批', tone: 'warning', icon: 'i-lucide-clock-3' }
}

/** 「修改 u 行 · 新增 i 行 · 删除 d 行 · 审批后共 r 行」。 */
export function changeSummaryText(summary: ShareChange['summary']): string {
  const value = summary ?? {}
  return `修改 ${value.updated || 0} 行 · 新增 ${value.inserted || 0} 行 · 删除 ${value.deleted || 0} 行 · 审批后共 ${value.result_rows || 0} 行`
}

/** 「提交于 时间」，已生效的追加「· 已生效为 vN」。 */
export function changeSubmittedText(change: Pick<ShareChange, 'submitted_at' | 'applied_version_no'>): string {
  const applied = change.applied_version_no ? ` · 已生效为 v${change.applied_version_no}` : ''
  return `提交于 ${formatDateTime(change.submitted_at)}${applied}`
}

export interface ChangeDetailLine {
  kind: 'update' | 'insert' | 'delete'
  text: string
}

const json = (value: RowEditOp['key'] | RowEditOp['values']) => JSON.stringify(value ?? {})

/** 逐行明细：修改列主键与新值，新增列新值，删除列主键，都用 JSON 原文。 */
export function changeDetailLines(edits: ShareChangeEdits | null | undefined): ChangeDetailLine[] {
  return [
    ...(edits?.updates ?? []).map((edit) => ({ kind: 'update' as const, text: `修改 ${json(edit.key)} → ${json(edit.values)}` })),
    ...(edits?.inserts ?? []).map((edit) => ({ kind: 'insert' as const, text: `新增 ${json(edit.values)}` })),
    ...(edits?.deletes ?? []).map((edit) => ({ kind: 'delete' as const, text: `删除 ${json(edit.key)}` })),
  ]
}

/** 筛选栏右侧的「显示 a–b / total」。 */
export function approvalRangeText(page: number, pageSize: number, total: number): string {
  const start = total ? (page - 1) * pageSize + 1 : 0
  const end = Math.min(page * pageSize, total)
  return `显示 ${start}–${end} / ${total}`
}

/** 驳回必须写意见；通过返回空串。 */
export function reviewValidationError(decision: 'approve' | 'reject', comment: string): string {
  return decision === 'reject' && !comment.trim() ? '驳回时请填写具体原因，外部维护者会在进度中看到' : ''
}

/** 审批任务角标：0 不显示，超过 99 写 99+。 */
export function pendingBadgeText(count: number): string {
  if (count <= 0) return ''
  return count > 99 ? '99+' : String(count)
}
