// 试运行输出展示的共用规则：单元格序列化与 n8n 骨架回显识别。
// 试运行弹窗、编辑向导的样本表与分页表渲染同一份数据，必须走同一套序列化。

import { toCellText } from '../structured/field-contract'

/** 单元格文本：null / undefined 为空串，对象与数组转 JSON（失败时 String），其余 String。 */
export const displayCellValue: (value: unknown) => string = toCellText

/** 表格里空值显示斜体「null」；试运行弹窗不做这个区分（照参考）。 */
export function isNullCell(value: unknown): boolean {
  return value === null || value === undefined
}

/** 未编排的 n8n 骨架工作流，试运行输出恰好是 webhook 收到的请求本身。 */
export const WEBHOOK_ECHO_COLUMNS: readonly string[] = ['headers', 'params', 'query', 'body', 'webhookUrl', 'executionMode']

/** 列集合与回显列完全相同（数量相等、逐一存在，顺序不限）才算；多一列少一列都不算。 */
export function isWebhookEchoColumns(columns: readonly string[]): boolean {
  if (columns.length !== WEBHOOK_ECHO_COLUMNS.length) return false
  const present = new Set(columns)
  return WEBHOOK_ECHO_COLUMNS.every((column) => present.has(column))
}
