// 在线新建表格弹窗的纯逻辑：文件挑选、字段草稿、校验、请求体、导入进度。

import type { CreateTablePayload } from '@/interfaces/data-integration/api'
import type { DatasetFieldType, DatasetImportJob, DatasetImportStatus } from '@/interfaces/data-integration/model'
import { FIELD_KEY_PATTERN, normalizeFieldType, toCellText } from '../../field-contract'

/** 一列字段的编辑草稿。文件模式下 sourceKey 是原始表头，空表模式下为空。 */
export interface ColumnDraft {
  id: string
  sourceKey: string
  /** 字段标识。 */
  name: string
  /** 中文名。 */
  displayName: string
  type: DatasetFieldType
  pk: boolean
  nullable: boolean
}

export const ACCEPTED_IMPORT_EXTENSIONS = ['csv', 'xlsx', 'xls'] as const
export const IMPORT_FILE_ACCEPT = '.csv,.xlsx,.xls'
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024
export const PREVIEW_PAGE_SIZES = [20, 50, 100, 200]
/** 轮询间隔。 */
export const IMPORT_POLL_MS = 1200

let columnSeed = 0
export function createColumnId(): string {
  columnSeed += 1
  return globalThis.crypto?.randomUUID?.() ?? `column-${Date.now()}-${columnSeed}`
}

/** 空表模式的新列：文本、可空、非主键。 */
export function emptyColumn(id = createColumnId()): ColumnDraft {
  return { id, sourceKey: '', name: '', displayName: '', type: 'string', pk: false, nullable: true }
}

export function fileExtension(name: string): string {
  const index = name.lastIndexOf('.')
  return index < 0 ? '' : name.slice(index + 1).toLowerCase()
}

export function withoutExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

/** 小于 1024 显示 B，小于 1MB 显示 KB，否则 MB。 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export interface PickedFile<T> {
  file: T | null
  error: string
  /** 一次选了多个文件时的提示；上传成功后才显示。 */
  ignoredNotice: string
}

/** 只保留第一个 csv/xlsx/xls；超过 200MB 报错。 */
export function pickImportFile<T extends { name: string; size: number }>(incoming: readonly T[]): PickedFile<T> {
  const accepted = incoming.filter((file) => (ACCEPTED_IMPORT_EXTENSIONS as readonly string[]).includes(fileExtension(file.name)))
  if (!accepted.length) return { file: null, error: '仅支持 CSV、XLSX 或 XLS 表格', ignoredNotice: '' }
  const [file] = accepted
  if (file.size > MAX_IMPORT_BYTES) return { file: null, error: '文件超过 200 MB，请压缩或拆分后再上传', ignoredNotice: '' }
  const ignoredNotice = incoming.length > 1
    ? `一次只能保留一个表格，已选用「${file.name}」，其余 ${incoming.length - 1} 个文件已忽略`
    : ''
  return { file, error: '', ignoredNotice }
}

/** 解析完成后按后端识别结果生成字段：中文名取原始表头，字段标识留空让用户填。 */
export function columnsFromJob(job: Pick<DatasetImportJob, 'columns'>, makeId: () => string = createColumnId): ColumnDraft[] {
  return (job.columns ?? []).map((column) => ({
    id: makeId(),
    sourceKey: column.name,
    name: '',
    displayName: column.name,
    type: normalizeFieldType(column.type),
    pk: false,
    nullable: true,
  }))
}

/** 样例行：按列顺序取原始表头对应的值，转成文本。 */
export function sampleRowsFromJob(job: Pick<DatasetImportJob, 'columns' | 'preview_rows'>): string[][] {
  const columns = job.columns ?? []
  return (job.preview_rows ?? []).map((row) => columns.map((column) => toCellText(row[column.name])))
}

/** 有重复的字段标识（去首尾空格后比较，空的不算）。 */
export function duplicateFieldKeys(columns: readonly Pick<ColumnDraft, 'name'>[]): Set<string> {
  const counts = new Map<string, number>()
  for (const column of columns) {
    const key = column.name.trim()
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key))
}

/** 参与提交的列：文件模式全部列；空表模式只算中文名或标识至少填了一个的列。 */
export function configuredColumns(columns: readonly ColumnDraft[], hasFile: boolean): ColumnDraft[] {
  return columns.filter((column) => hasFile || Boolean(column.name.trim() || column.displayName.trim()))
}

export interface CreateTableFormState {
  hasFile: boolean
  blankMode: boolean
  status: DatasetImportStatus | null
  name: string
  columns: readonly ColumnDraft[]
}

/** 点提交时按顺序校验，遇到第一个错误就停；通过时返回空串。 */
export function validateCreateTable(state: CreateTableFormState): string {
  if (!state.hasFile && !state.blankMode) return '请上传一个表格，或选择直接定义空表'
  // failed（提交后校验失败）允许修正字段直接重试；其余非 ready 态仍须等待解析
  if (state.hasFile && state.status !== 'ready' && state.status !== 'failed') return '请等待后端完成表格解析'
  if (!state.name.trim()) return '请填写数据集名称'
  const configured = configuredColumns(state.columns, state.hasFile)
  if (!configured.length) return '至少需要定义一列'
  const seen = new Set<string>()
  for (const [index, column] of configured.entries()) {
    const key = column.name.trim()
    if (!key) return `请为「${column.displayName.trim() || column.sourceKey || `第 ${index + 1} 列`}」填写字段标识`
    if (!FIELD_KEY_PATTERN.test(key)) return `字段标识「${key}」不合法：必须以小写字母开头，且只能包含小写字母、数字和下划线`
    if (seen.has(key)) return `字段标识「${key}」重复`
    seen.add(key)
  }
  return ''
}

