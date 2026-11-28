<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import cytoscape, { type Core } from 'cytoscape'
import { usePreferredReducedMotion, useResizeObserver } from '@vueuse/core'
import { useConsoleStore } from '@/stores/console'
import type { VersionNode } from '@/interfaces/ontology/model'
import {
  layoutVersionLanes,
  promotedTargets,
  versionStageLabel,
  versionStepText,
  type VersionLaneNode,
} from '../version-tree'
import { CURRENT_TAG_ID, buildElements, curvePath, layoutBounds } from './graph-model'
import { buildVersionGraphStyle, readPalette } from './graph-style'

/**
 * 版本演化图（cytoscape）：发布版排成主干，草稿/试跑在上下分支展开。
 * 可平移、滚轮缩放，左上角小地图，点版本聚焦并选中（v-model:selected）。
 * playback 打开时底部多一条回放控制：逐个版本出现，镜头跟着最新版本走。
 */
defineOptions({ name: 'OntologyVersionGraph' })

const props = withDefaults(defineProps<{
  versions: VersionNode[]
  currentReleaseId: string | null
  playback?: boolean
  minHeight?: number
  /** 给了就在选中版本时显示一个跳转按钮，点击 emit open */
  openLabel?: string
}>(), {
  playback: false,
  minHeight: 200,
  openLabel: undefined,
})

const selected = defineModel<string | null>('selected', { default: null })
const emit = defineEmits<{ open: [id: string] }>()

const STEP_MS = 900
const FIT_PADDING = 28
const FIT_MAX_ZOOM = 1.15
const FOCUS_ZOOM = 1
const MIN_ZOOM = 0.3
const MAX_ZOOM = 2.5
/** 回放聚焦时只保留最近几列清晰，更早的版本淡下去 */
const FOCUS_WINDOW = 6

const store = useConsoleStore()
const reducedMotion = usePreferredReducedMotion()

const containerRef = ref<HTMLElement | null>(null)
const cy = shallowRef<Core | null>(null)

const layout = computed(() => layoutVersionLanes(props.versions, props.currentReleaseId))
const nodes = computed(() => layout.value.nodes)
const total = computed(() => nodes.value.length)
const nodeById = computed(() => new Map(nodes.value.map((item) => [item.id, item])))
const versionById = computed(() => new Map(props.versions.map((node) => [node.id, node])))
const promoted = computed(() => promotedTargets(props.versions))
const bounds = computed(() => layoutBounds(layout.value))
/** 版本、阶段或试跑状态变了才重建画布；轮询拿到同样的数据不打断用户 */
const signature = computed(() => nodes.value
  .map((item) => `${item.id}:${item.stage}:${item.node.lifecycle_status}:${item.node.parent_version_id ?? ''}`)
  .join('|'))

const visibleStep = ref(0)
const playing = ref(false)
const mode = ref<'focus' | 'full'>('full')
const hoveredId = ref<string | null>(null)
const extent = ref<{ x: number; y: number; width: number; height: number } | null>(null)

let stepTimer: ReturnType<typeof setTimeout> | undefined
let finishTimer: ReturnType<typeof setTimeout> | undefined
let frame = 0

function animated(): boolean {
  return reducedMotion.value !== 'reduce'
}

function nodeTip(item: VersionLaneNode): string {
  const label = item.node.version_label || item.node.description
  return [item.node.version_number, versionStageLabel(item.stage, promoted.value.get(item.id)), label].filter(Boolean).join(' · ')
}

const selectedItem = computed(() => (selected.value ? nodeById.value.get(selected.value) ?? null : null))

const statusText = computed(() => {
  const id = hoveredId.value ?? selected.value
  const item = id ? nodeById.value.get(id) : undefined
  if (item) return nodeTip(item)
  if (!props.playback || visibleStep.value === 0) return ''
  if (mode.value === 'full' && visibleStep.value >= total.value) return `${total.value} 个版本`
  const current = nodes.value[Math.min(visibleStep.value, total.value) - 1]
  return current ? versionStepText(current, versionById.value) : ''
})

// ===== 视口 =====

