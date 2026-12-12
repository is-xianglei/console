<script setup lang="ts">
import { computed, markRaw, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Background, Controls, VueFlow, type Edge, type Node, type NodeMouseEvent, type Viewport } from '@xyflow/vue'
import {
  CHAIN_COLUMNS,
  collectChainNeighborhood,
  fitChainViewport,
  INSTANCE_HUB_ID,
  layoutChain,
  type ChainGuide,
  type GovernanceChain,
} from '../../chain-model'
import ChainEdge from './chain-edge.vue'
import ChainHeader from './chain-header.vue'
import ChainNode from './chain-node.vue'
import type { ChainFlowEdgeData, ChainFlowNodeData, ChainHeaderData } from './types'

defineOptions({ name: 'GovernanceChainPanorama' })

/** chain 为 null：上游查询还没有结果，显示骨架。 */
const props = defineProps<{
  chain: GovernanceChain | null
  /** 后台刷新在途：标题右侧显示「同步中」 */
  refreshing: boolean
}>()

const emit = defineEmits<{
  openPending: [logId: number]
}>()

/** 只读画布：不能拖、不能连、不能框选；滚轮留给整页滚动，拖拽平移与触控板捏合缩放保留。 */
const READONLY = {
  nodesDraggable: false,
  nodesConnectable: false,
  elementsSelectable: false,
  edgesReconnectable: false,
  edgesFocusable: false,
  selectionKeyCode: null,
  zoomOnScroll: false,
  panOnScroll: false,
  zoomOnDoubleClick: false,
  preventScrolling: false,
  panOnDrag: true,
} as const

const nodeTypes = { chain: markRaw(ChainNode), header: markRaw(ChainHeader) }
const edgeTypes = { chain: markRaw(ChainEdge) }

const highlight = shallowRef<Set<string> | null>(null)
const layout = computed(() => (props.chain ? layoutChain(props.chain.nodes) : null))
const hubIds = new Set([INSTANCE_HUB_ID])

const flowNodes = computed<Array<Node<ChainFlowNodeData, 'chain'> | Node<ChainHeaderData, 'header'>>>(() => {
  const chain = props.chain
  const placed = layout.value
  if (!chain || !placed) return []
  const active = highlight.value
  const headers = placed.headers.map((header) => ({
    id: `header:${header.column}`,
    type: 'header' as const,
    position: { x: header.x, y: header.y },
    data: { label: CHAIN_COLUMNS[header.column]!.name, count: chain.columnCounts[header.column] ?? 0 },
    focusable: false,
  }))
  const nodes = chain.nodes.map((node) => ({
    id: node.id,
    type: 'chain' as const,
    position: placed.positions.get(node.id) ?? { x: 0, y: 0 },
    data: { node, highlighted: !!active?.has(node.id), dimmed: !!active && !active.has(node.id) },
  }))
  return [...headers, ...nodes]
})

const flowEdges = computed<Array<Edge<ChainFlowEdgeData, 'chain'>>>(() => {
  const chain = props.chain
  if (!chain) return []
  const active = highlight.value
  return chain.edges.map((edge) => {
    const highlighted = !!active?.has(edge.from) && !!active.has(edge.to)
    return {
      id: edge.id,
      type: 'chain' as const,
      source: edge.from,
      target: edge.to,
      data: { kind: edge.kind, highlighted, dimmed: !!active && !highlighted },
    }
  })
})

// ===== 视口：按容器宽度贴合，高度跟着内容走 =====
const canvasRef = ref<HTMLElement | null>(null)
const canvasWidth = ref(0)
const viewport = ref<Viewport>({ x: 16, y: 16, zoom: 1 })
const fitted = computed(() => (layout.value ? fitChainViewport(layout.value.bbox, canvasWidth.value) : null))

watch(fitted, (next) => {
  if (next && canvasWidth.value > 0) viewport.value = { x: next.x, y: next.y, zoom: next.zoom }
}, { immediate: true })

let observer: ResizeObserver | null = null
watch(canvasRef, (el) => {
  observer?.disconnect()
  observer = null
  if (!el) return
  observer = new ResizeObserver(() => {
    // KeepAlive 停用时容器宽度为 0，保持原视口，回来后再算
    if (el.clientWidth > 0) canvasWidth.value = el.clientWidth
  })
  observer.observe(el)
}, { flush: 'post' })

onBeforeUnmount(() => observer?.disconnect())

// 数据刷新后节点集合变了，失效的高亮清掉
watch(() => props.chain, (chain) => {
  const active = highlight.value
  if (!active || !chain) return
  const ids = new Set(chain.nodes.map((node) => node.id))
  if ([...active].some((id) => !ids.has(id))) highlight.value = null
})

// ===== 交互 =====
/** 必须挂 node-click：只读画布上没有它，xyflow 会给节点加 pointer-events: none，节点里的悬停提示也会失效。 */
function onNodeClick({ node }: NodeMouseEvent) {
  if (node.type !== 'chain' || !props.chain) return
  const item = (node.data as ChainFlowNodeData).node
  highlight.value = collectChainNeighborhood(item.id, props.chain.edges, hubIds)
  if (item.kind === 'pending' && typeof item.refId === 'number') emit('openPending', item.refId)
}

function onGuideClick(guide: ChainGuide) {
  highlight.value = new Set(guide.nodeIds)
  emit('openPending', guide.pendingLogId)
}

function clearHighlight() {
  highlight.value = null
}
</script>

<template>
  <section :class="$style.group" aria-labelledby="governance-chain-title">
    <div :class="$style.groupHeader">
      <h2 id="governance-chain-title" :class="$style.groupTitle">执行链 · 从数据到动作</h2>
      <span v-if="refreshing" :class="$style.syncing" role="status">
        <UIcon name="i-lucide-loader-circle" class="animate-spin" aria-hidden="true" />同步中
      </span>
    </div>

    <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
      <div v-if="chain && fitted" ref="canvasRef" :class="$style.canvas" :style="{ height: `${fitted.height}px` }">
        <VueFlow
          v-model:viewport="viewport"
          :nodes="flowNodes"
          :edges="flowEdges"
          :node-types="nodeTypes"
          :edge-types="edgeTypes"
          :min-zoom="0.4"
          :max-zoom="1.5"
          :pro-options="{ hideAttribution: true }"
          v-bind="READONLY"
          :class="$style.flow"
          aria-label="执行链：数据采集到动作执行"
          @node-click="onNodeClick"
          @pane-click="clearHighlight"
        >
          <Background :gap="20" :size="1" />
          <Controls :show-interactive="false" position="bottom-right" />
        </VueFlow>
      </div>
      <div v-else :class="$style.state" aria-busy="true">
        <USkeleton :class="$style.skeleton" />
      </div>

      <div v-if="chain" :class="$style.guides">
        <span :class="$style.guidesLabel">链路导读</span>
        <span v-if="!chain.guides.length" :class="$style.guidesLabel">暂无卡在审批的环节，链路畅通。</span>
        <!-- 标题与原因并排（照参考），截断时悬停看全文 -->
        <UButton
          v-for="guide in chain.guides"
          :key="guide.id"
          icon="i-lucide-hand-metal"
          color="warning"
          variant="soft"
          size="xs"
          :title="`${guide.title} · ${guide.sub}`"
          :class="$style.guide"
          @click="onGuideClick(guide)"
        >
          <span :class="$style.guideTitle">{{ guide.title }}</span>
          <span :class="$style.guideSub">{{ guide.sub }}</span>
        </UButton>
      </div>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
