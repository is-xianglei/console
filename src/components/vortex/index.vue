<script setup lang="ts">
/**
 * Vortex — 固定机位的粒子龙卷风，放在品牌区背后做氛围。
 *
 * props 沿用原组件的「滑杆单位」（像素、0..10 档位），在这里统一换算成引擎单位。
 * 只有数量与形状变化才重建缓冲区；颜色、速度、亮度等由引擎每帧读取，下一帧生效。
 * 系统开启「减少动画」时画面静止。
 */
import { usePreferredReducedMotion } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import {
  COMET_GLOW_MAX,
  COMET_SPEED_MAX,
  DOT_GLOW_MAX,
  DOT_SIZE_SCALE,
  LINE_GLOW_MAX,
  PX_PER_WORLD,
  createVortex,
  type VortexApi,
  type VortexConfig,
} from './engine'

defineOptions({ name: 'Vortex' })

interface LineOptions {
  count: number
  color: string
  glow: number
}
interface DotOptions {
  count: number
  size: number
  color: string
  glow: number
  flicker: number
}
interface CometOptions {
  count: number
  speed: number
  color: string
  glow: number
  tail: number
  delay: number
  collide: number
}
interface RepelOptions {
  radius: number
  strength: number
}

const LINE_DEFAULTS: LineOptions = { count: 240, color: '#ffffff', glow: 10 }
const DOT_DEFAULTS: DotOptions = { count: 8000, size: 20, color: '#ffffff', glow: 10, flicker: 10 }
const COMET_DEFAULTS: CometOptions = { count: 10, speed: 6, color: '#F9731A', glow: 6, tail: 19, delay: 8, collide: 6 }
const REPEL_DEFAULTS: RepelOptions = { radius: 60, strength: 10 }

const props = withDefaults(
  defineProps<{
    background?: string
    /** 顶部半径（px）。 */
    topRadius?: number
    /** 收腰半径（px）。 */
    waistRadius?: number
    /** 收腰位置，从顶部往下量的百分比。 */
    waistPosition?: number
    /** 底部半径（px）。 */
    bottomRadius?: number
    /** 总共旋转的圈数。 */
    twist?: number
    zoom?: number
    /** 镜头横向平移，占画面宽度的百分比，正值往右。 */
    offsetX?: number
    /** 镜头纵向平移，占画面高度的百分比，正值往下。 */
    offsetY?: number
    speed?: number
    direction?: 'right' | 'left'
    lineOptions?: Partial<LineOptions>
    dots?: boolean
    dotOptions?: Partial<DotOptions>
    comets?: boolean
    cometOptions?: Partial<CometOptions>
    repel?: boolean
    repelOptions?: Partial<RepelOptions>
  }>(),
  {
    background: '#000000',
    topRadius: 380,
    waistRadius: 53,
    waistPosition: 50,
    bottomRadius: 1150,
    twist: 3,
    zoom: 75,
    offsetX: 0,
    offsetY: 0,
    speed: 10,
    direction: 'right',
    lineOptions: () => ({}),
    dots: true,
    dotOptions: () => ({}),
    comets: true,
    cometOptions: () => ({}),
    repel: false,
    repelOptions: () => ({}),
  },
)

const containerRef = useTemplateRef<HTMLDivElement>('container')
const canvasRef = useTemplateRef<HTMLCanvasElement>('canvas')
const reducedMotion = usePreferredReducedMotion()

const config = computed<VortexConfig>(() => {
  // 调用方可能只传一组里的部分字段，逐组叠在默认值上，缺字段会算出 NaN 半径。
  const line = { ...LINE_DEFAULTS, ...props.lineOptions }
  const dot = { ...DOT_DEFAULTS, ...props.dotOptions }
  const comet = { ...COMET_DEFAULTS, ...props.cometOptions }
  const repel = { ...REPEL_DEFAULTS, ...props.repelOptions }
  const flowDir = props.direction === 'left' ? -1 : 1
  return {
    floorRadius: props.bottomRadius / PX_PER_WORLD,
    waistRadius: props.waistRadius / PX_PER_WORLD,
    crownRadius: props.topRadius / PX_PER_WORLD,
    // prop 从顶部往下量，形体从底部往上量，这里翻转。
    waistAt: 1 - props.waistPosition / 100,
    twist: props.twist,
    zoom: props.zoom,
    shiftX: props.offsetX / 100,
    shiftY: props.offsetY / 100,
    flowDir,
    flowSpeed: (props.speed / 100) * flowDir,
    lineCount: line.count,
    lineColor: line.color,
    lineGlow: (line.glow / 10) * LINE_GLOW_MAX,
    showDots: props.dots,
    dotCount: dot.count,
    dotSize: dot.size / DOT_SIZE_SCALE,
    dotColor: dot.color,
    dotGlow: (dot.glow / 10) * DOT_GLOW_MAX,
    dotFlicker: dot.flicker / 10,
    showComets: props.comets,
    cometCount: comet.count,
    cometSpeed: (comet.speed / 10) * COMET_SPEED_MAX,
    cometColor: comet.color,
    cometGlow: (comet.glow / 10) * COMET_GLOW_MAX,
    cometTail: comet.tail,
    cometDelay: comet.delay,
    collideForce: comet.collide / 10,
    hoverRepel: props.repel,
    repelRadius: repel.radius,
    repelStrength: repel.strength,
    running: reducedMotion.value !== 'reduce',
  }
})

// 只有决定「有多少东西、长在什么形状上」的字段需要重建；其余字段改了重建只会白白重播入场。
const buildKey = computed(() => {
  const c = config.value
  return JSON.stringify([
    c.floorRadius,
    c.waistRadius,
    c.crownRadius,
    c.waistAt,
    c.twist,
    c.lineCount,
    c.showDots,
    c.dotCount,
    c.showComets,
    c.cometCount,
    c.cometTail,
  ])
})

let api: VortexApi | null = null

onMounted(() => {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return
  try {
    api = createVortex(canvas, container, () => config.value)
  } catch (err) {
    // WebGL 不可用（被禁用、上下文用尽、软件渲染）时退回透明画布，不影响页面。
    console.warn('[Vortex] init failed:', err)
  }
})

watch(buildKey, () => api?.rebuild())

onBeforeUnmount(() => {
  api?.dispose()
  api = null
})
</script>

<template>
  <div ref="container" :class="$style.root" :style="{ background: props.background }" aria-hidden="true">
    <canvas ref="canvas" :class="$style.canvas"></canvas>
  </div>
</template>

<style module>
.root {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
