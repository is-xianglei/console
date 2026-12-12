<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import cytoscape, { type Core } from 'cytoscape'
import { usePreferredReducedMotion, useResizeObserver } from '@vueuse/core'
import { useConsoleStore } from '@/stores/console'
import type { VersionNode } from '@/interfaces/ontology/model'
import {
  EVOLUTION_STAGE_LABEL,
  VERSION_STAGE_COLOR,
  VERSION_STAGE_LABEL,
  layoutVersionLanes,
  versionStepText,
  type EvolutionStage,
  type VersionLaneNode,
} from '../version-tree'
import {
  CURRENT_TAG_ID,
  buildElements,
  curvePath,
  layoutBounds,
  minimapPoint,
  nodeTone,
  type VersionGraphScheme,
} from './graph-model'
import { buildVersionGraphStyle, readPalette } from './graph-style'

/**
 * 版本演化图（cytoscape）：发布版排成主干，草稿/试跑在上下分支展开。
 * 可平移、滚轮缩放，左上角小地图，点版本聚焦并选中（v-model:selected）。
 * playback 打开时底部多一条回放控制：逐个版本出现，镜头跟着最新版本走。
 */
defineOptions({ name: 'OntologyVersionGraph' })

const props = withDefaults(defineProps<{
  versions: VersionNode[]
  currentReleaseId: number | null
  /** evolution = 总览三档配色；versions = 历史版本弹窗五档配色 */
  scheme?: VersionGraphScheme
  playback?: boolean
  minHeight?: number
  /** 给了就在选中版本时显示一个跳转按钮，点击 emit open */
  openLabel?: string
}>(), {
  scheme: 'evolution',
  playback: false,
  minHeight: 200,
  openLabel: undefined,
})

const selected = defineModel<number | null>('selected', { default: null })
const emit = defineEmits<{ open: [id: number] }>()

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
const bounds = computed(() => layoutBounds(layout.value))
/** 版本、阶段或试跑状态变了才重建画布；轮询拿到同样的数据不打断用户 */
const signature = computed(() => nodes.value
  .map((item) => `${item.id}:${item.stage}:${item.node.lifecycle_status}:${item.node.parent_version_id ?? ''}`)
  .join('|'))

const visibleStep = ref(0)
const playing = ref(false)
const mode = ref<'focus' | 'full'>('full')
const hoveredId = ref<number | null>(null)
const extent = ref<{ x: number; y: number; width: number; height: number } | null>(null)
const currentHalo = ref<{ left: string; top: string; width: string; height: string } | null>(null)

let stepTimer: ReturnType<typeof setTimeout> | undefined
let finishTimer: ReturnType<typeof setTimeout> | undefined
let frame = 0

function animated(): boolean {
  return reducedMotion.value !== 'reduce'
}

function stageName(item: VersionLaneNode): string {
  return props.scheme === 'evolution' ? EVOLUTION_STAGE_LABEL[item.evolution] : VERSION_STAGE_LABEL[item.stage]
}

/** 节点提示：版本号 · 阶段 · 自定义标签（照参考 VersionEvolutionCard 节点的 title）。 */
function nodeTip(item: VersionLaneNode): string {
  return [item.node.version_number, stageName(item), item.node.version_label].filter(Boolean).join(' · ')
}

const selectedItem = computed(() => (selected.value ? nodeById.value.get(selected.value) ?? null : null))

/** 状态栏：回放时常驻，文案照参考 VersionEvolutionCard 的 statusText；历史版本弹窗里只显示悬停或选中的版本。 */
const statusText = computed(() => {
  const id = hoveredId.value ?? selected.value
  const item = id ? nodeById.value.get(id) : undefined
  if (item) return nodeTip(item)
  if (!props.playback) return ''
  if (visibleStep.value === 0) return '准备播放 · 逐步回看真实版本演化'
  if (mode.value === 'full' && visibleStep.value >= total.value) return `已加载完整版本结构 · ${total.value} 个快照节点`
  const current = nodes.value[Math.min(visibleStep.value, total.value) - 1]
  return current ? versionStepText(current, versionById.value) : '版本演化已就绪'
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

function focusNode(id: number, animate = true) {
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
    if (!instance || !instance.width() || !instance.height()) {
      currentHalo.value = null
      return
    }
    const box = instance.extent()
    extent.value = { x: box.x1, y: box.y1, width: box.w, height: box.h }
    const current = instance.nodes('.stage-current, .current').first()
    if (current.empty() || current.hidden() || current.hasClass('dimmed')) {
      currentHalo.value = null
      return
    }
    const position = current.renderedPosition()
    const diameter = current.renderedOuterWidth() + 10 * instance.zoom()
    currentHalo.value = {
      left: `${position.x}px`,
      top: `${position.y}px`,
      width: `${diameter}px`,
      height: `${diameter}px`,
    }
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
      const element = instance.getElementById(String(item.id))
      element.toggleClass('hidden', index >= step)
      element.toggleClass('dimmed', mode.value === 'focus' && item.col < latestCol - FOCUS_WINDOW)
      if (item.stage === 'current') instance.getElementById(CURRENT_TAG_ID).toggleClass('hidden', index >= step)
    })
  })
  syncExtent()
}

