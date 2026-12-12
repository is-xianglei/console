// 画布布局的防抖保存：拖动停止 3 秒后提交，失败按 classifySaveError 决定自动重试 / 停在错误态 / 丢弃 / 重拉。
// 只用 Vue 响应式，不碰 DOM，便于用假时钟测试。
import { ref, shallowRef } from 'vue'
import type { CanvasLayout, CanvasLayoutSaveResult, CanvasPosition } from '@/interfaces/ontology/model'
import { SAVE_COUNTDOWN_SECONDS, classifySaveError, type SaveErrorClassification, type StructureSaveState } from './save-status'

export const SAVE_DELAY_MS = 3000
export const SAVED_RESET_MS = 2000

export interface LayoutSaverOptions {
  save: (positions: CanvasLayout) => Promise<CanvasLayoutSaveResult>
  /**
   * 保存成功：result 是服务端合并后的完整布局；keys 是本批提交、且在途期间没有被再次拖动的键
   * （再次拖动的键还在待保存里，吸附它会让卡片先跳回旧位置）。
   */
  onSaved: (result: CanvasLayoutSaveResult, keys: string[]) => void
  /** 404：发布版本已变，重拉工作区。 */
  onReload: () => void
}

export function createLayoutSaver(options: LayoutSaverOptions) {
  const state = ref<StructureSaveState>('idle')
  const countdown = ref(SAVE_COUNTDOWN_SECONDS)
  const error = shallowRef<SaveErrorClassification | null>(null)

  let pending: CanvasLayout = {}
  // 在途批次：请求返回前 pending 已清空，这期间再拖同一对象要能查到旧锚点，否则第一批位移会丢
  let inFlight: CanvasLayout = {}
  let saving = false
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let countdownTimer: ReturnType<typeof setInterval> | null = null
  // 「布局已保存」短暂停留后归位，避免状态条长期停在已保存
  let savedTimer: ReturnType<typeof setTimeout> | null = null
  // 版本切换后旧请求的结果作废
  let generation = 0

  function clearSaveTimer() {
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = null
  }

  function stopCountdown() {
    if (countdownTimer !== null) clearInterval(countdownTimer)
    countdownTimer = null
  }

  function stopSavedReset() {
    if (savedTimer !== null) clearTimeout(savedTimer)
    savedTimer = null
  }

  function arm() {
    clearSaveTimer()
    saveTimer = setTimeout(() => void flush(), SAVE_DELAY_MS)
  }

  async function flush(): Promise<void> {
    clearSaveTimer()
    if (saving || Object.keys(pending).length === 0) return
    const batch = pending
    const token = generation
    pending = {}
    inFlight = batch
    saving = true
    stopCountdown()
    state.value = 'saving'
    error.value = null
    let retry = true
    try {
      const result = await options.save(batch)
      if (token !== generation) return
      options.onSaved(result, Object.keys(batch).filter((key) => !(key in pending)))
      if (Object.keys(pending).length) {
        state.value = 'pending'
      } else {
        state.value = 'saved'
        stopSavedReset()
        savedTimer = setTimeout(() => {
          if (state.value === 'saved') state.value = 'idle'
        }, SAVED_RESET_MS)
      }
    } catch (cause) {
      if (token !== generation) return
      const classified = classifySaveError(cause)
      retry = !classified.permanent
      // 422 的批次永远过不了校验，回排会污染之后每一次保存
      if (!classified.discard) pending = { ...batch, ...pending }
      state.value = 'error'
      error.value = classified
      if (classified.reload) options.onReload()
    } finally {
      if (token === generation) {
        saving = false
        inFlight = {}
        // 在途期间新排的定时器触发时会因 saving 直接返回，这里补排一次
        if (retry && Object.keys(pending).length > 0 && saveTimer === null) arm()
      }
    }
  }

  /** 键已带 l1: / l2: 前缀。每次拖动都重新开始 3 秒倒计时。 */
  function schedule(positions: CanvasLayout) {
    if (Object.keys(positions).length === 0) return
    Object.assign(pending, positions)
    stopSavedReset()
    state.value = 'pending'
    error.value = null
    countdown.value = SAVE_COUNTDOWN_SECONDS
    stopCountdown()
    countdownTimer = setInterval(() => {
      countdown.value = Math.max(1, countdown.value - 1)
    }, 1000)
    arm()
  }

  /** 尚未落盘的坐标（待保存优先，其次在途）。 */
  function unsaved(key: string): CanvasPosition | undefined {
    return pending[key] ?? inFlight[key]
  }

  /**
   * 版本切换：旧版本的待保存键对新版本必然 422，直接丢弃。
   * 因 404 重拉而换版时保留错误态，状态条继续提示「发布版本已更新，已刷新」。
   */
  function reset() {
    generation += 1
    clearSaveTimer()
    stopCountdown()
    stopSavedReset()
    pending = {}
    inFlight = {}
    saving = false
    if (error.value?.reload) return
    state.value = 'idle'
    error.value = null
  }

  /** 离开页面（标签停用、卸载、页面隐藏）时不再等倒计时，立即提交。 */
  function flushNow() {
    stopCountdown()
    void flush()
  }

  function dispose() {
    clearSaveTimer()
    stopCountdown()
    stopSavedReset()
    void flush()
  }

  return { state, countdown, error, schedule, flush, flushNow, unsaved, reset, dispose }
}

export type LayoutSaver = ReturnType<typeof createLayoutSaver>
