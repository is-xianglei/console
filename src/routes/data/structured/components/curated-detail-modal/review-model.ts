// 成品数据集审核详情的纯逻辑：列顺序、更新行的变更列、修正记录的合并与撤销、可编辑条件、分页与提示文案。

import type {
  DatasetSchemaColumn,
  MappingDispatch,
  ReviewDelta,
  ReviewDeltaUpdate,
  ReviewDiff,
  ReviewDiffView,
  ReviewRowEdit,
} from '@/interfaces/data-integration/model'
import { toCellText } from '../../field-contract'
import { isPendingReview } from '../../lake-model'

export type ReviewView = 'changes' | 'previous' | 'current'
export type DataRow = Record<string, unknown>
export type SchemaMap = Readonly<Record<string, DatasetSchemaColumn>>

export const REVIEW_PAGE_SIZES = [20, 50, 100, 200, 500, 1000]
export const REVIEW_DEFAULT_PAGE_SIZE = 50

/** 有未保存修改时被锁定的操作统一用这句提示。 */
export const UNSAVED_LOCK_TITLE = '请先保存或还原当前修改'

/** 待审核先看审核影响，已决定的只有一张全量表。 */
export function initialView(status: string): ReviewView {
  return isPendingReview(status) ? 'changes' : 'current'
}

/** 列顺序：主键列 → 字段接口里的列 → 各行出现过的其余键，去重。 */
export function reviewColumns(rows: readonly DataRow[], pkCols: readonly string[], schema: SchemaMap): string[] {
  const columns: string[] = []
  const seen = new Set<string>()
  const add = (column: string) => {
    if (seen.has(column)) return
    seen.add(column)
    columns.push(column)
  }
  pkCols.forEach(add)
  Object.keys(schema).forEach(add)
  rows.forEach((row) => Object.keys(row).forEach(add))
  return columns
}

/** 列名：有中文名且与字段标识不同时写「中文名（标识）」，否则只写标识。 */
export function columnDisplayText(name: string, meta: Pick<DatasetSchemaColumn, 'display_name'> | undefined): string {
  const displayName = meta?.display_name?.trim()
  return displayName && displayName !== name ? `${displayName}（${name}）` : name
}

/** 字段类型为整数或小数时，输入框给数字键盘（前端不做类型校验，交给后端）。 */
export function inputModeOf(meta: Pick<DatasetSchemaColumn, 'type'> | undefined): 'decimal' | undefined {
  return meta?.type === 'integer' || meta?.type === 'float' ? 'decimal' : undefined
}

/** 比较用的单元格值：区分「缺少该键」和「值为空」。 */
function comparable(row: DataRow, column: string): string {
  if (!Object.prototype.hasOwnProperty.call(row, column)) return 'missing:'
  const value = row[column]
  return `present:${value === undefined ? 'undefined' : toCellText(value)}`
}

/** 一条更新里前后值不同的列，按列顺序。 */
export function changedColumns(update: ReviewDeltaUpdate, columns: readonly string[]): string[] {
  return columns.filter((column) => comparable(update.before, column) !== comparable(update.after, column))
}

/** 新增 + 更新 + 删除。 */
export function changeTotal(delta: Pick<ReviewDelta, 'added_count' | 'updated_count' | 'deleted_count'>): number {
  return delta.added_count + delta.updated_count + delta.deleted_count
}

/** 摘要行的版本：没有上一已批准版本时全部为新增。 */
export function deltaVersionText(previousNo: number | null, currentNo: number | null): string {
  return previousNo == null ? '首个版本（全部为新增）' : `v${previousNo} → v${currentNo ?? '—'}`
}

export function truncatedNotice(delta: Pick<ReviewDelta, 'added_count' | 'updated_count' | 'deleted_count'>): string {
  return `本次变化超过接口单次明细上限，当前已完整展示接口返回的明细，但并非全部 ${changeTotal(delta)} 行。为避免误判，请结合“上一已批准版本全量 / 本次接受后全量”核对；后端需要提供变化明细分页后才能可靠展示全部记录。`
}

export interface ViewTab {
  value: ReviewView
  label: string
  /** 视图后缀数字；没有数据时为 null。 */
  count: number | null
}

/** 待审核的三个视图：审核影响的数字是三类变化之和，另两个是全量行数。 */
export function viewTabs(diff: Pick<ReviewDiff, 'delta' | 'previous' | 'current'> | null): ViewTab[] {
  return [
    { value: 'changes', label: '审核影响', count: diff?.delta ? changeTotal(diff.delta) : null },
    { value: 'previous', label: '上一已批准版本全量', count: diff?.previous?.total ?? null },
    { value: 'current', label: '本次接受后全量', count: diff?.current?.total ?? null },
  ]
}

/**
 * 本次全量可编辑：待审核、没过期、审核仍待决定、有主键，且 current_row_pks 与当前页行逐行对齐。
 */
export function canEditCurrentRows(status: string, diff: Pick<ReviewDiff, 'pk' | 'current_row_pks' | 'current' | 'review'> | null): boolean {
  if (!isPendingReview(status) || !diff) return false
  if (diff.review?.stale) return false
  if (diff.review && diff.review.status !== 'pending') return false
  if (!diff.pk?.length) return false
  return (diff.current_row_pks?.length ?? -1) === (diff.current?.rows.length ?? 0)
}