function applyHighlight() {
  const instance = cy.value
  if (!instance) return
  instance.batch(() => {
    instance.nodes().forEach((element) => {
      element.toggleClass('selected', element.id() === String(selected.value))
      element.toggleClass('hovered', element.id() === String(hoveredId.value))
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
    instance.add(buildElements(layout.value, props.scheme))
  })
  applyVisibility()
  applyHighlight()
  // 等容器量出尺寸再适配；被 KeepAlive 停用时宽度为 0，等 ResizeObserver 再补
  requestAnimationFrame(() => {
    if (selected.value) focusNode(selected.value, false)
    else {
      // 首次打开以 100% 居中
      const instance = cy.value
      if (instance && instance.width()) {
        const visible = instance.nodes(':visible')
        if (!visible.empty()) {
          const box = visible.boundingBox({})
          const zoom = 1
          moveTo({ zoom, pan: { x: instance.width() / 2 - zoom * (box.x1 + box.x2) / 2, y: instance.height() / 2 - zoom * (box.y1 + box.y2) / 2 } }, false)
        } else {
          fit(false)
        }
      } else {
        fit(false)
      }
    }
    syncExtent()
  })
}

function applyTheme() {
  const instance = cy.value
  const element = containerRef.value
  if (!instance || !element) return
  instance.style(buildVersionGraphStyle(readPalette(element), props.scheme))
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

function selectNode(id: number) {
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

// ===== 小地图（照参考：始终显示；点击跳到该处并退出聚焦、清掉选中；Enter / 空格适应画布） =====

const EVOLUTION_COLOR: Record<EvolutionStage, string> = {
  draft: 'var(--text-dim)',
  trial: 'var(--status-warning)',
  release: 'var(--ui-primary)',
}

function miniColor(item: VersionLaneNode): string {
  return props.scheme === 'evolution' ? EVOLUTION_COLOR[item.evolution] : VERSION_STAGE_COLOR[item.stage]
}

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
  const target = event.currentTarget as HTMLElement | null
  if (!instance || !target) return
  const rect = target.getBoundingClientRect()
  const { x, y } = minimapPoint(bounds.value, { x: rect.left, y: rect.top, width: rect.width, height: rect.height }, event.clientX, event.clientY)
  mode.value = 'full'
  selected.value = null
  const zoom = instance.zoom()
  moveTo({ zoom, pan: { x: instance.width() / 2 - zoom * x, y: instance.height() / 2 - zoom * y } }, true)
}

// ===== 生命周期 =====

onMounted(() => {
  const element = containerRef.value
  if (!element) return
  const instance = cytoscape({
    container: element,
    style: buildVersionGraphStyle(readPalette(element), props.scheme),
    layout: { name: 'preset' },
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    autoungrabify: true,
    autounselectify: true,
    boxSelectionEnabled: false,
  })
  instance.on('tap', 'node', (event) => {
    const id = event.target.id() as string
    if (id !== CURRENT_TAG_ID) selectNode(Number(id))
  })
  instance.on('tap', (event) => {
    if (event.target === instance) selected.value = null
  })
  instance.on('mouseover', 'node', (event) => {
    const id = event.target.id() as string
    if (id === CURRENT_TAG_ID) return
    hoveredId.value = Number(id)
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
      <div ref="containerRef" :class="$style.canvas" role="img" aria-label="本体版本分支演化图"></div>

      <!-- 仅光晕呼吸，节点与文字保持稳定；位置复用画布视口同步。 -->
      <div v-if="currentHalo" :class="$style.currentHalo" :style="currentHalo" aria-hidden="true">
        <span :class="$style.currentHaloGlow"></span>
      </div>

      <div
        :class="$style.minimap"
        role="button"
        tabindex="0"
        title="小地图 · 点击跳转"
        aria-label="版本演化小地图，点击跳转"
        @pointerdown.stop="onMinimapPointer"
        @keydown.enter.prevent="fitAll"
        @keydown.space.prevent="fitAll"
      >
        <svg :viewBox="viewBox" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path
            v-for="edge in minimapEdges"
            :key="edge.id"
            :d="edge.d"
            :class="$style.miniEdge"
            :data-scheme="scheme"
            :data-kind="edge.kind"
          />
          <circle
            v-for="item in minimapNodes"
            :key="item.id"
            :cx="item.position.x"
            :cy="item.position.y"
            :r="item.node.node_kind === 'release' ? 9 : 7"
            :data-tone="nodeTone(item, scheme)"
            :style="{ fill: miniColor(item) }"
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
      </div>

      <div :class="$style.zoom">
        <UTooltip text="放大" :content="{ side: 'left' }">
          <UButton icon="i-lucide-plus" color="neutral" variant="ghost" size="xs" square aria-label="放大版本演化图" @click="zoomBy(1.25)" />
        </UTooltip>
        <UTooltip text="缩小" :content="{ side: 'left' }">
          <UButton icon="i-lucide-minus" color="neutral" variant="ghost" size="xs" square aria-label="缩小版本演化图" @click="zoomBy(0.8)" />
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
      <UTooltip text="单步推进">
        <UButton icon="i-lucide-step-forward" label="单步" color="neutral" variant="ghost" size="xs" :disabled="visibleStep >= total" @click="stepForward" />
      </UTooltip>
      <UTooltip text="聚焦当前发布">
        <UButton icon="i-lucide-focus" label="聚焦" color="neutral" :variant="mode === 'focus' ? 'soft' : 'ghost'" size="xs" @click="showFocus" />
      </UTooltip>
      <UTooltip text="展示完整结构">
        <UButton icon="i-lucide-maximize" label="全貌" color="neutral" :variant="mode === 'full' ? 'soft' : 'ghost'" size="xs" @click="showFull" />
      </UTooltip>
      <UTooltip text="重置演示">
        <UButton icon="i-lucide-rotate-ccw" color="neutral" variant="ghost" size="xs" square aria-label="重置版本演化演示" @click="reset" />
      </UTooltip>
      <UProgress :model-value="visibleStep" :max="total" size="xs" :class="$style.progress" aria-label="回放进度" />
      <span :class="$style.stepLabel">{{ visibleStep }} / {{ total }}</span>
    </footer>
  </div>
</template>

<style module src="./index.module.css"></style>
