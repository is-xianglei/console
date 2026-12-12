import { describe, expect, it } from 'vitest'
import { cardinalityLabel, normalizeType, typeLabel, typesCompatible } from './mapping-types'

describe('normalizeType', () => {
  it('把各家的类型词表收敛到同一组', () => {
    expect(normalizeType('VARCHAR(64)')).toBe('string')
    expect(normalizeType('integer')).toBe('number')
    expect(normalizeType('float')).toBe('number')
    expect(normalizeType('timestamp')).toBe('datetime')
    expect(normalizeType('bool')).toBe('boolean')
    expect(normalizeType('list')).toBe('array')
    expect(normalizeType('object')).toBe('json')
  })

  it('空值与未知类型有兜底', () => {
    expect(normalizeType(undefined)).toBe('string')
    expect(normalizeType(null)).toBe('string')
    expect(normalizeType('reference')).toBe('reference')
  })
})

describe('typesCompatible', () => {
  it('同族类型可连', () => {
    expect(typesCompatible('string', 'string')).toBe(true)
    expect(typesCompatible('integer', 'number')).toBe(true)
    expect(typesCompatible('timestamp', 'datetime')).toBe(true)
  })

  it('json 可以落到 array 属性上', () => {
    expect(typesCompatible('json', 'array')).toBe(true)
    expect(typesCompatible('array', 'json')).toBe(false)
  })

  it('跨族不兼容', () => {
    expect(typesCompatible('string', 'number')).toBe(false)
    expect(typesCompatible('boolean', 'datetime')).toBe(false)
  })
})

describe('typeLabel', () => {
  it('输出中文类型名', () => {
    expect(typeLabel('integer')).toBe('数字')
    expect(typeLabel('timestamp')).toBe('时间')
    expect(typeLabel(undefined)).toBe('文本')
    expect(typeLabel('reference')).toBe('reference')
  })
})

describe('cardinalityLabel', () => {
  it('关系节点「实体关系 · 基数」用简写，不认识的原样显示', () => {
    expect(cardinalityLabel('one-to-many')).toBe('1:N')
    expect(cardinalityLabel('many-to-many')).toBe('N:N')
    expect(cardinalityLabel('custom')).toBe('custom')
    expect(cardinalityLabel(undefined)).toBe('')
  })
})
