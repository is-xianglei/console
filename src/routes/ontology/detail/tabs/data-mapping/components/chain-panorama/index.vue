<script setup lang="ts">
import { computed, markRaw, ref, shallowRef, useId, watch } from 'vue'
import {
  Background,
  Controls,
  VueFlow,
  setupVueFlow,
  type Edge,
  type Node,
  type NodeDragEvent,
  type NodeMouseEvent,
} from '@xyflow/vue'
import { useResizeObserver } from '@vueuse/core'
import ChainNode from '../chain-node/index.vue'
import ChainEdge from '../chain-edge/index.vue'
import ChainHeader from '../chain-header/index.vue'
import type { ChainEdgeData, ChainHeaderData, ChainNodeData } from '../chain-node/types'
import {
  REVIEW_LABEL,
  STATUS_COLOR,
  STATUS_LABEL,
  buildChainModel,
  chainColumnCounts,
  collectNeighborhood,
  formatCount,
  isReviewIssue,
  layoutChain,
  qualityPercent,
  readChainPositions,
  resolveChainNodeClick,
  writeChainPositions,
  type ChainPositions,
  type MappingDataset,
  type MappingRow,
} from '../../mapping-model'

defineOptions({ name: 'OntologyMappingChainPanorama' })

const props = defineProps<{
  ontologyId: number
  rows: MappingRow[]
  /** 当前 URL 选中的元素 key：只高亮它自己，不带上下游。 */
  selectedKey: string | null
}>()

const emit = defineEmits<{
  selectElement: [key: string]
  previewDataset: [datasetId: number]
}>()

const NODE_W = 220
const NODE_H = 62
const NODE_GAP = 12
const COLUMN_X = 340
/** 列头贴顶，节点从列头下方开始排。 */
const HEADER_Y = 0
const HEADER_H = 24
const FIRST_NODE_Y = 48
/** fitView 的 padding 按像素解释，写数字会被当成 0.12px。 */
const FIT_PADDING = { top: '24px', bottom: '24px', left: '32px', right: '32px' } as const

/** 节点可拖动微调布局（拖节点调位置、拖空白平移）；不连线；画布上滚轮缩放，不透传给页面滚动。 */
const VIEW = {
  nodesDraggable: true,
  nodesConnectable: false,
  nodesFocusable: true,
  edgesFocusable: false,
  edgesReconnectable: false,
  elementsSelectable: false,
  selectNodesOnDrag: false,
  connectOnClick: false,
  panOnDrag: true,
  panOnScroll: false,
  zoomOnScroll: true,
  zoomOnPinch: true,
  zoomOnDoubleClick: false,
  preventScrolling: true,
  deleteKeyCode: null,
  selectionKeyCode: null,
  multiSelectionKeyCode: null,
  zoomActivationKeyCode: null,
  panActivationKeyCode: null,
} as const

const nodeTypes = { chain: markRaw(ChainNode), header: markRaw(ChainHeader) }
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
  headerHeight: FIRST_NODE_Y,
}))

const columnCounts = computed(() => chainColumnCounts(model.value))

/** 拖动后的位置按本体记在 localStorage，优先于自动布局；刷新或再次进入时保持手动调整。 */
const dragPositions = shallowRef<ChainPositions>(readChainPositions(props.ontologyId))
watch(() => props.ontologyId, (id) => {
  dragPositions.value = readChainPositions(id)
})

const datasetById = computed(() => {
  const map = new Map<number, MappingDataset>()
  for (const row of props.rows) {
    for (const dataset of row.datasets) map.set(dataset.id, dataset)
  }
  return map
})

const rowByKey = computed(() => new Map(props.rows.map((row) => [row.key, row] as const)))

/** 只有点了节点才高亮整条直接上下游；点空白复位。 */
const activeKey = ref<string | null>(null)
const members = computed(() => (activeKey.value ? collectNeighborhood(activeKey.value, model.value.links) : null))

const isEmpty = computed(() => model.value.mappedCount === 0)

function datasetCard(id: string): Pick<ChainNodeData, 'title' | 'sub' | 'badge' | 'tone'> {
  const datasetId = id.replace(/^dataset:/, '')
  const dataset = datasetById.value.get(Number(datasetId))
  if (!dataset) return { title: datasetId, sub: '', badge: null, tone: 'neutral' }
  const quality = qualityPercent(dataset.quality)
  const parts = [dataset.sourceLabel]
  if (dataset.rows != null) parts.push(`${formatCount(dataset.rows)} 行`)
  if (quality != null) parts.push(`质量 ${quality}%`)
  return {
    title: dataset.name,
    sub: parts.join(' · '),
    badge: isReviewIssue(dataset.review) ? REVIEW_LABEL[dataset.review] : null,
    tone: 'error',
  }
}

