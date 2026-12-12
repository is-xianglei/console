// 人工数据集公开分享页的纯逻辑：表头、提交前校验（规则与后端一致）、请求体、审批进度文案。

import type { RowEditPayload } from '@/interfaces/data-integration/api'
import type { PublicManualDataset, ShareChange } from '@/interfaces/data-integration/model'
import type { CellMap, EditableRow } from '../structured/components/dataset-editor-modal/editor-model'

export const PUBLIC_PAGE_SIZES = [20, 50, 100, 200, 500]
export const PUBLIC_DEFAULT_PAGE_SIZE = 50

type DatasetBody = PublicManualDataset['dataset']

/** 列标签：中文名与标识不同时写「中文名（标识）」。 */
export function publicColumnLabel(dataset: Pick<DatasetBody, 'column_meta'>, column: string): string {
  const displayName = dataset.column_meta?.[column]?.display_name?.trim()
  return displayName && displayName !== column ? `${displayName}（${column}）` : column
}

/** 主键列或声明为不可空的列必填（主键列也显示「非空」，和维护弹窗不同）。 */
export function isPublicNonNull(dataset: Pick<DatasetBody, 'column_meta'>, pkCols: readonly string[], column: string): boolean {
  return pkCols.includes(column) || dataset.column_meta?.[column]?.nullable === false
}

const BOOLEAN_TEXTS = new Set(['true', 'false', 'yes', 'no', '1', '0'])
const TIMESTAMP_PATTERNS = [/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/, /^\d{1,2}[-/]\d{1,2}[-/]\d{4}/, /^\d{8}$/]

/**
 * 单个值的类型校验（先去首尾空格，空串不校验）。规则与后端取值校验一致：整数允许千分位，布尔认 true/false、yes/no、1/0，
 * 时间按日期前缀匹配。参考公开页用的是另一套规则，会放行后端拒绝的值，按参考缺陷修掉；文案保留参考的句式。
 */
export function validatePublicValue(label: string, type: string, value: string): string | null {
  const text = value.trim()
  if (text === '') return null
  if (type === 'integer' && !/^[+-]?[\d,]+$/.test(text)) return `「${label}」必须是整数`
  if (type === 'float' && !Number.isFinite(Number(text.replaceAll(',', '')))) return `「${label}」必须是数字`
  if (type === 'boolean' && !BOOLEAN_TEXTS.has(text.toLowerCase())) return `「${label}」必须是布尔值（true/false、yes/no 或 1/0）`
  if (type === 'timestamp' && !TIMESTAMP_PATTERNS.some((pattern) => pattern.test(text))) return `「${label}」必须是合法日期时间`
  if (type === 'json') {
    try {
      JSON.parse(text)
    } catch {
      return `「${label}」必须是合法 JSON`
    }
  }
  return null
}

/** 提交前校验：本页未删除的行加全部新增行，逐列检查必填与类型，再查本页主键组合重复；只返回第一个错误。 */
export function validatePublicEdits(dataset: Pick<DatasetBody, 'column_meta' | 'column_types'>, columns: readonly string[], pkCols: readonly string[], rows: readonly EditableRow[], inserts: readonly CellMap[]): string | null {
  const active = [...rows.filter((row) => !row.deleted).map((row) => row.cur), ...inserts]
  for (const row of active) {
    for (const column of columns) {
      const label = publicColumnLabel(dataset, column)
      if (isPublicNonNull(dataset, pkCols, column) && !String(row[column] ?? '').trim()) return `「${label}」不能为空`
      const issue = validatePublicValue(label, dataset.column_types?.[column] || 'string', row[column] ?? '')
      if (issue) return issue
    }
  }
  if (pkCols.length) {
    const keys = active.map((row) => pkCols.map((column) => String(row[column] ?? '').trim()).join('\u001f'))
    if (new Set(keys).size !== keys.length) return `当前页存在重复主键（${pkCols.join(' + ')}）`
  }
  return null
}

/** 提交内容：修改带改过的列（公开页不排除主键列，照参考），全空的新增行被过滤。 */
export function buildPublicPayload(baseVersionNo: number, columns: readonly string[], pkCols: readonly string[], rows: readonly EditableRow[], inserts: readonly CellMap[]): RowEditPayload {
  const keyOf = (row: CellMap) => Object.fromEntries(pkCols.map((column) => [column, row[column] || '']))
  const changed = (row: EditableRow) => columns.filter((column) => row.cur[column] !== row.orig[column])
  return {
    base_version_no: baseVersionNo,
    updates: rows
      .filter((row) => !row.deleted && changed(row).length > 0)
      .map((row) => ({ key: keyOf(row.orig), values: Object.fromEntries(changed(row).map((column) => [column, row.cur[column]])) })),
    deletes: rows.filter((row) => row.deleted).map((row) => ({ key: keyOf(row.orig) })),
    inserts: inserts.filter((row) => Object.values(row).some(Boolean)).map((values) => ({ values: { ...values } })),
  }
}

export function isPublicDirty(columns: readonly string[], rows: readonly EditableRow[], inserts: readonly CellMap[]): boolean {
  return inserts.length > 0 || rows.some((row) => row.deleted || columns.some((column) => row.cur[column] !== row.orig[column]))
}

/** 底栏范围：「a–b / N 行」，N 为 0 时「0 / 0 行」。 */
export function publicRangeText(offset: number, shownRows: number, totalRows: number): string {
  const end = Math.min(offset + shownRows, totalRows)
  return `${totalRows === 0 ? '0' : `${offset + 1}–${end}`} / ${totalRows} 行`
}

/** 审批进度的状态文字。 */
export function publicChangeStatusText(change: Pick<ShareChange, 'status' | 'applied_version_no'>): string {
  if (change.status === 'pending') return '等待平台审批'
  if (change.status === 'approved') return `已批准${change.applied_version_no ? `，生效为 v${change.applied_version_no}` : ''}`
  return '已驳回'
}

/** 审批进度的摘要：「修改 u / 新增 i / 删除 d」。 */
export function publicChangeSummaryText(change: Pick<ShareChange, 'summary'>): string {
  const summary = change.summary ?? {}
  return `修改 ${summary.updated || 0} / 新增 ${summary.inserted || 0} / 删除 ${summary.deleted || 0}`
}
