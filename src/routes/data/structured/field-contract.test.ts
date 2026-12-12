import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http'
import { FIELD_KEY_PATTERN, errorText, fieldTypeLabel, isAbortError, normalizeFieldType, splitPrimaryKey, toCellText } from './field-contract'

describe('字段契约小工具', () => {
  it('类型中文名与规整', () => {
    expect(fieldTypeLabel('timestamp')).toBe('时间')
    expect(fieldTypeLabel('decimal')).toBe('decimal')
    expect(normalizeFieldType('json')).toBe('json')
    expect(normalizeFieldType('date')).toBe('string')
  })

  it('字段标识、主键拆分与单元格文本', () => {
    expect(FIELD_KEY_PATTERN.test('device_name2')).toBe(true)
    expect(FIELD_KEY_PATTERN.test('_id')).toBe(false)
    expect(splitPrimaryKey(' a, ,b ')).toEqual(['a', 'b'])
    expect(splitPrimaryKey(null)).toEqual([])
    expect([toCellText(null), toCellText(3), toCellText({ a: [1] })]).toEqual(['', '3', '{"a":[1]}'])
  })

  it('错误文案取后端 message，兜底文案；中止不算失败', () => {
    expect(errorText(new ApiError('主键重复', 'validation_failed', 422), '失败')).toBe('主键重复')
    expect(errorText('oops', '失败')).toBe('失败')
    expect(isAbortError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(true)
    expect(isAbortError(new Error('x'))).toBe(false)
  })
})
