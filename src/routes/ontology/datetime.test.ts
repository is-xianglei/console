import { describe, expect, it } from 'vitest'
import { formatDateTime } from './datetime'

describe('formatDateTime', () => {
  it('按本地时间输出到分钟', () => {
    expect(formatDateTime(new Date(2026, 10, 27, 8, 5).toISOString())).toBe('2026-11-27 08:05')
  })

  it('空值和非法值给占位符', () => {
    expect(formatDateTime(null)).toBe('—')
    expect(formatDateTime('not-a-date')).toBe('—')
  })
})