function elementCard(key: string): Pick<ChainNodeData, 'title' | 'sub' | 'badge' | 'tone'> {
  const row = rowByKey.value.get(key)
  if (!row) return { title: key, sub: '', badge: null, tone: 'neutral' }
  return {
    title: row.name,
    sub: `实例 ${formatCount(row.instanceCount)} 条 · 字段 ${row.mappedFields}/${row.totalFields}`,
    badge: STATUS_LABEL[row.status],
    tone: STATUS_COLOR[row.status],
  }
}

type FlowNode = Node<ChainNodeData, 'chain'> | Node<ChainHeaderData, 'header'>

const flowNodes = shallowRef<FlowNode[]>([])
const flowEdges = shallowRef<Edge<ChainEdgeData, 'chain'>[]>([])

function headerNode(id: string, x: number, data: ChainHeaderData): Node<ChainHeaderData, 'header'> {
  return {
    id,
    type: 'header',
    position: { x, y: HEADER_Y },
    width: NODE_W,
    height: HEADER_H,
    draggable: false,
    selectable: false,
    focusable: false,
    data,
  }
}

/** 高亮变化时重建数组写回，节点对象不能原地改；拖过的节点沿用拖后的位置。 */
function rebuild() {
  const highlight = members.value
  const positions = layout.value.positions
  const dragged = dragPositions.value
  const headers = [
    headerNode('header:dataset', 0, { label: '来源数据资产', count: columnCounts.value.datasets }),
    headerNode('header:element', columnX.value, { label: '本体元素', count: columnCounts.value.elements }),
  ]
  const cards = model.value.nodes.map((node): Node<ChainNodeData, 'chain'> => {
    const card = node.kind === 'dataset' ? datasetCard(node.id) : elementCard(node.id)
    return {
      id: node.id,
      type: 'chain',
      position: dragged[node.id] ?? positions[node.id] ?? { x: 0, y: 0 },
      width: NODE_W,
      height: NODE_H,
      ariaRole: 'button',
      ariaLabel: `${card.title} ${card.badge ?? ''}`.trim(),
      data: {
        ...card,
        kind: node.kind,
        highlighted: Boolean(highlight?.has(node.id)) || props.selectedKey === node.id,
        dimmed: highlight ? !highlight.has(node.id) : false,
      },
    }
  })
  flowNodes.value = [...headers, ...cards]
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

watch([model, layout, members, () => props.selectedKey], rebuild, { immediate: true })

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
  if (node.type !== 'chain') return
  activeKey.value = node.id
  const kind = typeof node.data?.kind === 'string' ? node.data.kind : undefined
  const action = resolveChainNodeClick({ id: node.id, kind })
  if (action?.type === 'preview-dataset') emit('previewDataset', action.id)
  else if (action?.type === 'select-element') emit('selectElement', action.key)
}

/** 拖动只调布局，不重新贴合视口；松手时记下位置。 */
function onNodeDragStop({ node }: NodeDragEvent) {
  if (node.type !== 'chain') return
  const next = { ...dragPositions.value, [node.id]: { x: node.position.x, y: node.position.y } }
  dragPositions.value = next
  writeChainPositions(props.ontologyId, next)
}

// 节点测量完成后再贴合视口，否则初次 fit 用的是空尺寸
function onNodesInitialized() {
  syncViewport()
}

useResizeObserver(canvasRef, syncViewport)
watch(model, syncViewport, { flush: 'post' })
</script>

<template>
  <div :class="$style.wrap">
    <UEmpty
      v-if="isEmpty"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-waypoints"
      title="暂无数据流"
      description="当前发布版本尚未建立可见的映射链路；完成映射配置并发布后，这里会呈现数据资产流入本体的全景。"
    />
    <div v-else ref="canvasRef" :class="$style.canvas">
      <VueFlow
        :id="flowId"
        v-model:nodes="flowNodes"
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
        @node-drag-stop="onNodeDragStop"
        @pane-click="activeKey = null"
      >
        <Background :gap="20" :size="1" color="var(--border-subtle)" />
        <Controls :show-interactive="false" position="bottom-right" />
        <template #node-chain="nodeProps">
          <ChainNode v-bind="nodeProps" />
        </template>
        <template #node-header="nodeProps">
          <ChainHeader v-bind="nodeProps" />
        </template>
        <template #edge-chain="edgeProps">
          <ChainEdge v-bind="edgeProps" />
        </template>
      </VueFlow>
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
