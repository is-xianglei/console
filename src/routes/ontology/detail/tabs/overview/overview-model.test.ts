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
  it('已知来源按固定槽位取色，与数量排名无关', () => {
    const segments = sourceSegments({ manual: 300, pipeline: 10, action: 0 })
    expect(segments).toEqual([
      { key: 'pipeline', label: '管道灌入', value: 10, slot: 0 },
      { key: 'manual', label: '手工录入', value: 300, slot: 1 },
    ])
  })

  it('未知来源排在后面，超出 8 槽的并入「其他」', () => {
    const segments = sourceSegments({ pipeline: 1, x1: 5, x2: 4, x3: 3 })
    expect(segments.map((item) => [item.key, item.slot])).toEqual([
      ['pipeline', 0],
      ['x1', 6],
      ['__other__', 7],
    ])
    expect(segments.at(-1)!.value).toBe(7)
  })
})

describe('factRows', () => {
  it('不超过上限时全部按数量降序', () => {
    expect(factRows({ link: 2, property: 9 }).map((item) => item.label)).toEqual(['属性', '链接'])
  })

  it('超过上限时尾部并成「其他」', () => {
    const rows = factRows({ property: 50, derived: 20, link: 10, object: 5, decision: 3 })
    expect(rows.map((item) => [item.label, item.value])).toEqual([
      ['属性', 50],
      ['派生', 20],
      ['链接', 10],
      ['其他', 8],
    ])
  })
})

describe('mappingCoverage', () => {
  it('无映射返回 null，其余取整百分比', () => {
    expect(mappingCoverage({ total: 0, bound: 0, nameMatch: 0, autoCreate: 0, autoApply: 0 })).toBeNull()
    expect(mappingCoverage({ total: 7, bound: 6, nameMatch: 1, autoCreate: 0, autoApply: 0 })).toBe(86)
  })
})

describe('summarizeRuntime', () => {
  it('按天累加四个口径', () => {
    const totals = summarizeRuntime([
      { date: '2026-08-01', firings: { fired: 3, error: 1 }, actionRuns: { success: 2, failed: 0 } },
      { date: '2026-08-02', firings: { fired: 1, error: 0 }, actionRuns: { success: 4, failed: 1 } },
    ])
    expect(totals).toEqual({ fired: 4, error: 1, success: 6, failed: 1 })
  })
})

describe('shortDate', () => {
  it('YYYY-MM-DD 转成 M/D，非法值原样返回', () => {
    expect(shortDate('2026-08-07')).toBe('8/7')
    expect(shortDate('bad')).toBe('bad')
  })
})
