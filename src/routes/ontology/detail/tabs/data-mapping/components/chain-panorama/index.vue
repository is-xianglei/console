<script setup lang="ts">
import { computed, markRaw, ref, shallowRef, useId, watch } from 'vue'
import { Background, Controls, VueFlow, setupVueFlow, type Edge, type Node, type NodeMouseEvent } from '@xyflow/vue'
import { useResizeObserver } from '@vueuse/core'
import ChainNode from '../chain-node/index.vue'
import ChainEdge from '../chain-edge/index.vue'
import type { ChainEdgeData, ChainNodeData, ChainTone } from '../chain-node/types'
import {
  REVIEW_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  buildChainModel,
  collectNeighborhood,
  formatCount,
  isReviewIssue,
  layoutChain,
  qualityPercent,
  resolveChainNodeClick,
  type MappingDataset,
  type MappingRow,
} from '../../mapping-model'

defineOptions({ name: 'OntologyMappingChainPanorama' })

const props = defineProps<{
  rows: MappingRow[]
  /** 当前 URL 选中的元素 key，用于从清单切过来时保持高亮。 */
  selectedKey: string | null
}>()

const emit = defineEmits<{
  selectElement: [key: string]
  previewDataset: [datasetId: string]
}>()

const NODE_W = 220
const NODE_H = 62
const NODE_GAP = 12
const COLUMN_X = 340
const HEADER_Y = 16
/** fitView 的 padding 按像素解释，写数字会被当成 0.12px。 */
const FIT_PADDING = { top: '24px', bottom: '24px', left: '32px', right: '32px' } as const

/** 画布只读：不拖节点、不连线；保留平移与双指缩放，滚轮留给页面滚动。 */
const VIEW = {
  nodesDraggable: false,
  nodesConnectable: false,
  nodesFocusable: true,
  edgesFocusable: false,
  edgesReconnectable: false,
  elementsSelectable: false,
  selectNodesOnDrag: false,
  connectOnClick: false,
  panOnDrag: true,
  panOnScroll: false,
  zoomOnScroll: false,
  zoomOnPinch: true,
  zoomOnDoubleClick: false,
  preventScrolling: true,
  deleteKeyCode: null,
  selectionKeyCode: null,
  multiSelectionKeyCode: null,
  zoomActivationKeyCode: null,
  panActivationKeyCode: null,
} as const

const nodeTypes = { chain: markRaw(ChainNode) }
const edgeTypes = { chain: markRaw(ChainEdge) }

/** 同页可能有多张图，store 按实例隔离。 */
const flowId = `onto-mapping-chain-${useId().replace(/[^\w-]/g, '')}`
const { fitView } = setupVueFlow({ id: flowId })

const model = computed(() => buildChainModel(props.rows))

const containerWidth = ref(0)

/** 列距随画布宽度拉开：全宽画布下链路更舒展，窄容器回落到默认间距。 */
const columnX = computed(() => {
  const width = containerWidth.value
  return width > 0 ? Math.max(COLUMN_X, Math.min(900, width - NODE_W - 96)) : COLUMN_X
})

const layout = computed(() => layoutChain(model.value, {
  columnX: columnX.value,
  nodeHeight: NODE_H,
  gap: NODE_GAP,
  headerHeight: HEADER_Y,
}))

/** 图很高时封顶，超出部分交给画布平移。 */
const canvasHeight = computed(() => Math.min(1000, Math.max(320, layout.value.height + 48)))

const datasetById = computed(() => {
  const map = new Map<string, MappingDataset>()
  for (const row of props.rows) {
    for (const dataset of row.datasets) map.set(dataset.id, dataset)
  }
  return map
})

const rowByKey = computed(() => new Map(props.rows.map((row) => [row.key, row] as const)))

/** 点击节点后高亮整条直接上下游；点空白复位。 */
const activeKey = ref<string | null>(null)
const members = computed(() => {
  const key = activeKey.value ?? props.selectedKey
  return key ? collectNeighborhood(key, model.value.links) : null
})

const isEmpty = computed(() => model.value.mappedCount === 0)

function datasetCard(id: string): Pick<ChainNodeData, 'title' | 'sub' | 'badge' | 'tone'> {
  const datasetId = id.replace(/^dataset:/, '')
  const dataset = datasetById.value.get(datasetId)
  if (!dataset) return { title: datasetId, sub: '', badge: null, tone: 'muted' }
  const quality = qualityPercent(dataset.quality)
  const parts = [dataset.sourceLabel]
  if (dataset.rows != null) parts.push(`${formatCount(dataset.rows)} 行`)
  if (quality != null) parts.push(`质量 ${quality}%`)
  return {
    title: dataset.name,
    sub: parts.join(' · '),
    badge: isReviewIssue(dataset.review) ? REVIEW_LABEL[dataset.review] : null,
    tone: isReviewIssue(dataset.review) ? 'error' : 'muted',
  }
}

