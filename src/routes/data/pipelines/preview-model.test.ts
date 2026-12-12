import { describe, expect, it } from 'vitest'
import { displayCellValue, isNullCell, isWebhookEchoColumns } from './preview-model'

describe('试运行输出展示', () => {
  it('单元格：空值为空串，对象与数组转 JSON，其余转字符串', () => {
    expect(displayCellValue(null)).toBe('')
    expect(displayCellValue(undefined)).toBe('')
    expect(displayCellValue({ a: 1 })).toBe('{"a":1}')
    expect(displayCellValue([1, 'x'])).toBe('[1,"x"]')
    expect(displayCellValue(0)).toBe('0')
    expect(displayCellValue(false)).toBe('false')
    expect(isNullCell(null)).toBe(true)
    expect(isNullCell('')).toBe(false)
  })

  it('webhook 回显：列集合完全相同才算，顺序不限', () => {
    expect(isWebhookEchoColumns(['body', 'headers', 'params', 'query', 'executionMode', 'webhookUrl'])).toBe(true)
    expect(isWebhookEchoColumns(['headers', 'params', 'query', 'body', 'webhookUrl'])).toBe(false)
    expect(isWebhookEchoColumns(['headers', 'params', 'query', 'body', 'webhookUrl', 'executionMode', 'id'])).toBe(false)
    expect(isWebhookEchoColumns(['headers', 'params', 'query', 'body', 'webhookUrl', 'mode'])).toBe(false)
  })
})
