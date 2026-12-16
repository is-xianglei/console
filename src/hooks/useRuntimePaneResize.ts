import { computed, type Ref } from 'vue'
import { useStorage } from '@vueuse/core'

const DEFAULT_WIDTH = 356
const MIN_RUNTIME_WIDTH = 320
const MAX_RUNTIME_WIDTH = 720
const MIN_CONVERSATION_WIDTH = 390
const HANDLE_WIDTH = 10
const MIN_SPLIT_WIDTH = MIN_RUNTIME_WIDTH + MIN_CONVERSATION_WIDTH + HANDLE_WIDTH

interface RuntimePanel {
  getSize(): number
  resize(size: number): void
}

export function useRuntimePaneResize(width: Ref<number>, getPanel: () => RuntimePanel | undefined) {
  // 沿用原来的像素偏好。窗口变窄时只限制当前布局，不覆盖用户上次拖出的宽度。
  const preferredWidth = useStorage('hyperreal-runtime-pane-width', DEFAULT_WIDTH, undefined, {
    writeDefaults: false,
    listenToStorageChanges: false,
  })
  const splitAvailable = computed(() => !width.value || width.value >= MIN_SPLIT_WIDTH)
  const splitItems = computed(() => {
    const available = width.value ? width.value - MIN_CONVERSATION_WIDTH - HANDLE_WIDTH : MAX_RUNTIME_WIDTH
    const maxSize = Math.max(MIN_RUNTIME_WIDTH, Math.min(MAX_RUNTIME_WIDTH, available))
    const preferred = Number.isFinite(preferredWidth.value) && preferredWidth.value > 0
      ? preferredWidth.value
      : DEFAULT_WIDTH
    return [
      { id: 'workbench-conversation' },
      {
        id: 'workbench-runtime',
        sizeUnit: 'px' as const,
        defaultSize: Math.min(maxSize, Math.max(MIN_RUNTIME_WIDTH, preferred)),
        minSize: MIN_RUNTIME_WIDTH,
        maxSize,
      },
    ]
  })

  // USplitter 的键盘步长以百分比配置，保留原来的 16px。
  const keyboardResizeBy = computed(() => 16 / (width.value || MIN_SPLIT_WIDTH) * 100)

  function saveWidth() {
    const size = getPanel()?.getSize()
    if (size) preferredWidth.value = Math.round(size)
  }

  function onDragging(_index: number, dragging: boolean) {
    if (!dragging) saveWidth()
  }

  function resetWidth() {
    preferredWidth.value = DEFAULT_WIDTH
    getPanel()?.resize(DEFAULT_WIDTH)
  }

  function resizeWithKeyboard(event: KeyboardEvent) {
    const runtime = getPanel()
    if (!runtime) return
    // 普通方向键由 USplitter 处理，保留原有以右栏为基准的快捷键。
    if (event.key === 'Enter') {
      event.preventDefault()
      resetWidth()
      return
    }
    if (event.key === 'Home') runtime.resize(MIN_RUNTIME_WIDTH)
    else if (event.key === 'End') runtime.resize(MAX_RUNTIME_WIDTH)
    else if (event.shiftKey && event.key === 'ArrowLeft') runtime.resize(runtime.getSize() + 48)
    else if (event.shiftKey && event.key === 'ArrowRight') runtime.resize(runtime.getSize() - 48)
    else return
    event.preventDefault()
  }

  return { splitAvailable, splitItems, keyboardResizeBy, onDragging, resetWidth, resizeWithKeyboard, saveWidth }
}
