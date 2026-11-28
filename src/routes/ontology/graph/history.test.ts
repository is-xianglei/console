import { describe, expect, it } from 'vitest'
import { COALESCE_MS, createHistory } from './history'

describe('createHistory', () => {
  it('撤销与重做按顺序往返', () => {
    const history = createHistory<number>()
    history.record(0, undefined, 0)
    history.record(1, undefined, 10)
    expect(history.undo(2)).toBe(1)
    expect(history.undo(1)).toBe(0)
    expect(history.undo(0)).toBeNull()
    expect(history.redo(0)).toBe(1)
    expect(history.redo(1)).toBe(2)
    expect(history.canRedo).toBe(false)
  })

  it('新的修改清空重做栈', () => {
    const history = createHistory<string>()
    history.record('a', undefined, 0)
    history.undo('b')
    expect(history.canRedo).toBe(true)
    history.record('a', undefined, 10)
    expect(history.canRedo).toBe(false)
  })

  it('同一编辑键在窗口期内合并为一步', () => {
    const history = createHistory<string>()
    history.record('', 'name', 0)
    history.record('a', 'name', 100)
    history.record('ab', 'name', 200)
    expect(history.undo('abc')).toBe('')
    expect(history.canUndo).toBe(false)
  })

  it('超过窗口期或换了编辑键另起一步', () => {
    const history = createHistory<string>()
    history.record('', 'name', 0)
    history.record('a', 'name', COALESCE_MS + 1)
    history.record('ab', 'desc', COALESCE_MS + 2)
    expect(history.undo('abc')).toBe('ab')
    expect(history.undo('ab')).toBe('a')
    expect(history.undo('a')).toBe('')
  })

  it('撤销后的第一次修改不与栈顶合并', () => {
    const history = createHistory<string>()
    history.record('', 'name', 0)
    history.record('a', 'other', 10)
    expect(history.undo('ab')).toBe('a')
    history.record('a', 'name', 20)
    expect(history.undo('ax')).toBe('a')
    expect(history.undo('a')).toBe('')
  })

  it('超过上限丢弃最早的记录', () => {
    const history = createHistory<number>(2)
    history.record(0, undefined, 0)
    history.record(1, undefined, 10)
    history.record(2, undefined, 20)
    expect(history.undo(3)).toBe(2)
    expect(history.undo(2)).toBe(1)
    expect(history.undo(1)).toBeNull()
  })
})
