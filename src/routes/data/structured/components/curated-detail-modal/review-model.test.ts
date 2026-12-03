import { describe, expect, it } from 'vitest'
import type { DatasetSchemaColumn, ReviewDiff } from '@/interfaces/data-integration/model'
import {
  canEditCurrentRows,
  changeTotal,
  changedColumns,
  columnDisplayText,
  decisionBlockedText,
  decisionTitle,
  deltaVersionText,
  editKey,
  editsByCell,
  editsSavedText,
  exportedText,
  initialView,
  inputModeOf,
  mappingDispatchMessage,
  mergeEdit,
  reviewColumns,
  reviewPageText,
  saveBlockedText,
  staleDescription,
  truncatedNotice,
  versionSummary,
  viewTabs,
} from './review-model'

function column(name: string, patch: Partial<DatasetSchemaColumn> = {}): DatasetSchemaColumn {
  return { name, display_name: name, type: 'string', nullable: true, is_primary_key: false, sample_values: [], ...patch }
}

function diff(patch: Partial<ReviewDiff> = {}): ReviewDiff {
  return {
    pk: ['id'],
    row_pk_encoding: 'plain-string',
    current_row_pks: ['1', '2'],
    current: { version_no: 3, dataset_version_id: 30, total: 2, rows: [{ id: '1' }, { id: '2' }], offset: 0, limit: 50, has_more: false },
    previous: { version_no: 2, total: 1, rows: [{ id: '1' }], offset: 0, limit: 50, has_more: false },
    delta: null,
    review: { id: 30, dataset_version_id: 30, status: 'pending', stale: false, latest_dataset_version_id: 30, latest_version_no: 3 },
    ...patch,
  }
}

describe('视图与列', () => {
  it('待审核先看审核影响，其余直接看全量', () => {
    expect(initialView('pending_review')).toBe('changes')
    expect(initialView('in_review')).toBe('changes')
    expect(initialView('approved')).toBe('current')
    expect(initialView('rejected')).toBe('current')
  })

  it('列顺序：主键 → 字段接口 → 行里出现过的其余键，去重', () => {
    const schema = { name: column('name'), id: column('id') }
    expect(reviewColumns([{ extra: 1, name: 'a', id: 1 }, { other: 2 }], ['id'], schema)).toEqual(['id', 'name', 'extra', 'other'])
    expect(reviewColumns([], [], {})).toEqual([])
  })

  it('列名有不同的中文名时写「中文名（标识）」；数值列给数字键盘', () => {
    expect(columnDisplayText('qty', column('qty', { display_name: '数量' }))).toBe('数量（qty）')
    expect(columnDisplayText('qty', column('qty'))).toBe('qty')
    expect(columnDisplayText('qty', undefined)).toBe('qty')
    expect(inputModeOf(column('qty', { type: 'integer' }))).toBe('decimal')
    expect(inputModeOf(column('qty', { type: 'float' }))).toBe('decimal')
    expect(inputModeOf(column('qty', { type: 'string' }))).toBeUndefined()
  })

  it('三个视图的数字：审核影响为三类变化之和，没有 delta 时不显示', () => {
    const delta = { keyed_by: ['id'], total_before: 1, total_after: 2, added_count: 1, updated_count: 2, deleted_count: 3, unchanged_count: 0, added_sample: [], updated_sample: [], deleted_sample: [], sample_truncated: false }
    expect(viewTabs(diff({ delta })).map((tab) => [tab.value, tab.label, tab.count])).toEqual([
      ['changes', '审核影响', 6],
      ['previous', '上一已批准版本全量', 1],
      ['current', '本次接受后全量', 2],
    ])
    expect(viewTabs(diff())[0].count).toBeNull()
    expect(viewTabs(null).map((tab) => tab.count)).toEqual([null, null, null])
    expect(changeTotal(delta)).toBe(6)
  })
})

describe('审核影响', () => {
  it('变更列区分「缺少该键」和「值为空」，对象按 JSON 比较', () => {
    const columns = ['id', 'a', 'b', 'c', 'd']
    expect(changedColumns({ before: { id: 1, a: 'x', b: null, d: { k: 1 } }, after: { id: 1, a: 'y', b: null, c: null, d: { k: 1 } } }, columns)).toEqual(['a', 'c'])
    expect(changedColumns({ before: { id: 1, b: '' }, after: { id: 1, b: null } }, columns)).toEqual([])
  })

  it('版本摘要与截断提示', () => {
    expect(deltaVersionText(null, 1)).toBe('首个版本（全部为新增）')
    expect(deltaVersionText(2, 5)).toBe('v2 → v5')
    expect(truncatedNotice({ added_count: 150, updated_count: 100, deleted_count: 0 })).toContain('但并非全部 250 行')
  })
})

describe('可编辑条件', () => {
  it('待审核、未过期、审核仍待决定、有主键、row_pk 与行对齐才可编辑', () => {
    expect(canEditCurrentRows('pending_review', diff())).toBe(true)
    expect(canEditCurrentRows('approved', diff())).toBe(false)
    expect(canEditCurrentRows('pending_review', null)).toBe(false)
    expect(canEditCurrentRows('pending_review', diff({ review: { ...diff().review!, stale: true } }))).toBe(false)
    expect(canEditCurrentRows('pending_review', diff({ review: { ...diff().review!, status: 'approved' } }))).toBe(false)
    expect(canEditCurrentRows('pending_review', diff({ review: null }))).toBe(true)
    expect(canEditCurrentRows('pending_review', diff({ pk: [] }))).toBe(false)
    expect(canEditCurrentRows('pending_review', diff({ current_row_pks: ['1'] }))).toBe(false)
  })
})