interface Viewport {
  zoom: number
  pan: { x: number; y: number }
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function moveTo(target: Viewport, animate: boolean) {
  const instance = cy.value
  if (!instance) return
  instance.stop()
  if (animate && animated()) instance.animate({ zoom: target.zoom, pan: target.pan }, { duration: 320, easing: 'ease-out-cubic' })
  else instance.viewport(target)
}

/** 适应画布：把可见版本放进视口中央，只有一两个版本时不放大成大圆。 */
function fit(animate = true) {
  const instance = cy.value
  if (!instance) return
  const width = instance.width()
  const height = instance.height()
  const visible = instance.nodes(':visible')
  if (!width || !height || visible.empty()) return
  const box = visible.boundingBox({})
  const zoom = clampZoom(Math.min(
    (width - FIT_PADDING * 2) / Math.max(box.w, 1),
    (height - FIT_PADDING * 2) / Math.max(box.h, 1),
    FIT_MAX_ZOOM,
  ))
  moveTo({ zoom, pan: { x: width / 2 - zoom * (box.x1 + box.x2) / 2, y: height / 2 - zoom * (box.y1 + box.y2) / 2 } }, animate)
}

function focusNode(id: string, animate = true) {
  const instance = cy.value
  const item = nodeById.value.get(id)
  if (!instance || !item || !instance.width()) return
  const zoom = Math.max(instance.zoom(), FOCUS_ZOOM)
  moveTo({ zoom, pan: { x: instance.width() / 2 - zoom * item.position.x, y: instance.height() / 2 - zoom * item.position.y } }, animate)
}

function zoomBy(factor: number) {
  const instance = cy.value
  if (!instance) return
  const level = clampZoom(instance.zoom() * factor)
  const renderedPosition = { x: instance.width() / 2, y: instance.height() / 2 }
  instance.stop()
  if (animated()) instance.animate({ zoom: { level, renderedPosition } }, { duration: 160 })
  else instance.zoom({ level, renderedPosition })
}

function syncExtent() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const instance = cy.value
    if (!instance || !instance.width()) return
    const box = instance.extent()
    extent.value = { x: box.x1, y: box.y1, width: box.w, height: box.h }
  })
}

// ===== 元素状态 =====

function applyVisibility() {
  const instance = cy.value
  if (!instance) return
  const list = nodes.value
  const step = Math.min(visibleStep.value, list.length)
  const latestCol = step > 0 ? list[step - 1].col : 0
  instance.batch(() => {
    list.forEach((item, index) => {
      const element = instance.getElementById(item.id)
      element.toggleClass('hidden', index >= step)
      element.toggleClass('dimmed', mode.value === 'focus' && item.col < latestCol - FOCUS_WINDOW)
      if (item.stage === 'current') instance.getElementById(CURRENT_TAG_ID).toggleClass('hidden', index >= step)
    })
  })
}

function applyHighlight() {
  const instance = cy.value
  if (!instance) return
  instance.batch(() => {
    instance.nodes().forEach((element) => {
      element.toggleClass('selected', element.id() === selected.value)
      element.toggleClass('hovered', element.id() === hoveredId.value)
    })
  })
}

function rebuild() {
  const instance = cy.value
  if (!instance) return
  stopTimers()
  playing.value = false
  mode.value = 'full'
  visibleStep.value = total.value
  if (selected.value && !nodeById.value.has(selected.value)) selected.value = null
  instance.batch(() => {
    instance.elements().remove()
    instance.add(buildElements(layout.value))
  })
  applyVisibility()
  applyHighlight()
  // 等容器量出尺寸再适配；被 KeepAlive 停用时宽度为 0，等 ResizeObserver 再补
  requestAnimationFrame(() => {
    if (selected.value) focusNode(selected.value, false)
    else fit(false)
    syncExtent()
  })
}

function applyTheme() {
  const instance = cy.value
  const element = containerRef.value
  if (!instance || !element) return
  instance.style(buildVersionGraphStyle(readPalette(element)))
}

// ===== 回放 =====

function stopTimers() {
  clearTimeout(stepTimer)
  clearTimeout(finishTimer)
}

function pause() {
  playing.value = false
  stopTimers()
}

function tick() {
  if (visibleStep.value >= total.value) {
    playing.value = false
    finishTimer = setTimeout(showFull, STEP_MS)
    return
  }
  stepTimer = setTimeout(() => {
    visibleStep.value += 1
    tick()
  }, STEP_MS)
}

function play() {
  if (!total.value) return
  stopTimers()
  selected.value = null
  mode.value = 'focus'
  if (visibleStep.value >= total.value) visibleStep.value = 1
  playing.value = true
  tick()
}

