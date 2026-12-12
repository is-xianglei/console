import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http'
import { emptyCatalog, emptyOverview, emptyRuntimeDays, isReleaseMissing } from './empty-release'

describe('emptyRuntimeDays', () => {
  it('起止日期含两端，每天一个零值桶，可跨月', () => {
    const days = emptyRuntimeDays('2026-11-29', '2026-12-02')
    expect(days.map((day) => day.date)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
    expect(days[0]).toEqual({ date: '2026-11-29', firings: { fired: 0, error: 0 }, action_runs: { success: 0, failed: 0 } })
  })

  it('同一天给一个桶，非法或颠倒的区间给空数组', () => {
    expect(emptyRuntimeDays('2026-12-01', '2026-12-01')).toHaveLength(1)
    expect(emptyRuntimeDays('2026-12-02', '2026-12-01')).toEqual([])
    expect(emptyRuntimeDays('', '2026-12-01')).toEqual([])
  })
})

describe('emptyOverview', () => {
  it('计数全为 0，近 7 天按 UTC 日补满到今天', () => {
    const overview = emptyOverview(new Date('2026-12-01T23:30:00+08:00'))
    expect(overview.model.object_types).toBe(0)
    expect(overview.data.mappings.total).toBe(0)
    expect(overview.facts.total).toBe(0)
    expect(overview.health).toEqual([])
    expect(overview.runtime.daily_7d.map((day) => day.date)).toEqual([
      '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01',
    ])
  })
})

describe('emptyCatalog / isReleaseMissing', () => {
  it('空目录没有类型、没有历史实例', () => {
    const catalog = emptyCatalog()
    expect(catalog.object_types).toEqual([])
    expect(catalog.link_types).toEqual([])
    expect(catalog.legacy_projection.total).toBe(0)
  })

  it('只认 current_release_missing', () => {
    expect(isReleaseMissing(new ApiError('本体还没有发布', 'current_release_missing', 409))).toBe(true)
    expect(isReleaseMissing(new ApiError('冲突', 'conflict', 409))).toBe(false)
    expect(isReleaseMissing(new Error('x'))).toBe(false)
  })
})
