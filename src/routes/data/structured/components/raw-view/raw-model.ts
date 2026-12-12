// 人工数据集列表的纯逻辑：操作结果文案、删除被引用的解析、流水线状态。

import { ApiError } from '@/http'
import type {
  CreateTableResult,
  DatasetMappingRef,
  DatasetPipelineRef,
  UploadVersionResult,
} from '@/interfaces/data-integration/model'

export const RAW_PAGE_SIZES = [10, 20, 50]
export const RAW_DEFAULT_PAGE_SIZE = 10

/** 上传新版本只收表格与 JSON（参考允许 pdf、docx 等，后端会拒绝，这里修掉）。 */
export const VERSION_FILE_ACCEPT = '.csv,.xlsx,.xls,.json'

export interface Banner {
  type: 'success' | 'error'
  text: string
}

const PIPELINE_STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  editing: '编辑中',
  running: '运行中',
  failed: '失败',
  published: '已发布',
}

export function pipelineStatusText(status: string): string {
  return PIPELINE_STATUS_LABEL[status] ?? status
}

/** 「「名称」已更新至 vN（R 行）。注意，新增列：a、b；缺失列：c」：行数和列变化只在有时出现。 */
export function uploadVersionText(result: Pick<UploadVersionResult, 'dataset_name' | 'version_no' | 'rowcount' | 'columns_added' | 'columns_removed'>): string {
  const changes = [
    ...(result.columns_added?.length ? [`新增列：${result.columns_added.join('、')}`] : []),
    ...(result.columns_removed?.length ? [`缺失列：${result.columns_removed.join('、')}`] : []),
  ].join('；')
  const rows = result.rowcount != null ? `（${result.rowcount} 行）` : ''
  return `「${result.dataset_name}」已更新至 v${result.version_no}${rows}${changes ? `。注意，${changes}` : ''}`
}

/** 建表成功：导入文件写行数与版本；空表提示可逐行录入，没声明主键时补一句只能新增。 */
export function createdText(result: Pick<CreateTableResult, 'name' | 'rowcount' | 'version_no' | 'primary_key' | 'source'>): string {
  if (result.source === 'upload') return `「${result.name}」已导入并创建，共 ${result.rowcount} 行，当前版本 v${result.version_no}`
  return `「${result.name}」已创建。空表已就绪，现在可以逐行录入${result.primary_key ? '' : '（暂未声明主键，仅能新增行）'}`
}

export interface DeleteBlocked {
  consumers: DatasetPipelineRef[]
  mappings: DatasetMappingRef[]
}

function arrayOf<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

/** 409 且 error.details 里有流水线或本体映射引用时，返回引用清单；否则为 null。 */
export function deleteBlockedFrom(error: unknown): DeleteBlocked | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null
  const consumers = arrayOf<DatasetPipelineRef>(error.details.consumers)
  const mappings = arrayOf<DatasetMappingRef>(error.details.mappings)
  return consumers.length || mappings.length ? { consumers, mappings } : null
}

/** 删除失败的横幅：后端文案原样显示（403 即「删除数据集需要管理员权限」），旧英文 Admin required 也换成中文。 */
export function deleteFailureText(error: unknown): string {
  const raw = error instanceof Error ? error.message.trim() : ''
  const message = raw === 'Admin required' ? '删除数据集需要管理员权限' : raw || '未知错误'
  return `删除失败：${message}`
}

/** 上传新版本失败的横幅。 */
export function uploadFailureText(error: unknown): string {
  const raw = error instanceof Error ? error.message.trim() : ''
  return `更新失败：${raw || '未知错误'}`
}

/** 被引用清单的每一行：流水线写状态，本体映射写名称。 */
export function blockedLines(blocked: DeleteBlocked): Array<{ key: string; name: string; meta: string }> {
  return [
    ...blocked.consumers.map((item) => ({ key: `p-${item.id}`, name: item.name, meta: `（流水线 · ${pipelineStatusText(item.status)}）` })),
    ...blocked.mappings.map((item, index) => ({ key: `m-${item.mapping_id ?? index}-${index}`, name: item.name || '本体映射', meta: '（本体映射）' })),
  ]
}
