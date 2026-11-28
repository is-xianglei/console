// 撤销/重做栈：保存快照引用（结构与坐标都是不可变对象，入栈不需要深拷贝）。

/** 同一编辑键在这段时间内的连续修改合并为一步撤销（输入框逐字输入不会产生几十步）。 */
export const COALESCE_MS = 1200

interface PastEntry<T> {
  state: T
  key?: string
  at: number
}

export interface History<T> {
  /** 在应用新状态之前调用，记录变化前的状态。 */
  record(previous: T, key?: string, now?: number): void
  undo(current: T): T | null
  redo(current: T): T | null
  clear(): void
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export function createHistory<T>(limit = 100): History<T> {
  let past: PastEntry<T>[] = []
  let future: T[] = []
  // 撤销/重做之后的第一次修改一定另起一步，不和栈顶合并
  let sealed = true

  return {
    record(previous, key, now = Date.now()) {
      future = []
      const last = past[past.length - 1]
      if (!sealed && key && last?.key === key && now - last.at < COALESCE_MS) {
        last.at = now
        return
      }
      past.push({ state: previous, key, at: now })
      if (past.length > limit) past = past.slice(past.length - limit)
      sealed = false
    },
    undo(current) {
      const entry = past.pop()
      if (!entry) return null
      future.push(current)
      sealed = true
      return entry.state
    },
    redo(current) {
      const next = future.pop()
      if (next === undefined) return null
      past.push({ state: current, at: 0 })
      sealed = true
      return next
    },
    clear() {
      past = []
      future = []
      sealed = true
    },
    get canUndo() {
      return past.length > 0
    },
    get canRedo() {
      return future.length > 0
    },
  }
}
