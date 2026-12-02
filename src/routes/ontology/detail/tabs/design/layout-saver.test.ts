import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/http'
import type { CanvasLayout, CanvasLayoutSaveResult } from '@/interfaces/ontology/model'
import { SAVE_DELAY_MS, SAVED_RESET_MS, createLayoutSaver } from './layout-saver'

function result(positions: CanvasLayout): CanvasLayoutSaveResult {
  return { version_id: 103, positions }
}

function setup(save: (positions: CanvasLayout) => Promise<CanvasLayoutSaveResult>) {
  const onSaved = vi.fn()
  const onReload = vi.fn()
  const saver = createLayoutSaver({ save, onSaved, onReload })
  return { saver, onSaved, onReload }
}

describe('createLayoutSaver', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('拖动后进入倒计时，3 秒后提交', async () => {
    const save = vi.fn(async (positions: CanvasLayout) => result(positions))
    const { saver, onSaved } = setup(save)
    saver.schedule({ 'l1:device': { x: 10, y: 20 } })
    expect(saver.state.value).toBe('pending')
    expect(saver.countdown.value).toBe(3)

    await vi.advanceTimersByTimeAsync(1000)
    expect(saver.countdown.value).toBe(2)
    expect(save).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1000)
    expect(save).toHaveBeenCalledWith({ 'l1:device': { x: 10, y: 20 } })
    expect(saver.state.value).toBe('saved')
    expect(onSaved).toHaveBeenCalledWith(result({ 'l1:device': { x: 10, y: 20 } }), ['l1:device'])
  })

  it('「布局已保存」短暂停留后归位为空闲', async () => {
    const save = vi.fn(async (positions: CanvasLayout) => result(positions))
    const { saver } = setup(save)
    saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(saver.state.value).toBe('saved')
    await vi.advanceTimersByTimeAsync(SAVED_RESET_MS)
    expect(saver.state.value).toBe('idle')
  })

  it('连续拖动重新起表，只提交合并后的最后一批', async () => {
    const save = vi.fn(async (positions: CanvasLayout) => result(positions))
    const { saver } = setup(save)
    saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(2000)
    saver.schedule({ 'l1:line': { x: 2, y: 2 } })
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledWith({ 'l1:device': { x: 1, y: 1 }, 'l1:line': { x: 2, y: 2 } })
  })

  it('无待保存坐标时不发请求', async () => {
    const save = vi.fn(async (positions: CanvasLayout) => result(positions))
    const { saver } = setup(save)
    await saver.flush()
    expect(save).not.toHaveBeenCalled()
    expect(saver.state.value).toBe('idle')
  })

  it('网络错误 3 秒后自动重试并回排该批坐标', async () => {
    let attempt = 0
    const save = vi.fn(async (positions: CanvasLayout) => {
      attempt += 1
      if (attempt === 1) throw new ApiError('网络不可用', 'network', 0)
      return result(positions)
    })
    const { saver } = setup(save)

    await saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(saver.state.value).toBe('error')
    expect(save).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(save).toHaveBeenCalledTimes(2)
    expect(saver.state.value).toBe('saved')
  })

  it('4xx 永久错误停在错误态，不自动重试', async () => {
    const save = vi.fn(async () => {
      throw new ApiError('无权保存', 'forbidden', 403)
    })
    const { saver } = setup(save)
    await saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(saver.state.value).toBe('error')
    expect(saver.error.value?.permanent).toBe(true)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('422 丢弃该批坐标，不污染后续保存', async () => {
    const save = vi.fn(async (positions: CanvasLayout) => {
      if ('bad:key' in positions) throw new ApiError('布局键不合法', 'validation_failed', 422)
      return result(positions)
    })
    const { saver } = setup(save)
    saver.schedule({ 'bad:key': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(saver.state.value).toBe('error')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    expect(save).toHaveBeenCalledTimes(1)

    saver.schedule({ 'l1:device': { x: 5, y: 5 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(save).toHaveBeenLastCalledWith({ 'l1:device': { x: 5, y: 5 } })
    expect(saver.state.value).toBe('saved')
  })

  it('404 触发重拉当前发布', async () => {
    const save = vi.fn(async () => {
      throw new ApiError('版本不存在', 'version_not_found', 404)
    })
    const { saver, onReload } = setup(save)
    saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(onReload).toHaveBeenCalledTimes(1)
  })

  it('在途期间的坐标可从 unsaved 查到，保存成功后清空', async () => {
    const gate: { release: null | (() => void) } = { release: null }
    const save = vi.fn(async (positions: CanvasLayout) => {
      await new Promise<void>((resolve) => { gate.release = resolve })
      return result(positions)
    })
    const { saver } = setup(save)
    saver.schedule({ 'l1:device': { x: 7, y: 7 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(saver.unsaved('l1:device')).toEqual({ x: 7, y: 7 })
    gate.release?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.unsaved('l1:device')).toBeUndefined()
  })

  it('在途期间又拖动过的键不随本批回报，避免吸附回旧位置', async () => {
    let resolve: (value: CanvasLayoutSaveResult) => void = () => {}
    const save = vi.fn(() => new Promise<CanvasLayoutSaveResult>((done) => { resolve = done }))
    const { saver, onSaved } = setup(save)
    saver.schedule({ 'l1:device': { x: 1, y: 1 }, 'l1:line': { x: 2, y: 2 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    saver.schedule({ 'l1:device': { x: 9, y: 9 } })
    resolve(result({ 'l1:device': { x: 1, y: 1 }, 'l1:line': { x: 2, y: 2 } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(onSaved).toHaveBeenCalledWith(result({ 'l1:device': { x: 1, y: 1 }, 'l1:line': { x: 2, y: 2 } }), ['l1:line'])
    expect(saver.state.value).toBe('pending')
  })

  it('flushNow 立即提交，不等倒计时', async () => {
    const save = vi.fn(async (positions: CanvasLayout) => result(positions))
    const { saver } = setup(save)
    saver.schedule({ 'l2:property:device:name': { x: 3, y: 4 } })
    saver.flushNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('reset 丢弃旧版本待保存键并作废在途结果', async () => {
    const gate: { release: null | (() => void) } = { release: null }
    const save = vi.fn(async (positions: CanvasLayout) => {
      await new Promise<void>((resolve) => { gate.release = resolve })
      return result(positions)
    })
    const { saver, onSaved } = setup(save)
    saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    saver.reset()
    gate.release?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(onSaved).not.toHaveBeenCalled()
    expect(saver.state.value).toBe('idle')
    expect(saver.unsaved('l1:device')).toBeUndefined()
  })

  it('404 重拉换版后 reset：丢弃待保存坐标，保留错误态提示', async () => {
    const save = vi.fn(async () => {
      throw new ApiError('版本不存在或已删除', 'version_not_found', 404)
    })
    const { saver } = setup(save)
    saver.schedule({ 'l1:device': { x: 1, y: 1 } })
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    saver.reset()
    expect(saver.state.value).toBe('error')
    expect(saver.error.value?.status).toBe(404)
    expect(saver.unsaved('l1:device')).toBeUndefined()
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(1)

    saver.schedule({ 'l1:line': { x: 2, y: 2 } })
    expect(saver.state.value).toBe('pending')
    expect(saver.error.value).toBeNull()
  })

  it('空坐标批次不改变状态', () => {
    const { saver } = setup(vi.fn())
    saver.schedule({})
    expect(saver.state.value).toBe('idle')
  })
})
