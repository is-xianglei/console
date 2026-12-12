import { onScopeDispose, ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import { ApiError } from '@/http'
import { errorText } from './format'

/* ═══ 自动刷新 ═══ */

export interface AutoRefreshOptions {
  intervalMs: number
  maxCycles: number
  /** 此刻能否排下一轮：页面可见、标签激活、没有请求在途、没有查询失败。 */
  ready: () => boolean
  run: () => unknown
}

/**
 * 有限次数的后台刷新：每轮请求结束、条件满足后再等 intervalMs 发下一轮，最多 maxCycles 轮。
 * 条件不满足（页面隐藏、加载中、有失败）时暂停，恢复后从头等一个间隔；restart() 重新计数。
 * 必须在组件 setup 或 effectScope 里调用，作用域销毁时自动清理定时器。
 */
export function useAutoRefresh(options: AutoRefreshOptions) {
  const remaining = ref(options.maxCycles)
  let timer: ReturnType<typeof setTimeout> | null = null

  function clear() {
    if (timer === null) return
    clearTimeout(timer)
    timer = null
  }

  const stop = watch(
    [() => remaining.value, () => options.ready()],
    ([left, ready]) => {
      clear()
      if (left <= 0 || !ready) return
      timer = setTimeout(() => {
        timer = null
        remaining.value -= 1
        void options.run()
      }, options.intervalMs)
    },
    { immediate: true },
  )

  function restart() {
    remaining.value = options.maxCycles
  }

  onScopeDispose(() => {
    stop()
    clear()
  })

  return { remaining, restart }
}

/* ═══ 区块查询 ═══ */

export interface Query<T> {
  data: ShallowRef<T | null>
  /** 请求在途（含后台刷新）。 */
  fetching: Ref<boolean>
  error: Ref<string | null>
  errorCode: Ref<string | null>
  /** 最近一次成功的时间戳（ms），0 表示还没成功过。 */
  updatedAt: Ref<number>
  run: () => Promise<void>
  /** 清空数据与错误（切换筛选、换发布版时用），在途请求的结果会被丢弃。 */
  reset: () => void
}

/**
 * 一个区块的数据源：保留上次成功的数据，后台刷新失败时数据不清空，只记错误；
 * 用序号丢弃过期响应（筛选切换快于网络时，旧结果不会覆盖新结果）。
 */
export function createQuery<T>(fetcher: () => Promise<T>): Query<T> {
  const data = shallowRef<T | null>(null)
  const fetching = ref(false)
  const error = ref<string | null>(null)
  const errorCode = ref<string | null>(null)
  const updatedAt = ref(0)
  let seq = 0

  async function run() {
    const token = ++seq
    fetching.value = true
    try {
      const value = await fetcher()
      if (token !== seq) return
      data.value = value
      error.value = null
      errorCode.value = null
      updatedAt.value = Date.now()
    } catch (cause) {
      if (token !== seq) return
      error.value = errorText(cause, '加载失败')
      errorCode.value = cause instanceof ApiError ? cause.code : null
    } finally {
      if (token === seq) fetching.value = false
    }
  }

  function reset() {
    seq += 1
    data.value = null
    error.value = null
    errorCode.value = null
    fetching.value = false
    updatedAt.value = 0
  }

  return { data, fetching, error, errorCode, updatedAt, run, reset }
}

/** 有过结果（成功拿到数据，或已经失败）：首次加载已结束。 */
export function isSettled(query: Query<unknown>): boolean {
  return query.data.value !== null || query.error.value !== null
}

/** 区块状态：还没有数据时，加载中显示骨架、失败显示错误；已有数据则照常展示。 */
export function blockState(queries: Array<Query<unknown>>): 'loading' | 'error' | 'ready' {
  if (queries.some((query) => query.data.value === null && query.error.value)) return 'error'
  if (queries.some((query) => query.data.value === null)) return 'loading'
  return 'ready'
}
