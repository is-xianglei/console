<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { getInstanceByDom, type ECElementEvent, type ECharts } from 'echarts/core'
import type { EChartsOption } from 'echarts'
import { EChart, useChartTheme } from '@/components'
import type { NetworkGraphEdge, NetworkGraphNode, NetworkOntologySection } from '@/interfaces/ontology/model'
import { buildNetworkGraphOption, isNetworkViewPin, type NetworkCanvasHighlight } from '../../network-graph-option'
import {
  NETWORK_VIEW_INSETS,
  clusterLayout,
  fitLayoutToViewport,
  networkViewBox,
  relaxForClearance,
  type Point,
} from '../../network-model'
import type { NetworkCanvasApi } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkCanvas' })

const props = defineProps<{
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  sections: Pick<NetworkOntologySection, 'id' | 'name'>[]
  colors: Map<number, string>
  highlight: NetworkCanvasHighlight
  selectedNodeId?: string
}>()

const emit = defineEmits<{ select: [nodeId: string]; clear: [] }>()

interface View {
  zoom: number
  center: [number, number]
}

const ZOOM_MIN = 0.04
const ZOOM_MAX = 4
const FOCUS_ZOOM = 1.35
/** 拖动分栏时画布尺寸连续变化，布局（含碰撞消解）等停下来再算。 */
const RESIZE_SETTLE_MS = 150
/** 按下到松开移动超过这个距离算平移，不当作点空白取消选中。 */
const CLICK_SLOP = 4
/** 同参考：节点不超过这个数用 SVG（文字清晰），超过改用 canvas。 */
const RENDERER_CANVAS_THRESHOLD = 120

const theme = useChartTheme()
const hostRef = ref<HTMLElement | null>(null)
const viewport = shallowRef<{ width: number; height: number } | null>(null)
const arranged = shallowRef<{ positions: Map<string, Point>; center: [number, number] } | null>(null)
const zoom = ref(1)

// 用户平移 / 缩放后的视图只存在 echarts 实例里；重建 option 时读回来，避免选中、高亮变化让视图跳回原位。
let userRoamed = false
let boundChart: ECharts | null = null
let pointerDown: { x: number; y: number } | null = null
let settleTimer: ReturnType<typeof setTimeout> | undefined

function measure() {
  const host = hostRef.value
  if (!host) return
  const width = Math.round(host.clientWidth)
  const height = Math.round(host.clientHeight)
  if (width <= 0 || height <= 0) return
  const current = viewport.value
  if (current && current.width === width && current.height === height) return
  clearTimeout(settleTimer)
  if (!current) {
    viewport.value = { width, height }
    return
  }
  settleTimer = setTimeout(() => { viewport.value = { width, height } }, RESIZE_SETTLE_MS)
}

useResizeObserver(hostRef, measure)

const renderer = computed(() => (props.nodes.length > RENDERER_CANVAS_THRESHOLD ? 'canvas' : 'svg'))

// 只按节点 / 边 id 判断数据是否变化：分析结果叠加时数组会换新，但同一批节点不必重新布局。
const dataKey = computed(() => `${props.nodes.map((node) => node.id).join('\n')}\u0001${props.edges.map((edge) => edge.id).join('\n')}`)

watch([dataKey, viewport], () => {
  const size = viewport.value
  if (!size) {
    arranged.value = null
    return
  }
  const fitted = fitLayoutToViewport(clusterLayout(props.nodes, props.edges), size.width, size.height)
  const positions = relaxForClearance(fitted.positions, props.nodes, props.edges, { bounds: networkViewBox(size.width, size.height) })
  userRoamed = false
  arranged.value = { positions, center: fitted.center }
}, { immediate: true })

function readView(chart: ECharts): View | null {
  let series: { zoom?: unknown; center?: unknown } | undefined
  try {
    series = (chart.getOption() as { series?: Array<{ zoom?: unknown; center?: unknown }> }).series?.[0]
  } catch {
    // 实例刚被销毁时取不到 option，按未漫游处理。
    return null
  }
  const center = series?.center
  if (!Array.isArray(center) || center.length !== 2 || !center.every((value) => typeof value === 'number')) return null
  return { zoom: typeof series?.zoom === 'number' ? series.zoom : 1, center: [center[0], center[1]] }
}

