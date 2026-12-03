import { describe, expect, it } from 'vitest'
import type { PublicManualDataset } from '@/interfaces/data-integration/model'
import { toEditableRows } from '../structured/components/dataset-editor-modal/editor-model'
import {
  buildPublicPayload,
  isPublicDirty,
  isPublicNonNull,
  publicChangeStatusText,
  publicChangeSummaryText,
  publicColumnLabel,
  publicRangeText,
  validatePublicEdits,
  validatePublicValue,
} from './public-model'

const dataset: Pick<PublicManualDataset['dataset'], 'column_meta' | 'column_types'> = {
  column_meta: { id: { display_name: '编号', nullable: false }, qty: { display_name: '数量', nullable: true }, note: { display_name: 'note', nullable: false } },
  column_types: { id: 'string', qty: 'integer', note: 'string' },
}

describe('公开分享页', () => {
  it('列标签与必填：主键列也算非空', () => {
    expect(publicColumnLabel(dataset, 'id')).toBe('编号（id）')
    expect(publicColumnLabel(dataset, 'note')).toBe('note')
    expect(isPublicNonNull(dataset, ['qty'], 'qty')).toBe(true)
    expect(isPublicNonNull(dataset, [], 'qty')).toBe(false)
  })

  it('取值校验照参考公开页的规则', () => {
    expect(validatePublicValue('数量', 'integer', '')).toBeNull()
    expect(validatePublicValue('数量', 'integer', '1,000')).toBeNull()
    expect(validatePublicValue('数量', 'integer', '1.5')).toBe('「数量」必须是整数')
    expect(validatePublicValue('价格', 'float', '1,000.5')).toBeNull()
    expect(validatePublicValue('价格', 'float', 'x')).toBe('「价格」必须是数字')
    expect(validatePublicValue('启用', 'boolean', 'YES')).toBeNull()
    expect(validatePublicValue('启用', 'boolean', '是')).toBe('「启用」必须是布尔值（true/false、yes/no 或 1/0）')
    expect(validatePublicValue('时间', 'timestamp', '2026-12-01')).toBeNull()
    expect(validatePublicValue('时间', 'timestamp', '20261201')).toBeNull()
    expect(validatePublicValue('时间', 'timestamp', '不是时间')).toBe('「时间」必须是合法日期时间')
    expect(validatePublicValue('扩展', 'json', '{')).toBe('「扩展」必须是合法 JSON')
  })

  it('提交前校验：必填、类型、本页主键重复，只返回第一个错误', () => {
    const rows = toEditableRows([{ id: 'a', qty: '1', note: 'x' }, { id: 'b', qty: '2', note: 'y' }], ['id', 'qty', 'note'])
    expect(validatePublicEdits(dataset, ['id', 'qty', 'note'], ['id'], rows, [])).toBeNull()
    rows[1].cur.id = 'a'
    expect(validatePublicEdits(dataset, ['id', 'qty', 'note'], ['id'], rows, [])).toBe('当前页存在重复主键（id）')
    rows[1].deleted = true
    expect(validatePublicEdits(dataset, ['id', 'qty', 'note'], ['id'], rows, [{ id: 'c', qty: 'x', note: 'z' }])).toBe('「数量（qty）」必须是整数')
    expect(validatePublicEdits(dataset, ['id', 'qty', 'note'], ['id'], rows, [{ id: '', qty: '', note: '' }])).toBe('「编号（id）」不能为空')
  })

  it('请求体：修改带改过的列（含主键列），全空的新增行被过滤', () => {
    const rows = toEditableRows([{ id: 'a', qty: '1' }, { id: 'b', qty: '2' }], ['id', 'qty'])
    rows[0].cur.qty = '5'
    rows[1].deleted = true
    const payload = buildPublicPayload(3, ['id', 'qty'], ['id'], rows, [{ id: '', qty: '' }, { id: 'c', qty: '' }])
    expect(payload).toEqual({
      base_version_no: 3,
      updates: [{ key: { id: 'a' }, values: { qty: '5' } }],
      deletes: [{ key: { id: 'b' } }],
      inserts: [{ values: { id: 'c', qty: '' } }],
    })
    expect(isPublicDirty(['id', 'qty'], rows, [])).toBe(true)
    expect(isPublicDirty(['id', 'qty'], toEditableRows([{ id: 'a' }], ['id', 'qty']), [])).toBe(false)
  })

  it('范围与审批进度文案', () => {
    expect(publicRangeText(0, 0, 0)).toBe('0 / 0 行')
    expect(publicRangeText(50, 20, 70)).toBe('51–70 / 70 行')
    expect(publicChangeStatusText({ status: 'pending', applied_version_no: null })).toBe('等待平台审批')
    expect(publicChangeStatusText({ status: 'approved', applied_version_no: 6 })).toBe('已批准，生效为 v6')
    expect(publicChangeStatusText({ status: 'approved', applied_version_no: null })).toBe('已批准')
    expect(publicChangeStatusText({ status: 'rejected', applied_version_no: null })).toBe('已驳回')
    expect(publicChangeSummaryText({ summary: { updated: 1, deleted: 2 } })).toBe('修改 1 / 新增 0 / 删除 2')
  })
})
