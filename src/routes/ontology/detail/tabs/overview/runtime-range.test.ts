import { describe, expect, it } from 'vitest'
import {
  RUNTIME_RANGE_MAX_SPAN_DAYS,
  describeRuntimeRange,
  normalizeRuntimeRange,
  resolveRuntimeRange,
  type RuntimeRange,
} from './runtime-range'

// 固定「现在」：2026-08-27 12:00 UTC，避免用例随真实日期漂移
const NOW = new Date('2026-08-27T12:00:00Z')

const range = (start: string, end: string): RuntimeRange => ({ start, end })

describe('resolveRuntimeRange', () => {
  it('今天/昨天给单日窗', () => {
    expect(resolveRuntimeRange('today', NOW, range('', ''))).toEqual(range('2026-08-27', '2026-08-27'))
    expect(resolveRuntimeRange('yesterday', NOW, range('', ''))).toEqual(range('2026-08-26', '2026-08-26'))
  })

  it('近 7 天、近 30 天都含今天', () => {
    expect(resolveRuntimeRange('last7', NOW, range('', ''))).toEqual(range('2026-08-21', '2026-08-27'))
    expect(resolveRuntimeRange('last30', NOW, range('', ''))).toEqual(range('2026-07-29', '2026-08-27'))
  })

  it('本月从 1 号到今天', () => {
    expect(resolveRuntimeRange('thisMonth', NOW, range('', ''))).toEqual(range('2026-08-01', '2026-08-27'))
  })

  it('上月覆盖大小月与闰年二月', () => {
    expect(resolveRuntimeRange('lastMonth', NOW, range('', ''))).toEqual(range('2026-07-01', '2026-07-31'))
    expect(resolveRuntimeRange('lastMonth', new Date('2026-03-15T08:00:00Z'), range('', ''))).toEqual(range('2026-02-01', '2026-02-28'))
    expect(resolveRuntimeRange('lastMonth', new Date('2024-03-15T08:00:00Z'), range('', ''))).toEqual(range('2024-02-01', '2024-02-29'))
  })

  it('跨年：1 月的上月是上一年 12 月', () => {
    expect(resolveRuntimeRange('lastMonth', new Date('2026-01-09T08:00:00Z'), range('', ''))).toEqual(range('2025-12-01', '2025-12-31'))
  })

  it('自定义走归一化', () => {
    expect(resolveRuntimeRange('custom', NOW, range('2026-08-20', '2026-08-10'))).toEqual(range('2026-08-10', '2026-08-20'))
  })
})

describe('normalizeRuntimeRange', () => {
  it('空值回退近 7 天对应端点', () => {
    expect(normalizeRuntimeRange(range('', ''), NOW)).toEqual(range('2026-08-21', '2026-08-27'))
    expect(normalizeRuntimeRange(range('2026-08-10', ''), NOW)).toEqual(range('2026-08-10', '2026-08-27'))
  })

  it('非法格式回退后仍按先后交换', () => {
    expect(normalizeRuntimeRange(range('not-a-date', '2026-08-20'), NOW)).toEqual(range('2026-08-20', '2026-08-21'))
  })

  it('起止颠倒时交换', () => {
    expect(normalizeRuntimeRange(range('2026-08-20', '2026-08-10'), NOW)).toEqual(range('2026-08-10', '2026-08-20'))
  })

  it(`跨度超过 ${RUNTIME_RANGE_MAX_SPAN_DAYS} 天按起点截断`, () => {
    const normalized = normalizeRuntimeRange(range('2026-01-01', '2026-12-31'), NOW)
    expect(normalized).toEqual(range('2026-01-01', '2026-04-02'))
    const span = (Date.parse(`${normalized.end}T00:00:00Z`) - Date.parse(`${normalized.start}T00:00:00Z`)) / 86400000 + 1
    expect(span).toBe(RUNTIME_RANGE_MAX_SPAN_DAYS)
  })
})

describe('describeRuntimeRange', () => {
  it('预设维度给标签，自定义给日期区间', () => {
    expect(describeRuntimeRange('last7', range('2026-08-21', '2026-08-27'))).toBe('近 7 天')
    expect(describeRuntimeRange('lastMonth', range('2026-07-01', '2026-07-31'))).toBe('上月')
    expect(describeRuntimeRange('custom', range('2026-08-01', '2026-08-15'))).toBe('2026-08-01 ~ 2026-08-15')
  })
})
