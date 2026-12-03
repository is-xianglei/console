// 维护数据弹窗的纯逻辑：可编辑行、逐格校验、请求体组装、列宽、分页文案。

import type { RowEditPayload } from '@/interfaces/data-integration/api'
import type { DatasetSchemaColumn, RowEditResult } from '@/interfaces/data-integration/model'
import { toCellText } from '../../field-contract'

export type CellMap = Record<string, string>

/** 现有行：orig 是加载时的值，cur 是当前编辑值；删除只打标记。 */
export interface EditableRow {
  orig: CellMap
  cur: CellMap
  deleted: boolean
}

export const EDITOR_PAGE_SIZES = [20, 50, 100, 200, 500, 1000]
export const EDITOR_DEFAULT_PAGE_SIZE = 50

/** 校验与列头需要的字段信息（schema 接口的一列）。 */
export type ColumnMeta = Pick<DatasetSchemaColumn, 'name' | 'display_name' | 'type' | 'nullable' | 'is_primary_key' | 'sample_values'>

/** 预览接口的行转成可编辑行，单元格一律转文本。 */
export function toEditableRows(rows: readonly Record<string, unknown>[], columns: readonly string[]): EditableRow[] {
  return rows.map((raw) => {
    const values: CellMap = {}
    for (const column of columns) values[column] = toCellText(raw[column])
    return { orig: { ...values }, cur: { ...values }, deleted: false }
  })
}

/** 新增行：每列空串。 */
export function blankInsert(columns: readonly string[]): CellMap {
  return Object.fromEntries(columns.map((column) => [column, '']))
}

/** 列标签：中文名与标识不同时写「中文名（标识）」，否则只写标识。 */
export function columnLabel(meta: Pick<ColumnMeta, 'display_name'> | undefined, identifier: string): string {
  const displayName = meta?.display_name?.trim()
  return displayName && displayName !== identifier ? `${displayName}（${identifier}）` : identifier
}

/** 显示宽度：中日韩等宽字符按 2 算。 */
export function displayWidth(text: string): number {
  return Array.from(text).reduce((width, char) => width + ((char.codePointAt(0) ?? 0) > 0xff ? 2 : 1), 0)
}

/** 列最小宽度（ch）：表头和本页各单元格里最长的显示宽度 + 4，限制在 14～36。 */
export function columnMinWidth(values: readonly string[]): number {
  return Math.min(36, Math.max(14, ...values.map((value) => displayWidth(value) + 4)))
}

/** json 列的结构：按样本值判断要数组还是对象，判断不出时为 null。 */
export function jsonShape(meta: Pick<ColumnMeta, 'sample_values'> | undefined): 'array' | 'object' | null {
  for (const sample of meta?.sample_values ?? []) {
    if (Array.isArray(sample)) return 'array'
    if (sample && typeof sample === 'object') return 'object'
    if (typeof sample !== 'string' || !sample.trim()) continue
    try {
      const parsed: unknown = JSON.parse(sample)
      if (Array.isArray(parsed)) return 'array'
      if (parsed && typeof parsed === 'object') return 'object'
    } catch {
      // 样本只用于判断结构，旧样本异常不影响编辑
    }
  }
  return null
}

const BOOLEAN_TEXTS = new Set(['true', 'false', 'yes', 'no', '1', '0'])

/** 逐格校验（先去首尾空格），规则与后端取值校验一致；通过时返回空串。没有字段信息时不校验。 */
export function validateCellValue(value: string, meta: ColumnMeta | undefined): string {
  if (!meta) return ''
  const text = value.trim()
  if (!meta.nullable && !text) return '此列不允许为空'
  if (!text || meta.type === 'string') return ''
  if (meta.type === 'integer' && !/^[+-]?[\d,]+$/.test(text)) return '请输入整数'
  if (meta.type === 'float' && !Number.isFinite(Number(text.replaceAll(',', '')))) return '请输入数字'
  if (meta.type === 'boolean' && !BOOLEAN_TEXTS.has(text.toLowerCase())) return '请输入 true / false、yes / no 或 1 / 0'
  if (meta.type === 'timestamp' && !(
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(text)
    || /^\d{1,2}[-/]\d{1,2}[-/]\d{4}/.test(text)
    || /^\d{8}$/.test(text)
  )) return '请输入有效日期或时间'
  if (meta.type === 'json') {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return '请输入合法 JSON'
    }
    const shape = jsonShape(meta)
    if (shape === 'array' && !Array.isArray(parsed)) return '此列要求 JSON 数组，例如 ["a", "b"]'
    if (shape === 'object' && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) return '此列要求 JSON 对象，例如 {"key": "value"}'
  }
  return ''
}

/** 新增行的列没有字段信息时按文本处理，可空性看是不是主键列。 */
export function fallbackMeta(column: string, pkCols: readonly string[]): ColumnMeta {
  const isPk = pkCols.includes(column)
  return { name: column, display_name: column, type: 'string', nullable: !isPk, is_primary_key: isPk, sample_values: [] }
}

