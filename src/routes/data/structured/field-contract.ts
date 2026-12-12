// 人工数据集字段契约的共用常量与小工具：建表弹窗、维护数据弹窗、公开分享页都在用。

import { ApiError } from '@/http'
import type { DatasetFieldType } from '@/interfaces/data-integration/model'

/** 六种字段类型，顺序照参考的下拉。 */
export const FIELD_TYPES: readonly DatasetFieldType[] = ['string', 'integer', 'float', 'boolean', 'timestamp', 'json']

export const FIELD_TYPE_LABELS: Record<DatasetFieldType, string> = {
  string: '文本',
  integer: '整数',
  float: '小数',
  boolean: '布尔',
  timestamp: '时间',
  json: 'JSON',
}

/** 类型的中文名；未知类型原样返回。 */
export function fieldTypeLabel(type: string | null | undefined): string {
  if (!type) return ''
  return FIELD_TYPE_LABELS[type as DatasetFieldType] ?? type
}

/** 后端识别出的类型不在六种里时按文本处理。 */
export function normalizeFieldType(type: string | null | undefined): DatasetFieldType {
  return FIELD_TYPES.includes(type as DatasetFieldType) ? (type as DatasetFieldType) : 'string'
}

/** 字段标识：小写字母开头，只含小写字母、数字和下划线。 */
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]*$/

/** "a, b" → ['a', 'b']：按逗号拆、去空白、去空项。 */
export function splitPrimaryKey(primaryKey: string | null | undefined): string[] {
  return (primaryKey ?? '').split(',').map((item) => item.trim()).filter(Boolean)
}

/** 单元格转文本：空值为空串，对象与数组转 JSON。 */
export function toCellText(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/** 接口错误取后端文案，其余给兜底文案。 */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message.trim() || fallback
  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}

/** 用户主动中止（关闭弹窗取消上传）不算失败。 */
export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}