describe('修正记录', () => {
  it('同一单元格只记一条，old_value 保留第一次修改前的原值，改回原值时撤销', () => {
    let edits = mergeEdit([], '1', 'name', '甲', '乙')
    expect(edits).toEqual([{ row_pk: '1', field_name: 'name', old_value: '甲', new_value: '乙' }])
    edits = mergeEdit(edits, '1', 'name', '乙', '丙')
    expect(edits).toEqual([{ row_pk: '1', field_name: 'name', old_value: '甲', new_value: '丙' }])
    edits = mergeEdit(edits, '2', 'name', '', 'x')
    expect(edits).toHaveLength(2)
    edits = mergeEdit(edits, '1', 'name', '丙', '甲')
    expect(edits).toEqual([{ row_pk: '2', field_name: 'name', old_value: '', new_value: 'x' }])
  })

  it('按 (row_pk, field_name) 查修改，复合主键的 JSON 不会和字段名串在一起', () => {
    const edits = [{ row_pk: '["a","b"]', field_name: 'qty', old_value: '1', new_value: '2' }]
    const map = editsByCell(edits)
    expect(map.get(editKey('["a","b"]', 'qty'))?.new_value).toBe('2')
    expect(map.get(editKey('["a","b"]q', 'ty'))).toBeUndefined()
  })
})

describe('分页与提示文案', () => {
  it('「第 x / y 页 · a–b / N 行」带千分位，0 行时中间段写 0', () => {
    expect(reviewPageText({ offset: 50, rows: Array.from({ length: 50 }), total: 1234 }, 0, 50)).toBe('第 2 / 25 页 · 51–100 / 1,234 行')
    expect(reviewPageText({ offset: 1200, rows: Array.from({ length: 34 }), total: 1234 }, 0, 50)).toBe('第 25 / 25 页 · 1,201–1,234 / 1,234 行')
    expect(reviewPageText({ offset: 0, rows: [], total: 0 }, 0, 50)).toBe('第 1 / 1 页 · 0 / 0 行')
    expect(reviewPageText(null, 0, 50)).toBe('第 1 / 1 页 · 0 / 0 行')
    expect(versionSummary(3, 1234)).toBe('v3 · 1,234 行')
    expect(versionSummary(null, 0)).toBe('v— · 0 行')
  })

  it('过期横幅、保存与导出提示', () => {
    expect(staleDescription(3, 4)).toBe('当前面板审阅的是 v3，数据集最新版本为 v4。为避免用旧快照批准新数据，请切换后重新核对变化。')
    expect(staleDescription(undefined, null)).toContain('v—')
    expect(saveBlockedText(true)).toBe('该审核对应旧版本，不能保存修改。请切换到最新版本后重新编辑。')
    expect(saveBlockedText(false)).toBe('当前审核状态不允许保存行级修改。')
    expect(editsSavedText(3)).toBe('已保存 3 处审核修改；批准后才会进入正式数据消费。')
    expect(exportedText(12345)).toBe('已导出当前已审核版本的全部 12,345 行数据')
  })

  it('通过 / 拒绝前的检查：未保存修改优先于过期', () => {
    expect(decisionBlockedText('approve', { dirty: true, stale: true })).toBe('还有未保存的行级修改。请先保存修改并核对刷新后的结果，再通过审核。')
    expect(decisionBlockedText('reject', { dirty: true, stale: false })).toBe('还有未保存的行级修改。请先保存或还原修改，再拒绝本次数据。')
    expect(decisionBlockedText('approve', { dirty: false, stale: true })).toBe('该审核仅对应旧版本，不能批准最新数据。请先切换并审阅最新版本。')
    expect(decisionBlockedText('reject', { dirty: false, stale: true })).toBe('该审核仅对应旧版本，不能拒绝最新数据。请先切换并审阅最新版本。')
    expect(decisionBlockedText('approve', { dirty: false, stale: false })).toBe('')
  })

  it('通过 / 拒绝按钮的悬停提示：过期优先于未保存', () => {
    expect(decisionTitle('approve', { dirty: true, stale: true })).toBe('审核版本已过期，请先切换到最新版本')
    expect(decisionTitle('reject', { dirty: true, stale: false })).toBe('请先保存或还原当前修改')
    expect(decisionTitle('approve', { dirty: false, stale: false })).toBe('通过当前审核版本')
    expect(decisionTitle('reject', { dirty: false, stale: false })).toBe('拒绝当前审核版本')
  })

  it('批准后的自动灌入提示：failed 红、queued / success 绿，其余不提示', () => {
    expect(mappingDispatchMessage({ status: 'failed', error: '审核已批准，但自动灌入本体失败：x' })).toEqual({ type: 'error', text: '审核已批准，但自动灌入本体失败：x' })
    expect(mappingDispatchMessage({ status: 'failed' })).toEqual({ type: 'error', text: '数据已批准，但自动灌入本体失败，请检查映射任务。' })
    expect(mappingDispatchMessage({ status: 'queued', event_id: 1, event_status: 'review_pending', durable: true }))
      .toEqual({ type: 'success', text: '审核已通过；自动灌入已进入可靠队列，失败时会自动重试。' })
    expect(mappingDispatchMessage({ status: 'success' })).toEqual({ type: 'success', text: '审核已通过，自动灌入本体已完成。' })
    expect(mappingDispatchMessage(null)).toBeNull()
    expect(mappingDispatchMessage(undefined)).toBeNull()
  })
})