export const rowErrorKey = (index: number, column: string) => `row:${index}:${column}`
export const insertErrorKey = (index: number, column: string) => `insert:${index}:${column}`

export interface EditValidationInput {
  rows: readonly EditableRow[]
  inserts: readonly CellMap[]
  columns: readonly string[]
  schema: Readonly<Record<string, ColumnMeta>>
  pkCols: readonly string[]
  /** 当前页的 offset，用来算全局行号。 */
  offset: number
}

/**
 * 保存前校验：本页所有未删除的现有行的全部列，加上全部新增行。
 * 返回每格的错误，以及第一个错误的完整文案（「第 N 行的「列」…」或「新增行 N 的「列」…」）。
 */
export function validateEdits(input: EditValidationInput): { problems: Record<string, string>; first: string } {
  const problems: Record<string, string> = {}
  let first = ''
  const record = (key: string, message: string, line: string, column: string) => {
    problems[key] = message
    if (!first) first = `${line}的「${columnLabel(input.schema[column], column)}」${message}`
  }
  input.rows.forEach((row, index) => {
    if (row.deleted) return
    for (const column of input.columns) {
      const message = validateCellValue(row.cur[column] ?? '', input.schema[column])
      if (message) record(rowErrorKey(index, column), message, `第 ${input.offset + index + 1} 行`, column)
    }
  })
  input.inserts.forEach((row, index) => {
    for (const column of input.columns) {
      const message = validateCellValue(row[column] ?? '', input.schema[column] ?? fallbackMeta(column, input.pkCols))
      if (message) record(insertErrorKey(index, column), message, `新增行 ${index + 1}`, column)
    }
  })
  return { problems, first }
}

export interface ChangeSummary {
  updated: number
  inserted: number
  deleted: number
  total: number
}

/** 未保存改动的统计：修改看任一列与原值不同，删除只看标记。 */
export function changeSummary(rows: readonly EditableRow[], inserts: readonly CellMap[], columns: readonly string[]): ChangeSummary {
  const deleted = rows.filter((row) => row.deleted).length
  const updated = rows.filter((row) => !row.deleted && columns.some((column) => row.cur[column] !== row.orig[column])).length
  const inserted = inserts.length
  return { updated, inserted, deleted, total: updated + inserted + deleted }
}

/**
 * 保存的请求体：修改只带改过的非主键列，定位用主键原值；删除只带主键原值；新增带全部列（全空的新增行不过滤，照参考）。
 */
export function buildRowEditPayload(input: {
  rows: readonly EditableRow[]
  inserts: readonly CellMap[]
  columns: readonly string[]
  pkCols: readonly string[]
  baseVersionNo: number
}): RowEditPayload {
  const keyOf = (original: CellMap) => Object.fromEntries(input.pkCols.map((column) => [column, original[column] ?? '']))
  const changedColumns = (row: EditableRow) => input.columns.filter((column) => !input.pkCols.includes(column) && row.cur[column] !== row.orig[column])
  const updates = input.rows
    .filter((row) => !row.deleted && changedColumns(row).length > 0)
    .map((row) => ({ key: keyOf(row.orig), values: Object.fromEntries(changedColumns(row).map((column) => [column, row.cur[column]])) }))
  return {
    base_version_no: input.baseVersionNo,
    updates,
    deletes: input.rows.filter((row) => row.deleted).map((row) => ({ key: keyOf(row.orig) })),
    inserts: input.inserts.map((values) => ({ values: { ...values } })),
  }
}

export function hasRowOperations(payload: RowEditPayload): boolean {
  return payload.updates.length > 0 || payload.deletes.length > 0 || payload.inserts.length > 0
}

export function saveSuccessText(result: Pick<RowEditResult, 'version_no' | 'updated' | 'inserted' | 'deleted'>): string {
  return `已保存为 v${result.version_no}：修改 ${result.updated} 行，新增 ${result.inserted} 行，删除 ${result.deleted} 行`
}

/** 保存后重新加载的 offset：min(当前 offset, 新的最后一页 offset)。 */
export function reloadOffsetAfterSave(offset: number, rowcount: number, pageSize: number): number {
  const lastPageOffset = rowcount > 0 ? Math.floor((rowcount - 1) / pageSize) * pageSize : 0
  return Math.min(offset, lastPageOffset)
}

/** 底栏页码：「第 x / y 页 · a–b / N 行」，N 为 0 时中间段写 0。 */
export function editorPageText(offset: number, shownRows: number, totalRows: number, pageSize: number): string {
  const current = totalRows ? Math.floor(offset / pageSize) + 1 : 1
  const pages = Math.max(1, Math.ceil(totalRows / pageSize))
  const end = Math.min(offset + shownRows, totalRows)
  return `第 ${current} / ${pages} 页 · ${totalRows ? `${offset + 1}–${end}` : 0} / ${totalRows} 行`
}

/** 主键声明条：按点选顺序切换。 */
export function togglePkDraft(draft: readonly string[], column: string): string[] {
  return draft.includes(column) ? draft.filter((item) => item !== column) : [...draft, column]
}