/** 提交内容：原始表头缺省为字段标识，中文名缺省为字段标识，主键列不可为空，主键按列顺序用逗号连接。 */
export function buildCreateTablePayload(name: string, columns: readonly ColumnDraft[], hasFile: boolean): CreateTablePayload {
  const configured = configuredColumns(columns, hasFile)
  return {
    name: name.trim(),
    columns: configured.map((column) => ({
      name: column.name.trim(),
      source_key: column.sourceKey.trim() || column.name.trim(),
      display_name: column.displayName.trim() || column.name.trim(),
      type: column.type,
      nullable: column.pk ? false : column.nullable,
    })),
    primary_key: configured.filter((column) => column.pk).map((column) => column.name.trim()).join(','),
  }
}

/** 数据样例的列头：已填标识写「中文名（标识）」，相同时只写标识；未填写「中文名（待填写字段标识）」。 */
export function sampleHeader(column: Pick<ColumnDraft, 'name' | 'displayName' | 'sourceKey'>): string {
  const key = column.name.trim()
  if (key) return column.displayName && column.displayName !== key ? `${column.displayName}（${key}）` : key
  return `${column.displayName || column.sourceKey}（待填写字段标识）`
}

// ============================================================
// 导入进度
// ============================================================

/** 这些状态下每 1200ms 轮询一次。 */
export const POLLING_STATUSES: ReadonlySet<DatasetImportStatus> = new Set(['queued', 'parsing', 'import_queued', 'importing'])

/** 进行中的状态（含本地上传），进度条带脉冲动画。 */
export const ACTIVE_STATUSES: ReadonlySet<DatasetImportStatus> = new Set(['uploading', 'queued', 'parsing', 'import_queued', 'importing'])

export const IMPORT_STATUS_LABELS: Record<DatasetImportStatus, string> = {
  uploading: '正在上传文件',
  queued: '文件上传完成，等待后台解析',
  parsing: '后端正在解析全部数据',
  ready: '表格解析完成',
  import_queued: '等待后台创建数据集',
  importing: '正在校验并保存数据集',
  completed: '数据集创建完成',
  failed: '处理失败',
}

/** 后端没给 progress 时的默认进度。 */
export const IMPORT_STATUS_PROGRESS: Partial<Record<DatasetImportStatus, number>> = {
  uploading: 0,
  queued: 5,
  parsing: 35,
  ready: 100,
  import_queued: 5,
  importing: 40,
  completed: 100,
}

/** 服务端进度：优先 job.progress，其次按状态取默认值，限制在 0～100。 */
export function serverProgressOf(job: Pick<DatasetImportJob, 'status' | 'progress'>): number {
  const value = job.progress ?? IMPORT_STATUS_PROGRESS[job.status] ?? 0
  return Math.max(0, Math.min(100, value))
}

export type ProgressMode = 'inspection' | 'import'

/** 进度条宽度：上传 = 上传百分比×0.45；解析 = 45 + 服务端进度×0.55；导入 = 服务端进度。 */
export function importProgressPercent(status: DatasetImportStatus | null, mode: ProgressMode, uploadPercent: number, serverPercent: number): number {
  if (status === 'uploading') return Math.round(uploadPercent * 0.45)
  if (mode === 'inspection') return Math.min(100, Math.round(45 + serverPercent * 0.55))
  return serverPercent
}

/** 进度条实际宽度：至少 2%，失败时满格。 */
export function progressBarWidth(status: DatasetImportStatus | null, percent: number): number {
  return Math.max(status === 'failed' ? 100 : 2, percent)
}

/** 进度文字：上传阶段带百分比；其余优先后端 phase，其次按状态的默认文案。 */
export function importProgressLabel(status: DatasetImportStatus | null, phase: string, uploadPercent: number): string {
  if (status === 'uploading') return `正在上传文件 ${uploadPercent}%`
  return phase || (status ? IMPORT_STATUS_LABELS[status] : '') || '等待处理'
}

/** 失败文案：取 job.error，没有时为「表格解析失败」；导入阶段失败追加可直接重提的说明。 */
export function importFailureText(job: Pick<DatasetImportJob, 'error'>, mode: ProgressMode): string {
  const message = job.error || '表格解析失败'
  return mode === 'import' ? `${message}（修正字段设置后可直接重新导入，无需重新上传文件）` : message
}

/** 解析完成的提示。 */
export function readyNotice(job: Pick<DatasetImportJob, 'sheet_name' | 'rowcount'>): string {
  return `后端已解析第一个工作表「${job.sheet_name || '第一个工作表'}」，共 ${job.rowcount ?? 0} 行`
}

/** 已选文件的元信息：大小，解析出工作表后追加工作表、列数、行数。 */
export function fileMetaText(size: number, sheetName: string, columnCount: number, rowCount: number): string {
  return sheetName
    ? `${formatBytes(size)} · 工作表「${sheetName}」 · ${columnCount} 列 · ${rowCount} 行`
    : `${formatBytes(size)} · 正在等待后端解析`
}
