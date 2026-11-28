<script setup lang="ts">
import { computed, markRaw, provide, ref } from 'vue'
import {
  Background,
  Controls,
  MiniMap,
  Panel,
  VueFlow,
  setupVueFlow,
  type Connection,
  type EdgeMouseEvent,
  type FinalConnectionState,
  type InternalNode,
  type NodeMouseEvent,
} from '@xyflow/vue'
import { useToast } from '@nuxt/ui/composables'
import { MAPPING_CANVAS_KEY, type MappingCanvasContext } from '../../context'
import { computeHandleSides } from '../../handle-sides'
import {
  NODE_WIDTH,
  createEdge,
  describeEdge,
  estimateNodeHeight,
  validateConnection,
  type MappingEdge,
  type MappingNode,
  type MappingWire,
} from '../../mapping-model'
import CanvasEdge from '../canvas-edge/index.vue'
import CanvasNode from '../canvas-node/index.vue'

defineOptions({ name: 'MappingCanvas' })

const props = defineProps<{
  editable: boolean
  previewDatasetId: string | null
}>()

const emit = defineEmits<{
  preview: [datasetId: string]
  /** 节点拖动结束或自动布局后，位置需要落库。 */
  layout: []
}>()

const nodes = defineModel<MappingNode[]>('nodes', { required: true })
const edges = defineModel<MappingEdge[]>('edges', { required: true })

const toast = useToast()
const { fitView, setCenter, setViewport, getViewport } = setupVueFlow<MappingNode, MappingEdge>()
const wrapper = ref<HTMLElement | null>(null)

const nodeTypes = { dataset: markRaw(CanvasNode), object: markRaw(CanvasNode), relation: markRaw(CanvasNode) }
const edgeTypes = { mapping: markRaw(CanvasEdge) }

const nodeById = computed(() => new Map(nodes.value.map((node) => [node.id, node])))

// ===== 聚焦与压暗 =====
const focusedNodeId = ref<string | null>(null)
const focusedEdgeId = ref<string | null>(null)
const hoveredEdgeId = ref<string | null>(null)
const labelEdgeId = computed(() => hoveredEdgeId.value ?? focusedEdgeId.value)

function relatedNodeIds(nodeId: string): Set<string> {
  const ids = new Set([nodeId])
  for (const edge of edges.value) {
    if (edge.source === nodeId) ids.add(edge.target)
    else if (edge.target === nodeId) ids.add(edge.source)
  }
  return ids
}

const activeNodeIds = computed<Set<string> | null>(() => {
  const edgeId = labelEdgeId.value
  if (edgeId) {
    const edge = edges.value.find((item) => item.id === edgeId)
    return edge ? new Set([edge.source, edge.target]) : null
  }
  return focusedNodeId.value ? relatedNodeIds(focusedNodeId.value) : null
})

const activeEdgeIds = computed<Set<string> | null>(() => {
  if (labelEdgeId.value) return new Set([labelEdgeId.value])
  const nodeId = focusedNodeId.value
  if (!nodeId) return null
  return new Set(edges.value.filter((edge) => edge.source === nodeId || edge.target === nodeId).map((edge) => edge.id))
})

const connectedHandles = computed(() => {
  const keys = new Set<string>()
  for (const edge of edges.value) {
    keys.add(`${edge.source}:${edge.sourceHandle}`)
    keys.add(`${edge.target}:${edge.targetHandle}`)
  }
  return keys
})

const context: MappingCanvasContext = {
  editable: computed(() => props.editable),
  handleSides: computed(() => computeHandleSides(nodes.value, edges.value)),
  connectedHandles,
  activeNodeIds,
  activeEdgeIds,
  labelEdgeId,
  edgeLabel: (edgeId) => {
    const edge = edges.value.find((item) => item.id === edgeId)
    return edge ? describeEdge(edge, nodeById.value) : ''
  },
  previewDatasetId: computed(() => props.previewDatasetId),
  preview: (datasetId) => emit('preview', datasetId),
}
provide(MAPPING_CANVAS_KEY, context)

function clearFocus() {
  focusedNodeId.value = null
  focusedEdgeId.value = null
  hoveredEdgeId.value = null
}

// ===== 连线 =====
/**
 * xyflow 既用这个回调拦新连线，也用它校验 store 里已有的连线；
 * 已有连线不能按「目标端口已占用」判，否则加载时会被全部丢掉，历史不兼容的连线也保留下来标红。
 */
function isValidConnection(connection: MappingWire & { id?: string }): boolean {
  if (connection.id && edges.value.some((edge) => edge.id === connection.id)) return true
  return validateConnection(connection, nodeById.value, edges.value) === null
}

function onConnect(connection: Connection) {
  if (!props.editable) return
  const reason = validateConnection(connection, nodeById.value, edges.value)
  if (reason) {
    toast.add({ title: '无法连线', description: reason, color: 'warning', icon: 'i-lucide-unplug' })
    return
  }
  const id = `draft:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`
  edges.value = [...edges.value, createEdge(connection, nodeById.value, id)]
}

