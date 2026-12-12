import { describe, expect, it } from 'vitest'
import type { SentinelCdcEvent } from '@/interfaces/ontology/model'
import { cdcCountsLine, cdcHeadline, cdcLatestError } from './sentinel-cdc'

describe('变化执行链状态', () => {
  it('异常优先于处理中，都没有时为正常', () => {
    expect(cdcHeadline({ healthy: false, quiescent: false })).toEqual({ title: '变化执行链异常', tone: 'error' })
    expect(cdcHeadline({ healthy: true, quiescent: false })).toEqual({ title: '变化执行链处理中', tone: 'warning' })
    expect(cdcHeadline({ healthy: true, quiescent: true })).toEqual({ title: '变化执行链正常', tone: 'success' })
  })

  it('计数行按参考的顺序列五种状态，缺的记 0，不列 completed', () => {
    expect(cdcCountsLine({ worker_alive: true, durable: { pending: 2, dead: 1, completed: 9 } })).toBe(
      'Worker：运行中 · held 0 · pending 2 · processing 0 · retry 0 · dead 1',
    )
    expect(cdcCountsLine({ worker_alive: false, durable: {} })).toMatch(/^Worker：未运行/)
  })

  it('最近错误先取进程内的，再取最近一条事件的', () => {
    const event = { error: '事件失败' } as SentinelCdcEvent
    expect(cdcLatestError({ last_error: '本轮失败', last_errors: [event] })).toBe('本轮失败')
    expect(cdcLatestError({ last_error: null, last_errors: [event] })).toBe('事件失败')
    expect(cdcLatestError({ last_error: null, last_errors: [] })).toBeNull()
  })
})
