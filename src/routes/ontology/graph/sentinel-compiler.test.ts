import { describe, expect, it } from 'vitest'
import {
  coerceSentinelConstant,
  compileSentinelCondition,
  compileSentinelConditionRow,
  isInvalidNumericConstant,
  parseSentinelPropertyTemplate,
  sentinelConstantText,
  sentinelOperatorsForType,
  sentinelEventProperty,
  sentinelParameterMode,
  sentinelParameterOptions,
  sentinelPropertyTemplate,
} from './sentinel-compiler'

describe('compileSentinelConditionRow', () => {
  it('属性比较固定值：数字、布尔原样，字符串加引号，属性用下标', () => {
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'amount', op: '>', right_kind: 'value', right_value: '1000' })).toBe('a["amount"] > 1000')
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'delta', op: '<=', right_kind: 'value', right_value: '-2.5' })).toBe('a["delta"] <= -2.5')
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'active', op: '==', right_kind: 'value', right_value: 'true' })).toBe('a["active"] == true')
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: '状态', op: '!=', right_kind: 'value', right_value: '已提交' })).toBe('a["状态"] != "已提交"')
  })

  it('存量数值型右值也能编译', () => {
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'x', op: '>=', right_kind: 'value', right_value: 3 })).toBe('a["x"] >= 3')
  })

  it('后端字符串不支持转义：含双引号改用单引号，两种都有时视为不完整', () => {
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'name', op: '==', right_kind: 'value', right_value: 'say "hi"' })).toBe(`a["name"] == 'say "hi"'`)
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'name', op: '==', right_kind: 'value', right_value: `it's "x"` })).toBeNull()
  })

  it('包含编译成 contains() 函数，后端没有 in 运算符', () => {
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'tags', op: 'contains', right_kind: 'value', right_value: 'vip' })).toBe('contains(a["tags"], "vip")')
  })

  it('对比另一个对象的属性', () => {
    expect(
      compileSentinelConditionRow({ left_alias: 'a', left_prop: 'amount', op: '>', right_kind: 'property', right_alias: 'b', right_prop: 'credit_limit' }),
    ).toBe('a["amount"] > b["credit_limit"]')
  })

  it('不完整的行返回 null', () => {
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: '', op: '>', right_kind: 'value', right_value: '1' })).toBeNull()
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'x', op: '>', right_kind: 'value', right_value: '  ' })).toBeNull()
    expect(compileSentinelConditionRow({ left_alias: 'a', left_prop: 'x', op: '>', right_kind: 'property', right_alias: 'b' })).toBeNull()
  })
})

describe('compileSentinelCondition', () => {
  it('按全部 / 任一用 and / or 连接，跳过不完整的行', () => {
    const rows = [
      { left_alias: 'a', left_prop: 'amount', op: '>' as const, right_kind: 'value' as const, right_value: '1000' },
      { left_alias: 'a', left_prop: '', op: '>' as const, right_kind: 'value' as const, right_value: '1' },
      { left_alias: 'a', left_prop: 'status', op: '==' as const, right_kind: 'value' as const, right_value: 'submitted' },
    ]
    expect(compileSentinelCondition(rows, 'and')).toBe('a["amount"] > 1000 and a["status"] == "submitted"')
    expect(compileSentinelCondition(rows, 'or')).toBe('a["amount"] > 1000 or a["status"] == "submitted"')
    expect(compileSentinelCondition([], 'and')).toBe('')
  })
})

describe('sentinelOperatorsForType', () => {
  it('按属性类型给运算符', () => {
    expect(sentinelOperatorsForType('number')).toEqual(['>', '>=', '<', '<=', '==', '!='])
    expect(sentinelOperatorsForType('datetime')).toEqual(['>', '>=', '<', '<=', '==', '!='])
    expect(sentinelOperatorsForType('boolean')).toEqual(['==', '!='])
    expect(sentinelOperatorsForType('string')).toEqual(['==', '!=', 'contains'])
    expect(sentinelOperatorsForType(undefined)).toEqual(['==', '!=', '>', '>=', '<', '<='])
  })
})

