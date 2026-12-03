import { describe, expect, it } from 'vitest'
import {
  approvalRangeText,
  changeDetailLines,
  changeStatusView,
  changeSubmittedText,
  changeSummaryText,
  expiryDays,
  pendingBadgeText,
  permissionBadge,
  reviewValidationError,
  shareMetaText,
  shareUrl,
} from './sharing-model'

describe('分享链接', () => {
  it('用 history 路由拼接，BASE_URL 缺结尾斜杠时补上，令牌做 URL 编码', () => {
    expect(shareUrl('a/b+c', 'https://x.cn', '/')).toBe('https://x.cn/share/manual/a%2Fb%2Bc')
    expect(shareUrl('tk', 'https://x.cn', '/console/')).toBe('https://x.cn/console/share/manual/tk')
    expect(shareUrl('tk', 'https://x.cn', '/console')).toBe('https://x.cn/console/share/manual/tk')
  })

  it('有效期、说明行与权限胶囊', () => {
    expect(expiryDays('30')).toBe(30)
    expect(expiryDays('forever')).toBeNull()
    expect(shareMetaText({ label: '', expires_at: null })).toBe('未命名分享 · 长期有效')
    expect(shareMetaText({ label: '供应商', expires_at: 'bad' })).toBe('供应商 · —')
    expect(permissionBadge('edit')).toEqual({ label: '可编辑', color: 'warning' })
    expect(permissionBadge('view')).toEqual({ label: '仅查看', color: 'info' })
  })
})

describe('审批任务', () => {
  it('状态、摘要与提交时间', () => {
    expect(changeStatusView('pending')).toMatchObject({ label: '待审批', tone: 'warning' })
    expect(changeStatusView('approved')).toMatchObject({ label: '已批准', tone: 'success' })
    expect(changeStatusView('rejected')).toMatchObject({ label: '已驳回', tone: 'error' })
    expect(changeSummaryText({ updated: 2, inserted: 1 })).toBe('修改 2 行 · 新增 1 行 · 删除 0 行 · 审批后共 0 行')
    expect(changeSummaryText(null)).toBe('修改 0 行 · 新增 0 行 · 删除 0 行 · 审批后共 0 行')
    expect(changeSubmittedText({ submitted_at: null, applied_version_no: 5 })).toBe('提交于 — · 已生效为 v5')
  })

  it('逐行明细按 修改 → 新增 → 删除 列出 JSON 原文', () => {
    expect(changeDetailLines({
      base_version_no: 1,
      updates: [{ key: { id: '1' }, values: { name: 'B' } }],
      inserts: [{ values: { id: '9' } }],
      deletes: [{ key: { id: '2' } }],
    })).toEqual([
      { kind: 'update', text: '修改 {"id":"1"} → {"name":"B"}' },
      { kind: 'insert', text: '新增 {"id":"9"}' },
      { kind: 'delete', text: '删除 {"id":"2"}' },
    ])
    expect(changeDetailLines(null)).toEqual([])
  })

  it('范围文案、驳回必填与角标', () => {
    expect(approvalRangeText(2, 10, 25)).toBe('显示 11–20 / 25')
    expect(approvalRangeText(1, 10, 0)).toBe('显示 0–0 / 0')
    expect(reviewValidationError('reject', '  ')).toBe('驳回时请填写具体原因，外部维护者会在进度中看到')
    expect(reviewValidationError('approve', '')).toBe('')
    expect([pendingBadgeText(0), pendingBadgeText(7), pendingBadgeText(120)]).toEqual(['', '7', '99+'])
  })
})
