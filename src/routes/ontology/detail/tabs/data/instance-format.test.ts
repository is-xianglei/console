import { describe, expect, it } from 'vitest'
import {
  columnDisplayLabel,
  factValueText,
  formatFilterValue,
  formatInstanceDateTime,
  formatMetric,
  formatNumber,
  instanceFactBodyText,
  instanceFactKindLabel,
  instanceFactSourceLabel,
  instanceLabel,
  instanceSourceLabel,
  parseServerTime,
  resolveInstanceValueDisplay,
} from './instance-format'

const pad2 = (value: number) => String(value).padStart(2, '0')
const localText = (date: Date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`

describe('parseServerTime', () => {
  it('没有时区后缀时按 UTC 解析', () => {
    expect(parseServerTime('2026-03-01T08:00:00')?.toISOString()).toBe('2026-03-01T08:00:00.000Z')
  })

  it('保留显式时区', () => {
    expect(parseServerTime('2026-03-01T08:00:00+08:00')?.toISOString()).toBe('2026-03-01T00:00:00.000Z')
    expect(parseServerTime('2026-03-01T08:00:00Z')?.toISOString()).toBe('2026-03-01T08:00:00.000Z')
  })

  it('非法值返回 null', () => {
    expect(parseServerTime('不是时间')).toBeNull()
  })
})

describe('formatInstanceDateTime', () => {
  it('转成本地时区的 YYYY-MM-DD HH:mm:ss', () => {
    const iso = '2026-03-01T08:09:10Z'
    expect(formatInstanceDateTime(iso)).toBe(localText(new Date(iso)))
  })

  it('解析失败时原样返回', () => {
    expect(formatInstanceDateTime('N/A')).toBe('N/A')
  })
})

describe('resolveInstanceValueDisplay', () => {
  it('空值', () => {
    expect(resolveInstanceValueDisplay(null)).toEqual({ kind: 'empty' })
    expect(resolveInstanceValueDisplay(undefined)).toEqual({ kind: 'empty' })
    expect(resolveInstanceValueDisplay('')).toEqual({ kind: 'empty' })
  })

  it('数字加千分位，布尔转中文', () => {
    expect(resolveInstanceValueDisplay(12345.5)).toEqual({ kind: 'number', text: '12,345.5' })
    expect(resolveInstanceValueDisplay(true)).toEqual({ kind: 'boolean', text: '是' })
    expect(resolveInstanceValueDisplay(false)).toEqual({ kind: 'boolean', text: '否' })
  })

  it('数组与对象转 JSON', () => {
    expect(resolveInstanceValueDisplay(['a', 1])).toEqual({ kind: 'array', text: '["a",1]' })
    expect(resolveInstanceValueDisplay({ a: 1 })).toEqual({ kind: 'object', text: '{"a":1}' })
  })

  it('date 列只取日期部分，不补时刻', () => {
    expect(resolveInstanceValueDisplay('2026-03-01T00:00:00Z', 'date')).toEqual({ kind: 'date', text: '2026-03-01', raw: '2026-03-01T00:00:00Z' })
    expect(resolveInstanceValueDisplay('2026-03-01', 'date')).toEqual({ kind: 'date', text: '2026-03-01', raw: '2026-03-01' })
    expect(resolveInstanceValueDisplay('下周一', 'date')).toEqual({ kind: 'text', text: '下周一' })
  })

  it('datetime 列与完整 ISO 串转本地时间', () => {
    const iso = '2026-03-01T08:00:00Z'
    expect(resolveInstanceValueDisplay(iso, 'datetime')).toEqual({ kind: 'datetime', text: localText(new Date(iso)), raw: iso })
    expect(resolveInstanceValueDisplay(iso, 'string')).toEqual({ kind: 'datetime', text: localText(new Date(iso)), raw: iso })
  })

  it('年月、编号等普通文本不当时间', () => {
    expect(resolveInstanceValueDisplay('2026-08')).toEqual({ kind: 'text', text: '2026-08' })
    expect(resolveInstanceValueDisplay('EQ-2026-0001')).toEqual({ kind: 'text', text: 'EQ-2026-0001' })
  })

  it('类型带长度修饰时忽略修饰', () => {
    expect(resolveInstanceValueDisplay('2026-03-01', 'DATE(10)')).toMatchObject({ kind: 'date', text: '2026-03-01' })
  })
})

describe('来源与事实转译', () => {
  it('实例来源', () => {
    expect(instanceSourceLabel('pipeline')).toBe('管道灌入')
    expect(instanceSourceLabel('manual')).toBe('手工录入')
    expect(instanceSourceLabel('trial')).toBe('试跑')
    expect(instanceSourceLabel(' ')).toBe('来源未知')
    expect(instanceSourceLabel(null)).toBe('来源未知')
    expect(instanceSourceLabel('custom')).toBe('custom')
  })

  it('事实类型', () => {
    expect(instanceFactKindLabel('property')).toBe('属性')
    expect(instanceFactKindLabel('object')).toBe('存在性')
    expect(instanceFactKindLabel('absence')).toBe('缺席')
    expect(instanceFactKindLabel('')).toBe('事件')
    expect(instanceFactKindLabel('other')).toBe('other')
  })

  it('事实来源：协议式 URI 优先，其余沿用实例来源', () => {
    expect(instanceFactSourceLabel('user://alice')).toBe('alice · 人工')
    expect(instanceFactSourceLabel('action://manual')).toBe('动作 · manual')
    expect(instanceFactSourceLabel('ontology-release://ver-1')).toBe('发布快照')
    expect(instanceFactSourceLabel('fn:health')).toBe('函数 · health')
    expect(instanceFactSourceLabel('pipeline')).toBe('管道灌入')
  })

  it('存在性事实的人话', () => {
    expect(instanceFactBodyText({ kind: 'object', present: true })).toBe('实例创建')
    expect(instanceFactBodyText({ kind: 'object', present: false })).toBe('实例已删除')
    expect(instanceFactBodyText({ kind: 'property', present: true })).toBeNull()
  })

  it('事实值文本', () => {
    expect(factValueText(null)).toBe('—')
    expect(factValueText('运行')).toBe('运行')
    expect(factValueText(1200)).toBe('1,200')
    expect(factValueText(false)).toBe('否')
    expect(factValueText({ a: 1 })).toBe('{"a":1}')
  })
})

describe('数值与过滤值', () => {
  it('formatNumber 取整加千分位', () => {
    expect(formatNumber(3402.4)).toBe('3,402')
  })

  it('formatMetric 最多两位小数', () => {
    expect(formatMetric(1.23456)).toBe('1.23')
    expect(formatMetric(1200)).toBe('1,200')
    expect(formatMetric('2026-01-01')).toBe('—')
    expect(formatMetric(undefined)).toBe('—')
  })

  it('formatFilterValue', () => {
    expect(formatFilterValue(true)).toBe('是')
    expect(formatFilterValue(false)).toBe('否')
    expect(formatFilterValue(3)).toBe('3')
  })

  it('columnDisplayLabel 查不到时保留技术名', () => {
    const columns = [{ name: 'status', label: '状态' }]
    expect(columnDisplayLabel('status', columns)).toBe('状态')
    expect(columnDisplayLabel('legacy_flag', columns)).toBe('legacy_flag')
  })
})

describe('instanceLabel', () => {
  const objectType = {
    primaryKey: 'device_code',
    properties: [
      { id: 'p1', name: 'device_code' },
      { id: 'p2', name: 'device_name' },
    ],
  }

  it('优先名称类属性', () => {
    expect(instanceLabel({ id: 'EQ-1', externalId: null, properties: { device_code: 'EQ-1', device_name: '1#冲压机' } }, objectType)).toBe('1#冲压机')
  })

  it('名称为空时取主键值', () => {
    expect(instanceLabel({ id: 'x', externalId: null, properties: { device_code: 'EQ-1', device_name: '' } }, objectType)).toBe('EQ-1')
  })

  it('都没有时回落到外部 ID、实例 ID', () => {
    expect(instanceLabel({ id: 'x', externalId: 'ext-1', properties: {} }, objectType)).toBe('ext-1')
    expect(instanceLabel({ id: 'x', externalId: null, properties: {} }, null)).toBe('x')
  })
})
