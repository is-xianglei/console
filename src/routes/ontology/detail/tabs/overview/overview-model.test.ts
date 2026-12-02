import { describe, expect, it } from 'vitest'
import {
  factRows,
  mappingCoverage,
  pendingHealthItems,
  shortDate,
  sourceSegments,
  summarizeRuntime,
} from './overview-model'

describe('pendingHealthItems', () => {
  it('只留 warn 与 action', () => {
    const items = pendingHealthItems([
      { level: 'action', message: 'a' },
      { level: 'info', message: 'b' },
      { level: 'warn', message: 'c' },
    ])
    expect(items.map((item) => item.message)).toEqual(['a', 'c'])
  })
})

describe('sourceSegments', () => {
  it('按数量倒序，按名次取色', () => {
    const segments = sourceSegments({ pipeline: 10, manual: 300, action: 20 })
    expect(segments).toEqual([
      { key: 'manual', label: '手工录入', value: 300, slot: 0 },
      { key: 'action', label: '动作生成', value: 20, slot: 1 },
      { key: 'pipeline', label: '管道灌入', value: 10, slot: 2 },
    ])
  })

  it('不认识的来源原样显示，超过 8 类时循环取色，不合并', () => {
    const bySource = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`x${index}`, 100 - index]))
    const segments = sourceSegments(bySource)
    expect(segments).toHaveLength(9)
    expect(segments[0]).toEqual({ key: 'x0', label: 'x0', value: 100, slot: 0 })
    expect(segments.at(-1)!.slot).toBe(0)
  })
})

describe('factRows', () => {
  it('不超过上限时全部按数量降序', () => {
    expect(factRows({ link: 2, property: 9 })).toEqual({
      rows: [
        { key: 'property', label: '属性', value: 9 },
        { key: 'link', label: '链接', value: 2 },
      ],
      hiddenKinds: 0,
    })
  })

  it('超过上限时列前 4 类，其余只计类型数', () => {
    const rank = factRows({ property: 50, derived: 20, link: 10, object: 5, decision: 3, absence: 0 })
    expect(rank.rows.map((item) => [item.label, item.value])).toEqual([
      ['属性', 50],
      ['派生', 20],
      ['链接', 10],
      ['存在', 5],
    ])
    expect(rank.hiddenKinds).toBe(1)
  })
})

describe('mappingCoverage', () => {
  it('无映射返回 null，其余取整百分比', () => {
    expect(mappingCoverage({ total: 0, bound: 0, name_match: 0, auto_create: 0, auto_apply: 0 })).toBeNull()
    expect(mappingCoverage({ total: 7, bound: 6, name_match: 1, auto_create: 0, auto_apply: 0 })).toBe(86)
  })
})

describe('summarizeRuntime', () => {
  it('按天累加四个口径', () => {
    const totals = summarizeRuntime([
      { date: '2026-08-01', firings: { fired: 3, error: 1 }, action_runs: { success: 2, failed: 0 } },
      { date: '2026-08-02', firings: { fired: 1, error: 0 }, action_runs: { success: 4, failed: 1 } },
    ])
    expect(totals).toEqual({ fired: 4, error: 1, success: 6, failed: 1 })
  })
})

describe('shortDate', () => {
  it('YYYY-MM-DD 转成 MM-DD，非法值原样返回', () => {
    expect(shortDate('2026-08-07')).toBe('08-07')
    expect(shortDate('bad')).toBe('bad')
  })
})