/** 拖到不合法的端口上松手时，isValidConnection 只会让连线消失，这里补一句原因。 */
function onConnectEnd({ connectionState }: { connectionState: FinalConnectionState }) {
  if (!props.editable || connectionState.isValid !== false) return
  const from = connectionState.fromHandle
  const to = connectionState.toHandle
  if (!from || !to) return
  const connection = from.type === 'source'
    ? { source: from.nodeId, sourceHandle: from.id ?? null, target: to.nodeId, targetHandle: to.id ?? null }
    : { source: to.nodeId, sourceHandle: to.id ?? null, target: from.nodeId, targetHandle: from.id ?? null }
  const reason = validateConnection(connection, nodeById.value, edges.value) ?? '请从数据集字段连到本体属性或关系外键'
  toast.add({ title: '无法连线', description: reason, color: 'warning', icon: 'i-lucide-unplug' })
}

function onDelete() {
  clearFocus()
}

// ===== 交互 =====
function onNodeClick({ node }: NodeMouseEvent<MappingNode>) {
  focusedNodeId.value = node.id
  focusedEdgeId.value = null
}

function onEdgeClick({ edge }: EdgeMouseEvent<MappingEdge>) {
  focusedEdgeId.value = edge.id
  focusedNodeId.value = null
}

function onEdgeEnter({ edge }: EdgeMouseEvent<MappingEdge>) {
  hoveredEdgeId.value = edge.id
}

function onEdgeLeave() {
  hoveredEdgeId.value = null
}

function minimapColor(node: InternalNode): string {
  if (node.type === 'dataset') return 'var(--ui-primary)'
  if (node.type === 'relation') return 'var(--status-warning)'
  return 'var(--status-info)'
}

// ===== 视口 =====
/**
 * 初始视口对齐到内容左上角：节点列很高，fitView 会把视图居中到中段，打开页面看不到第一个数据集。
 * 缩放给一个可读的下限，其余交给缩放控件和小地图。
 */
function fit() {
  const el = wrapper.value
  if (!el || !nodes.value.length) return
  const pad = 24
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of nodes.value) {
    minX = Math.min(minX, node.position.x)
    minY = Math.min(minY, node.position.y)
    maxX = Math.max(maxX, node.position.x + NODE_WIDTH)
    maxY = Math.max(maxY, node.position.y + estimateNodeHeight(node))
  }
  const zoom = Math.min(
    1,
    Math.max(0.65, Math.min(
      (el.clientWidth - pad * 2) / Math.max(maxX - minX, 1),
      (el.clientHeight - pad * 2) / Math.max(maxY - minY, 1),
    )),
  )
  void setViewport({ x: pad - minX * zoom, y: pad - minY * zoom, zoom })
}

/** 聚焦节点：高亮它的连线，并把它与相连节点一起放进视口。 */
function focusNode(nodeId: string) {
  if (!nodeById.value.has(nodeId)) return
  hoveredEdgeId.value = null
  focusedEdgeId.value = null
  focusedNodeId.value = nodeId
  const related = [...relatedNodeIds(nodeId)].map((id) => ({ id }))
  void fitView({ nodes: related, padding: 0.2, maxZoom: 1, duration: 300 })
}

/** 新加的节点不改缩放，只平移到视口中央。 */
function reveal(nodeId: string) {
  const node = nodeById.value.get(nodeId)
  if (!node) return
  const { zoom } = getViewport()
  void setCenter(node.position.x + NODE_WIDTH / 2, node.position.y + estimateNodeHeight(node) / 2, { zoom, duration: 250 })
}

defineExpose({ fit, focusNode, reveal, clearFocus })
</script>

<template>
  <div ref="wrapper" :class="$style.wrap">
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :node-types="nodeTypes"
      :edge-types="edgeTypes"
      :nodes-connectable="editable"
      :nodes-draggable="true"
      :edges-reconnectable="false"
      :connect-on-click="false"
      :delete-key-code="editable ? ['Delete', 'Backspace'] : null"
      :is-valid-connection="isValidConnection"
      :min-zoom="0.2"
      :max-zoom="1.6"
      :class="$style.flow"
      @connect="onConnect"
      @connect-end="onConnectEnd"
      @delete="onDelete"
      @node-click="onNodeClick"
      @edge-click="onEdgeClick"
      @edge-mouse-enter="onEdgeEnter"
      @edge-mouse-leave="onEdgeLeave"
      @pane-click="clearFocus"
      @node-drag-stop="emit('layout')"
    >
      <Background :gap="18" :size="1" />
      <Controls position="bottom-left" :show-interactive="false" />
      <MiniMap position="bottom-right" pannable zoomable :node-color="minimapColor" :class="$style.minimap" />
      <Panel position="bottom-center" :class="$style.stats">
        节点 {{ nodes.length }}<span :class="$style.dot" aria-hidden="true">·</span>连线 {{ edges.length }}
      </Panel>
    </VueFlow>
  </div>
</template>

<style module src="./index.module.css"></style>
