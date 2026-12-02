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
import { MAPPING_CANVAS_KEY, type MappingCanvasContext } from '../../context'
import { computeHandleSides } from '../../handle-sides'
import {
  NODE_WIDTH,
  createEdge,
  describeEdge,
  estimateNodeHeight,
  traceState,
  validateConnection,
  type MappingEdge,
  type MappingNode,
  type MappingNotice,
} from '../../mapping-model'
import CanvasEdge from '../canvas-edge/index.vue'
import CanvasNode from '../canvas-node/index.vue'

defineOptions({ name: 'MappingCanvas' })

const props = defineProps<{
  editable: boolean
  previewDatasetId: number | null
  /** 有未保存的映射更改，底部统计条据此显示同步状态 */
  dirty: boolean
}>()

const emit = defineEmits<{
  preview: [datasetId: number]
  /** 节点拖动结束或自动布局后，位置需要落库。 */
  layout: []
  /** 新建连线或删除节点、连线：映射有了未保存更改。 */
  change: []
  /** 连线被拒时给提示条内容，连线成功时清掉提示条（同参考 onConnect 的 setNotice）。 */
  notice: [notice: MappingNotice | null]
}>()

const nodes = defineModel<MappingNode[]>('nodes', { required: true })
const edges = defineModel<MappingEdge[]>('edges', { required: true })

const { fitView, setCenter, getViewport } = setupVueFlow<MappingNode, MappingEdge>()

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

// ===== 连线追踪面板（同参考 dmc-connection-guide）=====
const trace = computed(() => traceState(labelEdgeId.value, focusedNodeId.value, nodeById.value, edges.value))
/** 悬停只是临时查看，点选了连线或节点才给「清除聚焦」。 */
const canClearFocus = computed(() => Boolean(focusedEdgeId.value || focusedNodeId.value))

// ===== 连线 =====
/** 同参考：拖线过程中不拦，松手后在这里校验，不合法就给提示条、不加连线。 */
function onConnect(connection: Connection) {
  if (!props.editable) return
  const rejection = validateConnection(connection, nodeById.value, edges.value)
  if (rejection) {
    emit('notice', rejection)
    return
  }
  const id = `draft:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`
  edges.value = [...edges.value, createEdge(connection, nodeById.value, id)]
  emit('change')
  emit('notice', null)
}

/** 端口类型相同（数据集连数据集、属性连属性）时 xyflow 不触发 connect，松手后补一句原因。 */
function onConnectEnd({ connectionState }: { connectionState: FinalConnectionState }) {
  if (!props.editable || connectionState.isValid !== false) return
  const from = connectionState.fromHandle
  const to = connectionState.toHandle
  if (!from || !to) return
  const connection = from.type === 'source'
    ? { source: from.nodeId, sourceHandle: from.id ?? null, target: to.nodeId, targetHandle: to.id ?? null }
    : { source: to.nodeId, sourceHandle: to.id ?? null, target: from.nodeId, targetHandle: from.id ?? null }
  emit('notice', validateConnection(connection, nodeById.value, edges.value) ?? { tone: 'warn', text: '请从左侧数据字段连接到右侧本体属性。' })
}

function onDelete() {
  clearFocus()
  if (props.editable) emit('change')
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
/** 同参考 fitView（padding .18）：全图居中。xyflow 会等节点量完尺寸再算。 */
function fit() {
  if (!nodes.value.length) return
  void fitView({ padding: 0.18 })
}

/** 只高亮节点和它的连线，不动视口（同参考 focus 参数：节点在画布上才高亮）。 */
function highlightNode(nodeId: string) {
  if (!nodeById.value.has(nodeId)) return
  hoveredEdgeId.value = null
  focusedEdgeId.value = null
  focusedNodeId.value = nodeId
}

/** 点击保存问题定位：高亮节点，并把它与相连节点一起放进视口。 */
function focusNode(nodeId: string) {
  if (!nodeById.value.has(nodeId)) return
  highlightNode(nodeId)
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

defineExpose({ fit, highlightNode, focusNode, reveal, clearFocus })
</script>

<template>
  <div :class="$style.wrap">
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
      :min-zoom="0.3"
      :max-zoom="1.5"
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
      <!-- 不用 Panel：它把 pointer-events 写死为 all，这里要让拖拽和滚轮穿透到画布 -->
      <div
        :class="[$style.trace, { [$style.traceIssue]: trace.kind === 'edge' && trace.detail.issue }]"
        aria-live="polite"
      >
        <template v-if="trace.kind === 'edge'">
          <span :class="[$style.traceIcon, { [$style.traceIconRelation]: trace.detail.relation }]" aria-hidden="true">
            <UIcon name="i-lucide-link-2" />
          </span>
          <div :class="$style.traceContent">
            <b :class="$style.traceTitle">{{ trace.detail.issue || (trace.detail.relation ? '关系字段映射' : '对象字段映射') }}</b>
            <span :class="$style.traceRoute">
              <strong :title="trace.detail.sourceName">{{ trace.detail.sourceName }}</strong>
              <code :title="trace.detail.sourceField">{{ trace.detail.sourceField }}</code>
              <UIcon name="i-lucide-arrow-right" :class="$style.traceArrow" aria-hidden="true" />
              <strong :title="trace.detail.targetName">{{ trace.detail.targetName }}</strong>
              <code :title="trace.detail.targetField">{{ trace.detail.targetField }}</code>
            </span>
          </div>
        </template>
        <template v-else-if="trace.kind === 'node'">
          <span :class="$style.traceIcon" aria-hidden="true"><UIcon name="i-lucide-eye" /></span>
          <div :class="$style.traceContent">
            <b :class="$style.traceTitle">已聚焦「{{ trace.name }}」</b>
            <small :class="$style.traceMeta">{{ trace.edgeCount }} 条相关连线</small>
          </div>
        </template>
        <template v-else>
          <span :class="$style.traceIcon" aria-hidden="true"><UIcon name="i-lucide-link-2" /></span>
          <div :class="$style.traceContent">
            <b :class="$style.traceTitle">连线追踪</b>
          </div>
          <div :class="$style.legend">
            <span><i :class="$style.legendObject" aria-hidden="true"></i>对象映射</span>
            <span><i :class="$style.legendRelation" aria-hidden="true"></i>关系映射</span>
            <span><i :class="$style.legendIssue" aria-hidden="true"></i>异常</span>
          </div>
        </template>
        <UButton
          v-if="canClearFocus"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="xs"
          square
          :class="$style.traceClear"
          aria-label="清除连线聚焦"
          @click="clearFocus"
        />
      </div>
      <Controls position="bottom-left" :show-interactive="false" />
      <MiniMap position="bottom-right" pannable zoomable :node-color="minimapColor" :class="$style.minimap" />
      <Panel position="bottom-center" :class="$style.stats">
        节点 {{ nodes.length }}<span :class="$style.dot" aria-hidden="true">·</span>字段映射 {{ edges.length }}<span :class="$style.dot" aria-hidden="true">·</span><span :class="$style.sync" :data-dirty="dirty">{{ dirty ? '有未保存更改' : '已与数据库同步' }}</span>
      </Panel>
    </VueFlow>
  </div>
</template>

<style module src="./index.module.css"></style>