function stepForward() {
  pause()
  selected.value = null
  mode.value = 'focus'
  visibleStep.value = Math.min(visibleStep.value + 1, total.value)
}

function showFocus() {
  pause()
  const step = Math.min(visibleStep.value, total.value)
  const target = nodes.value.slice(0, step).find((item) => item.stage === 'current') ?? nodes.value[step - 1] ?? nodes.value[total.value - 1]
  if (!target) return
  mode.value = 'focus'
  if (selected.value === target.id) focusNode(target.id)
  else selected.value = target.id
}

function showFull() {
  pause()
  selected.value = null
  mode.value = 'full'
  visibleStep.value = total.value
  void nextTick(() => fit())
}

function reset() {
  pause()
  selected.value = null
  mode.value = 'focus'
  visibleStep.value = 0
  const first = nodes.value[0]
  if (first) focusNode(first.id)
}

function selectNode(id: string) {
  pause()
  if (visibleStep.value < total.value) visibleStep.value = total.value
  mode.value = 'focus'
  if (selected.value === id) focusNode(id)
  else selected.value = id
}

function fitAll() {
  mode.value = 'full'
  selected.value = null
  fit()
}

// ===== 小地图 =====

const minimapNodes = computed(() => nodes.value.slice(0, visibleStep.value))
const minimapEdges = computed(() => {
  const shown = new Set(minimapNodes.value.map((item) => item.id))
  return layout.value.edges
    .filter((edge) => shown.has(edge.source) && shown.has(edge.target))
    .map((edge) => ({
      id: edge.id,
      kind: edge.kind,
      d: curvePath(nodeById.value.get(edge.source)!.position, nodeById.value.get(edge.target)!.position),
    }))
})
const viewBox = computed(() => `${bounds.value.x} ${bounds.value.y} ${bounds.value.width} ${bounds.value.height}`)

function onMinimapPointer(event: PointerEvent) {
  const instance = cy.value
  const target = event.currentTarget as SVGSVGElement | null
  if (!instance || !target) return
  const rect = target.getBoundingClientRect()
  const x = bounds.value.x + ((event.clientX - rect.left) / rect.width) * bounds.value.width
  const y = bounds.value.y + ((event.clientY - rect.top) / rect.height) * bounds.value.height
  const zoom = instance.zoom()
  moveTo({ zoom, pan: { x: instance.width() / 2 - zoom * x, y: instance.height() / 2 - zoom * y } }, true)
}

// ===== 生命周期 =====

onMounted(() => {
  const element = containerRef.value
  if (!element) return
  const instance = cytoscape({
    container: element,
    style: buildVersionGraphStyle(readPalette(element)),
    layout: { name: 'preset' },
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    autoungrabify: true,
    autounselectify: true,
    boxSelectionEnabled: false,
  })
  instance.on('tap', 'node', (event) => {
    const id = event.target.id() as string
    if (id !== CURRENT_TAG_ID) selectNode(id)
  })
  instance.on('tap', (event) => {
    if (event.target === instance) selected.value = null
  })
  instance.on('mouseover', 'node', (event) => {
    const id = event.target.id() as string
    if (id === CURRENT_TAG_ID) return
    hoveredId.value = id
    element.style.cursor = 'pointer'
  })
  instance.on('mouseout', 'node', () => {
    hoveredId.value = null
    element.style.cursor = ''
  })
  instance.on('viewport', syncExtent)
  cy.value = instance
  rebuild()
})

onBeforeUnmount(() => {
  stopTimers()
  cancelAnimationFrame(frame)
  cy.value?.destroy()
  cy.value = null
})

watch(signature, rebuild)

watch(visibleStep, (step) => {
  applyVisibility()
  if (mode.value === 'focus' && step > 0 && !selected.value) {
    const latest = nodes.value[Math.min(step, total.value) - 1]
    if (latest) focusNode(latest.id)
  }
})

watch(mode, applyVisibility)

watch(selected, (id) => {
  applyHighlight()
  if (id && nodeById.value.has(id)) {
    if (visibleStep.value < total.value) visibleStep.value = total.value
    focusNode(id)
  }
})

watch(hoveredId, applyHighlight)

// 主题切换后 data-theme 已落到 html 上，再读一次令牌
watch(() => store.state.theme, () => requestAnimationFrame(applyTheme), { flush: 'post' })

