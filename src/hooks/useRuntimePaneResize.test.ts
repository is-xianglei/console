import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useRuntimePaneResize } from './useRuntimePaneResize'

function setup() {
  const width = ref(934)
  const panel = { getSize: vi.fn(() => 421), resize: vi.fn() }
  const controls = useRuntimePaneResize(width, () => panel)
  const runtime = () => controls.splitItems.value[1]
  return { ...controls, width, panel, runtime }
}

describe('工作台分屏尺寸', () => {
  it('为对话和分隔条留出 400px，空间不足时禁用分屏', () => {
    const { width, splitAvailable, runtime } = setup()
    expect(runtime()).toMatchObject({ sizeUnit: 'px', defaultSize: 356, minSize: 320, maxSize: 534 })
    width.value = 720
    expect(splitAvailable.value).toBe(true)
    expect(runtime()).toMatchObject({ defaultSize: 320, maxSize: 320 })
    width.value = 719
    expect(splitAvailable.value).toBe(false)
    width.value = 1600
    expect(runtime()?.maxSize).toBe(720)
  })

  it('只在结束拖拽时保存像素宽度，窗口临时变窄后恢复偏好', () => {
    const { onDragging, width, runtime, panel, resetWidth } = setup()
    onDragging(0, true)
    expect(runtime()?.defaultSize).toBe(356)
    onDragging(0, false)
    expect(runtime()?.defaultSize).toBe(421)
    width.value = 752
    expect(runtime()?.defaultSize).toBe(352)
    width.value = 934
    expect(runtime()?.defaultSize).toBe(421)
    resetWidth()
    expect(panel.resize).toHaveBeenCalledWith(356)
    expect(runtime()?.defaultSize).toBe(356)
  })

  it('普通方向键由 USplitter 调整，保留加速、边界和复位快捷键', () => {
    const { keyboardResizeBy, width, panel, resizeWithKeyboard } = setup()
    const press = (key: string, shiftKey = false) => {
      const preventDefault = vi.fn()
      resizeWithKeyboard({ key, shiftKey, preventDefault } as unknown as KeyboardEvent)
      return preventDefault
    }
    expect(press('ArrowLeft')).not.toHaveBeenCalled()
    expect(panel.resize).not.toHaveBeenCalled()
    expect(keyboardResizeBy.value * width.value / 100).toBeCloseTo(16)
    expect(press('ArrowRight', true)).toHaveBeenCalled()
    press('ArrowLeft', true)
    press('Home')
    press('End')
    press('Enter')
    expect(panel.resize.mock.calls).toEqual([[373], [469], [320], [720], [356]])
  })
})