function chartInstance(): ECharts | null {
  // EChart 组件不暴露实例，按 echarts 写在宿主元素上的实例标记取回。
  const dom = hostRef.value?.querySelector<HTMLElement>('[_echarts_instance_]')
  const chart = dom ? getInstanceByDom(dom) ?? null : null
  if (chart && chart !== boundChart) bindChart(chart)
  return chart
}

function bindChart(chart: ECharts) {
  boundChart = chart
  chart.on('click', (params: ECElementEvent) => {
    if (params.dataType !== 'node') return
    const id = (params.data as { id?: string } | undefined)?.id ?? params.name
    if (id && !isNetworkViewPin(id)) emit('select', id)
  })
  chart.on('graphroam', () => {
    userRoamed = true
    const view = readView(chart)
    if (view) zoom.value = view.zoom
  })
  const zr = chart.getZr()
  zr.on('mousedown', (event: { offsetX: number; offsetY: number }) => { pointerDown = { x: event.offsetX, y: event.offsetY } })
  zr.on('click', (event: { target?: unknown; offsetX: number; offsetY: number }) => {
    const start = pointerDown
    pointerDown = null
    if (event.target) return
    if (start && Math.hypot(event.offsetX - start.x, event.offsetY - start.y) > CLICK_SLOP) return
    emit('clear')
  })
}

const option = computed<EChartsOption>(() => {
  const size = viewport.value
  const layout = arranged.value
  if (!size || !layout) return {}
  const chart = userRoamed ? boundChart : null
  const view = (chart && readView(chart)) || { zoom: 1, center: layout.center }
  return buildNetworkGraphOption({
    theme: theme.value,
    nodes: props.nodes,
    edges: props.edges,
    sections: props.sections,
    colors: props.colors,
    highlight: props.highlight,
    selectedNodeId: props.selectedNodeId,
    positions: layout.positions,
    center: view.center,
    zoom: view.zoom,
    viewInsets: NETWORK_VIEW_INSETS,
    viewSize: size,
  })
})

// 实例在 EChart 挂载时创建；之后若被重建（例如渲染器变化）在下一次更新时重新绑定。
watch(option, () => void nextTick(chartInstance))

function applyView(view: View) {
  chartInstance()?.setOption({ series: [{ zoom: view.zoom, center: view.center }] })
}

const api: NetworkCanvasApi = {
  get zoom() {
    return zoom.value
  },
  zoomBy(factor) {
    const chart = chartInstance()
    const layout = arranged.value
    if (!chart || !layout) return
    const view = readView(chart) ?? { zoom: 1, center: layout.center }
    userRoamed = true
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.zoom * factor))
    zoom.value = next
    applyView({ zoom: next, center: view.center })
  },
  fit() {
    const layout = arranged.value
    if (!layout) return
    userRoamed = false
    zoom.value = 1
    applyView({ zoom: 1, center: layout.center })
  },
  focusNode(nodeId) {
    const chart = chartInstance()
    const target = arranged.value?.positions.get(nodeId)
    if (!chart || !target) return
    const view = readView(chart)
    userRoamed = true
    const next = Math.max(view?.zoom ?? 1, FOCUS_ZOOM)
    zoom.value = Math.min(next, ZOOM_MAX)
    applyView({ zoom: next, center: [target.x, target.y] })
  },
}

defineExpose({ ...api, zoom })

onMounted(() => {
  measure()
  chartInstance()
})

onBeforeUnmount(() => {
  clearTimeout(settleTimer)
  boundChart = null
})
</script>

<template>
  <div ref="hostRef" :class="$style.host">
    <EChart :option="option" :renderer="renderer" height="100%" label="本体网络画布" />
  </div>
</template>

<style module src="./index.module.css"></style>
