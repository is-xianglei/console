import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { ApiError } from '@/http'
import { blockState, createQuery, isSettled, useAutoRefresh } from './query'

async function flush() {
  await nextTick()
  await Promise.resolve()
}

describe('useAutoRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(maxCycles = 3) {
    const ready = ref(true)
    const run = vi.fn()
    const scope = effectScope()
    const refresh = scope.run(() => useAutoRefresh({ intervalMs: 1000, maxCycles, ready: () => ready.value, run }))!
    return { ready, run, scope, refresh }
  }

  it('每隔一个间隔刷新一次，最多 maxCycles 次', async () => {
    const { run, refresh, scope } = setup(3)
    for (let index = 0; index < 5; index += 1) {
      vi.advanceTimersByTime(1000)
      await flush()
    }
    expect(run).toHaveBeenCalledTimes(3)
    expect(refresh.remaining.value).toBe(0)
    scope.stop()
  })

  it('条件不满足时暂停，恢复后重新等一个完整间隔', async () => {
    const { ready, run, scope } = setup(5)
    vi.advanceTimersByTime(600)
    ready.value = false
    await flush()
    vi.advanceTimersByTime(5000)
    expect(run).not.toHaveBeenCalled()
    ready.value = true
    await flush()
    vi.advanceTimersByTime(999)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(run).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it('restart 重新计数，作用域销毁后不再触发', async () => {
    const { run, refresh, scope } = setup(1)
    vi.advanceTimersByTime(1000)
    await flush()
    expect(refresh.remaining.value).toBe(0)
    refresh.restart()
    await flush()
    vi.advanceTimersByTime(1000)
    await flush()
    expect(run).toHaveBeenCalledTimes(2)
    refresh.restart()
    await flush()
    scope.stop()
    vi.advanceTimersByTime(5000)
    expect(run).toHaveBeenCalledTimes(2)
  })
})

describe('createQuery', () => {
  it('成功后记录数据与时间，失败时保留旧数据并记错误码', async () => {
    let fail = false
    const query = createQuery(async () => {
      if (fail) throw new ApiError('发布已变化', 'release_context_changed', 409)
      return [1, 2]
    })
    expect(blockState([query])).toBe('loading')
    await query.run()
    expect(query.data.value).toEqual([1, 2])
    expect(query.updatedAt.value).toBeGreaterThan(0)
    fail = true
    await query.run()
    expect(query.data.value).toEqual([1, 2])
    expect(query.errorCode.value).toBe('release_context_changed')
    expect(blockState([query])).toBe('ready')
    query.reset()
    expect(query.data.value).toBeNull()
  })

  it('丢弃过期响应', async () => {
    const resolvers: Array<(value: string) => void> = []
    const query = createQuery(() => new Promise<string>((resolve) => resolvers.push(resolve)))
    const first = query.run()
    const second = query.run()
    resolvers[1]!('new')
    await second
    resolvers[0]!('old')
    await first
    expect(query.data.value).toBe('new')
    expect(query.fetching.value).toBe(false)
  })

  it('没有数据且失败时区块为 error', async () => {
    const query = createQuery(async () => {
      throw new Error('网络错误')
    })
    await query.run()
    expect(query.error.value).toBe('网络错误')
    expect(blockState([query])).toBe('error')
  })

  it('成功或失败都算首次加载结束，加载中与重置后不算', async () => {
    const ok = createQuery(async () => [])
    const failed = createQuery(async () => {
      throw new Error('网络错误')
    })
    expect(isSettled(ok)).toBe(false)
    await Promise.all([ok.run(), failed.run()])
    expect(isSettled(ok)).toBe(true)
    expect(isSettled(failed)).toBe(true)
    ok.reset()
    expect(isSettled(ok)).toBe(false)
  })
})