describe('参数绑定', () => {
  it('命中对象属性写成整串模板，标识符用点号，其余用下标', () => {
    expect(sentinelPropertyTemplate('a', 'amount')).toBe('{{a.amount}}')
    expect(sentinelPropertyTemplate('b', '金额')).toBe('{{b["金额"]}}')
    expect(parseSentinelPropertyTemplate('{{ a.amount }}')).toEqual({ alias: 'a', property: 'amount' })
    expect(parseSentinelPropertyTemplate('{{b["金额"]}}')).toEqual({ alias: 'b', property: '金额' })
    expect(parseSentinelPropertyTemplate("{{b['x y']}}")).toEqual({ alias: 'b', property: 'x y' })
    expect(parseSentinelPropertyTemplate('{{a.amount}} 元')).toBeNull()
  })

  it('按存储值推断来源', () => {
    const aliases = ['a', 'b']
    expect(sentinelParameterMode(undefined, aliases)).toBe('default')
    expect(sentinelParameterMode('{{a.amount}}', aliases)).toBe('property')
    // 照参考 sourceType：对象形式的主对象实例 ID 与事件上下文；没有来源的对象仍是固定值
    expect(sentinelParameterMode({ source_type: 'primary_id' }, aliases)).toBe('primary_id')
    expect(sentinelParameterMode({ sourceType: 'event', property: 'matchKey' }, aliases)).toBe('event')
    expect(sentinelParameterMode({ plain: 1 }, aliases)).toBe('constant')
    expect(sentinelEventProperty({ sourceType: 'event', property: 'matchKey' })).toBe('match_key')
    expect(sentinelEventProperty({ source_type: 'event' })).toBe('edge')
    expect(sentinelParameterMode('{{c.amount}}', aliases)).toBe('template')
    expect(sentinelParameterMode('订单 {{a.code}} 超限', aliases)).toBe('template')
    expect(sentinelParameterMode('alert', aliases)).toBe('constant')
    expect(sentinelParameterMode(3, aliases)).toBe('constant')
    expect(sentinelParameterMode(false, aliases)).toBe('constant')
    expect(sentinelParameterMode(null, aliases)).toBe('constant')
    expect(sentinelParameterMode({ level: 1 }, aliases)).toBe('constant')
  })

  it('固定值按参数类型转换，非法数字保留原文', () => {
    expect(coerceSentinelConstant('12.5', 'number')).toBe(12.5)
    expect(coerceSentinelConstant('', 'number')).toBe('')
    expect(coerceSentinelConstant('1,000', 'number')).toBe('1,000')
    expect(coerceSentinelConstant('true', 'boolean')).toBe(true)
    expect(coerceSentinelConstant('{"a":1}', 'object')).toEqual({ a: 1 })
    expect(coerceSentinelConstant('[1', 'array')).toBe('[1')
    expect(coerceSentinelConstant('2026-01-01', 'date')).toBe('2026-01-01')
    expect(isInvalidNumericConstant('1,000', 'number')).toBe(true)
    expect(isInvalidNumericConstant(1000, 'number')).toBe(false)
    expect(isInvalidNumericConstant('2026-01-01', 'date')).toBe(false)
  })

  it('枚举选项兼容对象与原始值，固定值文本把对象转成 JSON', () => {
    expect(sentinelParameterOptions({ options: [{ label: '高', value: 'high' }, 'low', 3] })).toEqual([
      { label: '高', value: 'high' },
      { label: 'low', value: 'low' },
      { label: '3', value: 3 },
    ])
    expect(sentinelConstantText({ a: 1 })).toBe('{"a":1}')
    expect(sentinelConstantText(undefined)).toBe('')
    expect(sentinelConstantText(12)).toBe('12')
  })
})
