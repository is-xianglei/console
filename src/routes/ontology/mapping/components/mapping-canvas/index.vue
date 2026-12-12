<script setup lang="ts">
import { computed, markRaw, nextTick, onScopeDispose, provide, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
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
  /** 缓存页签停用时关闭画布快捷键。 */
  active?: boolean
  /** 嵌入工作区首次打开时完整显示节点，独立页保留原 100% 视角。 */
  fitOnInit?: boolean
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
const zoom = ref(1)
const keyboardRoot = ref<HTMLElement | null>(null)
const keyboardFocused = ref(false)
const canvasSize = ref({ width: 0, height: 0 })
// 当前画布库的数字边距按像素解析，预留追踪条、缩放按钮和底部状态条的空间。
const fitOptions = computed(() => ({
  padding: {
    top: canvasSize.value.height < 360 ? 52 : 76,
    right: canvasSize.value.width < 620 ? 24 : 40,
    bottom: canvasSize.value.height < 360 ? 44 : 56,
    left: canvasSize.value.width < 620 ? 44 : 56,
  },
  maxZoom: 1,
  minZoom: 0.1,
}))
let visibleSize = ''
let fitFrame = 0

function adaptToSize(width: number, height: number) {
  // 缓存页签不可见时不覆盖最后尺寸；相同尺寸恢复时保留用户缩放。
  if (props.active === false || width <= 0 || height <= 0) return
  canvasSize.value = { width, height }
  const nextSize = `${Math.round(width)}x${Math.round(height)}`
  if (nextSize === visibleSize) return
  const resized = visibleSize !== ''
  visibleSize = nextSize
  if (!resized) return
  cancelAnimationFrame(fitFrame)
  // 等 Vue Flow 的尺寸观察器更新内部视口后，再使用原有适配能力。
  fitFrame = requestAnimationFrame(() => {
    if (props.active !== false) fit()
  })
}

useResizeObserver(keyboardRoot, ([entry]) => {
  if (entry) adaptToSize(entry.contentRect.width, entry.contentRect.height)
})
onScopeDispose(() => cancelAnimationFrame(fitFrame))
watch(() => props.active, (active) => {
  if (active === false) keyboardFocused.value = false
  else void nextTick(() => {
    const root = keyboardRoot.value
    if (root) adaptToSize(root.clientWidth, root.clientHeight)
  })
})

function focusCanvas(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Element)) return
  const focusable = target.closest('button, input, textarea, select, a, [contenteditable="true"], [tabindex]')
  if (focusable && focusable !== keyboardRoot.value) return
  keyboardRoot.value?.focus({ preventScroll: true })
}

function onFocusOut(event: FocusEvent) {
  keyboardFocused.value = event.relatedTarget instanceof Node && keyboardRoot.value?.contains(event.relatedTarget) === true
}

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
/** 全图适配并为浮层留出边距；zoom100=true 时保留独立页首次 100% 居中。 */
function fit(zoom100 = false) {
  if (!nodes.value.length) return
  if (zoom100) {
    const xs = nodes.value.map((n) => n.position.x)
    const ys = nodes.value.map((n) => n.position.y)
    const centerX = (Math.min(...xs) + Math.max(...xs)) / 2 + NODE_WIDTH / 2
    const centerY = (Math.min(...ys) + Math.max(...ys)) / 2 + estimateNodeHeight(nodes.value[0]) / 2
    void setCenter(centerX, centerY, { zoom: 1 })
    return
  }
  void fitView(fitOptions.value)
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
  void fitView({ ...fitOptions.value, nodes: related, duration: 300 })
}

/** 新加的节点不改缩放，只平移到视口中央。 */
function reveal(nodeId: string) {
  const node = nodeById.value.get(nodeId)
  if (!node) return
  const { zoom } = getViewport()
  void setCenter(node.position.x + NODE_WIDTH / 2, node.position.y + estimateNodeHeight(node) / 2, { zoom, duration: 250 })
}

function onViewportChange({ zoom: z }: { zoom: number }) {
  zoom.value = z
}

defineExpose({ fit, highlightNode, focusNode, reveal, clearFocus })
</script>

<template>
  <div
    ref="keyboardRoot"
    :class="$style.wrap"
    tabindex="0"
    role="region"
    aria-label="数据映射画布"
    @pointerdown="focusCanvas"
    @focusin="keyboardFocused = true"
    @focusout="onFocusOut"
  >
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :node-types="nodeTypes"
      :edge-types="edgeTypes"
      :nodes-connectable="editable"
      :nodes-draggable="true"
      :edges-reconnectable="false"
      :connect-on-click="false"
      :delete-key-code="editable && active !== false && keyboardFocused ? ['Delete', 'Backspace'] : null"
      :min-zoom="0.1"
      :max-zoom="1.5"
      :fit-view="fitOnInit"
      :fit-view-options="fitOptions"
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
      @viewport-change="onViewportChange"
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
      <Panel position="bottom-left" :class="$style.zoomBadge">{{ Math.round(zoom * 100) }}%</Panel>
      <MiniMap position="bottom-right" pannable zoomable :node-color="minimapColor" :class="$style.minimap" />
      <Panel position="bottom-center" :class="$style.stats">
        <span :class="$style.counts">节点 {{ nodes.length }}<span :class="$style.dot" aria-hidden="true">·</span>字段映射 {{ edges.length }}<span :class="$style.dot" aria-hidden="true">·</span></span><span :class="$style.sync" :data-dirty="dirty">{{ dirty ? '有未保存更改' : '已与数据库同步' }}</span>
      </Panel>
    </VueFlow>
  </div>
</template>

<style module src="./index.module.css"></style>