function elementCard(key: string): Pick<ChainNodeData, 'title' | 'sub' | 'badge' | 'tone'> {
  const row = rowByKey.value.get(key)
  if (!row) return { title: key, sub: '', badge: null, tone: 'muted' }
  return {
    title: row.name,
    sub: `实例 ${formatCount(row.instanceCount)} 条 · 字段 ${row.mappedFields}/${row.totalFields}`,
    badge: STATUS_LABEL[row.status],
    tone: STATUS_TONE[row.status] as ChainTone,
  }
}

const flowNodes = shallowRef<Node<ChainNodeData, 'chain'>[]>([])
const flowEdges = shallowRef<Edge<ChainEdgeData, 'chain'>[]>([])

/** 受控模式：高亮变化重建数组写回，节点对象不能原地改。 */
function rebuild() {
  const highlight = members.value
  const positions = layout.value.positions
  flowNodes.value = model.value.nodes.map((node) => {
    const card = node.kind === 'dataset' ? datasetCard(node.id) : elementCard(node.id)
    return {
      id: node.id,
      type: 'chain',
      position: positions[node.id] ?? { x: 0, y: 0 },
      width: NODE_W,
      height: NODE_H,
      draggable: false,
      ariaRole: 'button',
      ariaLabel: `${card.title} ${card.badge ?? ''}`.trim(),
      data: {
        ...card,
        kind: node.kind,
        highlighted: highlight ? highlight.has(node.id) : false,
        dimmed: highlight ? !highlight.has(node.id) : false,
      },
    }
  })
  flowEdges.value = model.value.links.map((link, index) => {
    const hot = highlight ? highlight.has(link.source) && highlight.has(link.target) : false
    return {
      id: `edge:${index}:${link.source}->${link.target}`,
      source: link.source,
      target: link.target,
      type: 'chain',
      data: { highlighted: hot, dimmed: Boolean(highlight) && !hot },
    }
  })
}

watch([model, layout, members], rebuild, { immediate: true })

const canvasRef = ref<HTMLElement | null>(null)
let rafId = 0

function syncViewport() {
  const element = canvasRef.value
  if (element) containerWidth.value = element.clientWidth
  cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(() => {
    void fitView({ padding: FIT_PADDING, maxZoom: 1, minZoom: 0.25 })
  })
}

function onNodeClick({ node }: NodeMouseEvent) {
  activeKey.value = node.id
  const kind = typeof node.data?.kind === 'string' ? node.data.kind : undefined
  const action = resolveChainNodeClick({ id: node.id, kind })
  if (action?.type === 'preview-dataset') emit('previewDataset', action.id)
  else if (action?.type === 'select-element') emit('selectElement', action.key)
}

// 节点测量完成后再贴合视口，否则初次 fit 用的是空尺寸
function onNodesInitialized() {
  syncViewport()
}

useResizeObserver(canvasRef, syncViewport)
watch(model, syncViewport, { flush: 'post' })

watch(() => props.selectedKey, (key) => {
  if (key) activeKey.value = key
})
</script>

<template>
  <div :class="$style.wrap">
    <UEmpty
      v-if="isEmpty"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-waypoints"
      title="暂无数据流"
      description="当前发布版本还没有可见的映射链路，配置并发布映射后会在这里呈现数据资产流入本体的全景。"
    />
    <div v-else ref="canvasRef" :class="$style.canvas" :style="{ height: `${canvasHeight}px` }">
      <VueFlow
        :id="flowId"
        :nodes="flowNodes"
        :edges="flowEdges"
        :node-types="nodeTypes"
        :edge-types="edgeTypes"
        :min-zoom="0.25"
        :max-zoom="1.4"
        fit-view
        :fit-view-options="{ padding: FIT_PADDING, maxZoom: 1, minZoom: 0.25 }"
        :pro-options="{ hideAttribution: true }"
        v-bind="VIEW"
        :class="$style.flow"
        @nodes-initialized="onNodesInitialized"
        @node-click="onNodeClick"
        @pane-click="activeKey = null"
      >
        <Background :gap="20" :size="1" color="var(--border-subtle)" />
        <Controls :show-interactive="false" position="bottom-right" />
        <template #node-chain="nodeProps">
          <ChainNode v-bind="nodeProps" />
        </template>
        <template #edge-chain="edgeProps">
          <ChainEdge v-bind="edgeProps" />
        </template>
      </VueFlow>
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
