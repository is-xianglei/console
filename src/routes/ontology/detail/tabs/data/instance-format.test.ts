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
  profileFilterHint,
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

  it('数字加千分位，布尔原样显示', () => {
    expect(resolveInstanceValueDisplay(12345.5)).toEqual({ kind: 'number', text: '12,345.5' })
    expect(resolveInstanceValueDisplay(true)).toEqual({ kind: 'text', text: 'true' })
    expect(resolveInstanceValueDisplay(false)).toEqual({ kind: 'text', text: 'false' })
  })

  it('数组转单行 JSON，对象转缩进的多行 JSON', () => {
    expect(resolveInstanceValueDisplay(['a', 1])).toEqual({ kind: 'array', text: '["a",1]' })
    expect(resolveInstanceValueDisplay({ a: 1, b: { c: 2 } })).toEqual({ kind: 'object', text: '{\n  "a": 1,\n  "b": {\n    "c": 2\n  }\n}' })
  })

  it('date 列只取日期部分，不补时刻，显示为 YYYY/MM/DD', () => {
    expect(resolveInstanceValueDisplay('2026-03-01T00:00:00Z', 'date')).toEqual({ kind: 'date', text: '2026/03/01', raw: '2026-03-01T00:00:00Z' })
    expect(resolveInstanceValueDisplay('2026-03-01', 'date')).toEqual({ kind: 'date', text: '2026/03/01', raw: '2026-03-01' })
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
    expect(resolveInstanceValueDisplay('2026-03-01', 'DATE(10)')).toMatchObject({ kind: 'date', text: '2026/03/01' })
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
    expect(factValueText(false)).toBe('false')
    expect(factValueText({ a: 1 })).toBe('{"a":1}')
  })
})

describe('数值与过滤值', () => {
  it('formatNumber 取整加千分位', () => {
    expect(formatNumber(3402.4)).toBe('3,402')
  })

  it('formatMetric 取整加千分位', () => {
    expect(formatMetric(1.23456)).toBe('1')
    expect(formatMetric(2.5)).toBe('3')
    expect(formatMetric(1200.4)).toBe('1,200')
    expect(formatMetric('2026-01-01')).toBe('—')
    expect(formatMetric(undefined)).toBe('—')
  })

  it('formatFilterValue', () => {
    expect(formatFilterValue(true)).toBe('是')
    expect(formatFilterValue(false)).toBe('否')
    expect(formatFilterValue(3)).toBe('3')
  })

  it('profileFilterHint 列出已过滤的取值，没有过滤时为空', () => {
    expect(profileFilterHint(['运行', true])).toBe('已过滤：运行、是（再次点击条形可取消）')
    expect(profileFilterHint([])).toBe('')
    expect(profileFilterHint(undefined)).toBe('')
  })

  it('columnDisplayLabel 查不到时保留技术名', () => {
    const columns = [{ name: 'status', label: '状态' }]
    expect(columnDisplayLabel('status', columns)).toBe('状态')
    expect(columnDisplayLabel('legacy_flag', columns)).toBe('legacy_flag')
  })
})

describe('instanceLabel', () => {
  const objectType = {
    primary_key: 'device_code',
    properties: [
      { id: 'p1', name: 'device_code' },
      { id: 'p2', name: 'name' },
    ],
  }

  it('优先主键值', () => {
    expect(instanceLabel({ id: 'EQ-1', external_id: null, properties: { device_code: 'EQ-1', name: '1#冲压机' } }, objectType)).toBe('EQ-1')
  })

  it('主键可以用属性 ID 指定', () => {
    expect(instanceLabel({ id: 'x', external_id: null, properties: { device_code: 'EQ-2' } }, { ...objectType, primary_key: 'p1' })).toBe('EQ-2')
  })

  it('属性里没有主键值时用接口给的主键值，而不是 instance_key', () => {
    expect(instanceLabel({ id: 'oi_0123456789abcdef01234567', primary_key_value: 'EQ-9', external_id: 'ext-1', properties: { name: '冲压机' } }, objectType)).toBe('EQ-9')
  })

  it('主键为空时依次取 name、title、label、displayName', () => {
    const row = (properties: Record<string, unknown>) => ({ id: 'x', external_id: null, properties })
    expect(instanceLabel(row({ device_code: '', name: '冲压机', title: '标题' }), objectType)).toBe('冲压机')
    expect(instanceLabel(row({ title: '标题', label: '标签' }), objectType)).toBe('标题')
    expect(instanceLabel(row({ label: '标签', displayName: '显示名' }), null)).toBe('标签')
    expect(instanceLabel(row({ displayName: '显示名' }), null)).toBe('显示名')
  })

  it('都没有时回落到外部 ID、实例 ID', () => {
    expect(instanceLabel({ id: 'x', external_id: 'ext-1', properties: {} }, objectType)).toBe('ext-1')
    expect(instanceLabel({ id: 'x', external_id: null, properties: {} }, null)).toBe('x')
  })
})