/** 修正记录按 (row_pk, field_name) 唯一。 */
export function editKey(rowPk: string, fieldName: string): string {
  return JSON.stringify([rowPk, fieldName])
}

export function editsByCell(edits: readonly ReviewRowEdit[]): Map<string, ReviewRowEdit> {
  return new Map(edits.map((edit) => [editKey(edit.row_pk, edit.field_name), edit]))
}

/**
 * 改一个单元格：old_value 保留第一次修改前的原值，new_value 取输入框的值；改回原值时删掉这条记录。
 * 没有「还原」按钮，撤销只能手动改回原值。
 */
export function mergeEdit(edits: readonly ReviewRowEdit[], rowPk: string, fieldName: string, oldValue: string, newValue: string): ReviewRowEdit[] {
  const existing = edits.find((edit) => edit.row_pk === rowPk && edit.field_name === fieldName)
  const baseline = existing?.old_value ?? oldValue
  const rest = edits.filter((edit) => !(edit.row_pk === rowPk && edit.field_name === fieldName))
  return newValue === baseline ? rest : [...rest, { row_pk: rowPk, field_name: fieldName, old_value: baseline, new_value: newValue }]
}

const fmt = (value: number) => value.toLocaleString('zh-CN')

/** 底栏页码：「第 x / y 页 · a–b / N 行」，数字带千分位，N 为 0 时中间段写 0。 */
export function reviewPageText(view: Pick<ReviewDiffView, 'offset' | 'rows' | 'total'> | null | undefined, fallbackOffset: number, pageSize: number): string {
  const total = view?.total ?? 0
  const offset = view?.offset ?? fallbackOffset
  const end = view ? Math.min(offset + view.rows.length, total) : 0
  const current = total ? Math.floor(offset / pageSize) + 1 : 1
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return `第 ${current} / ${pages} 页 · ${total ? `${fmt(offset + 1)}–${fmt(end)}` : 0} / ${fmt(total)} 行`
}

/** 头部「v3 · 1,234 行」。 */
export function versionSummary(versionNo: number | null | undefined, totalRows: number): string {
  return `v${versionNo ?? '—'} · ${fmt(totalRows)} 行`
}

export function staleDescription(currentNo: number | null | undefined, latestNo: number | null | undefined): string {
  return `当前面板审阅的是 v${currentNo ?? '—'}，数据集最新版本为 v${latestNo ?? '—'}。为避免用旧快照批准新数据，请切换后重新核对变化。`
}

export const SNAPSHOT_CHANGED = '数据集刚刚产生了新版本，当前页面不是最新快照。请关闭本面板并重新打开后再审核。'

/** 保存前不满足可编辑条件时的提示。 */
export function saveBlockedText(stale: boolean): string {
  return stale ? '该审核对应旧版本，不能保存修改。请切换到最新版本后重新编辑。' : '当前审核状态不允许保存行级修改。'
}

/** 通过 / 拒绝前的检查：有未保存修改或已过期时返回提示，可以继续时为空串。 */
export function decisionBlockedText(decision: 'approve' | 'reject', input: { dirty: boolean; stale: boolean }): string {
  if (input.dirty) {
    return decision === 'approve'
      ? '还有未保存的行级修改。请先保存修改并核对刷新后的结果，再通过审核。'
      : '还有未保存的行级修改。请先保存或还原修改，再拒绝本次数据。'
  }
  if (input.stale) {
    return decision === 'approve'
      ? '该审核仅对应旧版本，不能批准最新数据。请先切换并审阅最新版本。'
      : '该审核仅对应旧版本，不能拒绝最新数据。请先切换并审阅最新版本。'
  }
  return ''
}

/** 通过 / 拒绝按钮的悬停提示。 */
export function decisionTitle(decision: 'approve' | 'reject', input: { dirty: boolean; stale: boolean }): string {
  if (input.stale) return '审核版本已过期，请先切换到最新版本'
  if (input.dirty) return UNSAVED_LOCK_TITLE
  return decision === 'approve' ? '通过当前审核版本' : '拒绝当前审核版本'
}

/** 批准后自动灌入本体的结果提示；没有该字段或其他状态时不提示。 */
export function mappingDispatchMessage(dispatch: MappingDispatch | null | undefined): { type: 'success' | 'error'; text: string } | null {
  if (dispatch?.status === 'failed') return { type: 'error', text: dispatch.error || '数据已批准，但自动灌入本体失败，请检查映射任务。' }
  if (dispatch?.status === 'queued') return { type: 'success', text: '审核已通过；自动灌入已进入可靠队列，失败时会自动重试。' }
  if (dispatch?.status === 'success') return { type: 'success', text: '审核已通过，自动灌入本体已完成。' }
  return null
}

export function editsSavedText(saved: number): string {
  return `已保存 ${saved} 处审核修改；批准后才会进入正式数据消费。`
}

export function exportedText(total: number): string {
  return `已导出当前已审核版本的全部 ${fmt(total)} 行数据`
}