let lastSize = ''
useResizeObserver(containerRef, (entries) => {
  const rect = entries[0]?.contentRect
  const instance = cy.value
  if (!rect || !instance || !rect.width) return
  const size = `${Math.round(rect.width)}x${Math.round(rect.height)}`
  if (size === lastSize) return
  lastSize = size
  instance.resize()
  if (selected.value) focusNode(selected.value, false)
  else if (!playing.value) fit(false)
  syncExtent()
})
</script>

<template>
  <div :class="$style.root">
    <div :class="$style.stage" :style="{ minHeight: `${minHeight}px` }">
      <div ref="containerRef" :class="$style.canvas" role="img" aria-label="版本演化图"></div>

      <svg
        v-if="total > 1"
        :class="$style.minimap"
        :viewBox="viewBox"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        @pointerdown.stop="onMinimapPointer"
      >
        <path v-for="edge in minimapEdges" :key="edge.id" :d="edge.d" :class="[$style.miniEdge, edge.kind === 'merge' && $style.miniMerge]" />
        <circle
          v-for="item in minimapNodes"
          :key="item.id"
          :cx="item.position.x"
          :cy="item.position.y"
          :r="item.node.node_kind === 'release' ? 9 : 7"
          :class="$style.miniNode"
          :data-stage="item.stage"
        />
        <rect
          v-if="extent"
          :x="extent.x"
          :y="extent.y"
          :width="extent.width"
          :height="extent.height"
          rx="6"
          :class="$style.miniViewport"
        />
      </svg>

      <div :class="$style.zoom">
        <UTooltip text="放大" :content="{ side: 'left' }">
          <UButton icon="i-lucide-plus" color="neutral" variant="ghost" size="xs" square aria-label="放大" @click="zoomBy(1.25)" />
        </UTooltip>
        <UTooltip text="缩小" :content="{ side: 'left' }">
          <UButton icon="i-lucide-minus" color="neutral" variant="ghost" size="xs" square aria-label="缩小" @click="zoomBy(0.8)" />
        </UTooltip>
        <UTooltip text="适应画布" :content="{ side: 'left' }">
          <UButton icon="i-lucide-maximize-2" color="neutral" variant="ghost" size="xs" square aria-label="适应画布" @click="fitAll" />
        </UTooltip>
      </div>

      <div v-if="statusText" :class="$style.status" role="status" aria-live="polite">
        <span :class="$style.statusText">{{ statusText }}</span>
        <UButton
          v-if="openLabel && selectedItem && !hoveredId"
          :label="openLabel"
          trailing-icon="i-lucide-arrow-right"
          color="primary"
          variant="link"
          size="xs"
          :class="$style.statusAction"
          @click="emit('open', selectedItem.id)"
        />
      </div>

      <!-- 画布里的版本对读屏和键盘不可见，这里给一份等价的按钮列表 -->
      <ul class="sr-only" aria-label="版本列表">
        <li v-for="item in nodes" :key="item.id">
          <button type="button" :aria-pressed="selected === item.id" @click="selectNode(item.id)">{{ nodeTip(item) }}</button>
        </li>
      </ul>
    </div>

    <footer v-if="playback && total > 1" :class="$style.footer">
      <UButton
        :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
        :label="playing ? '暂停' : '播放'"
        color="primary"
        variant="ghost"
        size="xs"
        @click="playing ? pause() : play()"
      />
      <UButton icon="i-lucide-step-forward" label="单步" color="neutral" variant="ghost" size="xs" :disabled="visibleStep >= total" @click="stepForward" />
      <UButton icon="i-lucide-focus" label="聚焦" color="neutral" :variant="mode === 'focus' ? 'soft' : 'ghost'" size="xs" @click="showFocus" />
      <UButton icon="i-lucide-maximize" label="全貌" color="neutral" :variant="mode === 'full' ? 'soft' : 'ghost'" size="xs" @click="showFull" />
      <UTooltip text="重置">
        <UButton icon="i-lucide-rotate-ccw" color="neutral" variant="ghost" size="xs" square aria-label="重置回放" @click="reset" />
      </UTooltip>
      <UProgress :model-value="visibleStep" :max="total" size="xs" :class="$style.progress" aria-label="回放进度" />
      <span :class="$style.stepLabel">{{ visibleStep }} / {{ total }}</span>
    </footer>
  </div>
</template>

<style module src="./index.module.css"></style>
