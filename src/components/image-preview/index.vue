<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { MIN_SCALE, ZOOM_STEP, fitTransform, wheelScale, zoomTransform, type ViewTransform } from './viewport'

defineOptions({ name: 'ImagePreview' })

const props = defineProps<{
  src: string
  label: string
  /** 图片原始尺寸，打开前已经加载好。 */
  width: number
  height: number
}>()

const open = defineModel<boolean>('open', { default: false })

const viewportRef = ref<HTMLElement | null>(null)
const view = ref<ViewTransform>({ scale: 1, x: 0, y: 0 })
const dragging = ref(false)
const minimumScale = ref(MIN_SCALE)
/** 用户缩放或拖动过：之后视口尺寸变化不再自动适配，免得打断查看。 */
let interacted = false
let drag: { pointerId: number; startX: number; startY: number; originX: number; originY: number } | null = null

/** 用布局尺寸而不是 getBoundingClientRect：弹窗打开时有缩放动画，量到的是缩小过的框。 */
function fit() {
  const el = viewportRef.value
  if (!el) return
  const next = fitTransform({ width: el.clientWidth, height: el.clientHeight }, { width: props.width, height: props.height })
  if (next) {
    minimumScale.value = Math.min(MIN_SCALE, next.scale)
    view.value = next
  }
}

function reset() {
  interacted = false
  fit()
}

watch(viewportRef, (el) => {
  if (el) reset()
}, { flush: 'post' })

watch(() => [props.src, props.width, props.height, open.value], () => {
  drag = null
  dragging.value = false
  if (open.value) void nextTick(reset)
})

useResizeObserver(viewportRef, () => {
  if (!interacted) fit()
})

function zoomAt(nextScale: number, clientX?: number, clientY?: number) {
  const el = viewportRef.value
  if (!el) return
  interacted = true
  const rect = el.getBoundingClientRect()
  const point = {
    x: clientX == null ? el.clientWidth / 2 : clientX - rect.left,
    y: clientY == null ? el.clientHeight / 2 : clientY - rect.top,
  }
  view.value = zoomTransform(view.value, nextScale, point, minimumScale.value)
}

function onWheel(event: WheelEvent) {
  zoomAt(wheelScale(view.value.scale, event.deltaY), event.clientX, event.clientY)
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  interacted = true
  drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: view.value.x, originY: view.value.y }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = true
}

function onPointerMove(event: PointerEvent) {
  const current = drag
  if (!current || current.pointerId !== event.pointerId) return
  view.value = {
    ...view.value,
    x: current.originX + event.clientX - current.startX,
    y: current.originY + event.clientY - current.startY,
  }
}

function endDrag(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return
  drag = null
  dragging.value = false
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === '+' || event.key === '=') {
    event.preventDefault()
    zoomAt(view.value.scale * ZOOM_STEP)
  } else if (event.key === '-') {
    event.preventDefault()
    zoomAt(view.value.scale / ZOOM_STEP)
  } else if (event.key === '0' || event.key === 'Home') {
    event.preventDefault()
    reset()
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="label"
    description="滚轮缩放，拖动平移；双击或点击适应窗口查看全图。"
    :ui="{ content: $style.content, body: $style.body }"
  >
    <template #close="{ ui }">
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭预览" :class="ui.close()" />
    </template>
    <template #body>
      <div
        ref="viewportRef"
        :class="[$style.viewport, dragging && $style.dragging]"
        role="region"
        :aria-label="`可缩放图片：${label}`"
        tabindex="0"
        @wheel.prevent="onWheel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="endDrag"
        @pointercancel="endDrag"
        @lostpointercapture="endDrag"
        @dblclick="reset"
        @keydown="onKeyDown"
      >
        <div
          :class="$style.stage"
          :style="{
            width: `${width}px`,
            height: `${height}px`,
            transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
          }"
        >
          <img :src="src" :alt="label" draggable="false" :class="$style.image" />
        </div>

        <div :class="$style.toolbar" @pointerdown.stop @dblclick.stop>
          <UTooltip text="缩小（-）">
            <UButton icon="i-lucide-minus" color="neutral" variant="ghost" size="xs" square aria-label="缩小" @click="zoomAt(view.scale / ZOOM_STEP)" />
          </UTooltip>
          <span :class="$style.percent">{{ view.scale < 0.01 ? (view.scale * 100).toFixed(2) : Math.round(view.scale * 100) }}%</span>
          <UTooltip text="放大（+）">
            <UButton icon="i-lucide-plus" color="neutral" variant="ghost" size="xs" square aria-label="放大" @click="zoomAt(view.scale * ZOOM_STEP)" />
          </UTooltip>
          <UTooltip text="适应窗口（0 / Home / 双击）">
            <UButton icon="i-lucide-maximize" color="neutral" variant="ghost" size="xs" square aria-label="适应窗口" @click="reset" />
          </UTooltip>
        </div>
      </div>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
