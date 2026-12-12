<script setup lang="ts">
import { computed, markRaw, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  VueFlow,
  setupVueFlow,
  type Edge,
  type EdgeMouseEvent,
  type Node,
  type NodeDragEvent,
  type NodeMouseEvent,
  type Connection,
} from '@xyflow/vue'
import { getViewportForBounds } from '@xyflow/vue'
import { edgeHandleSides, parallelOffsets, type NodeBox } from '../../edges'
import type { GraphWorkspaceStore } from '../../store'
import { NODE_WIDTH, estimateNodeSize } from '../../types'
import type { ElementRef } from '../../model'
import { CARDINALITY_LABEL, NODE_PROPERTY_LIMIT, type LinkEdgeData, type ObjectNodeData } from '../../types'
import ObjectNode from '../object-node/index.vue'
import LinkEdge from '../link-edge/index.vue'

defineOptions({ name: 'OntologyGraphCanvas' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{
  connect: [payload: { source: string; target: string }]
  startLink: [sourceId: string]
  browseInstances: [objectTypeId: string]
  requestDelete: [ref: ElementRef]
}>()

const store = props.workspace
const { setCenter, setViewport, screenToFlowPosition, getInternalNode, updateEdge } = setupVueFlow()

/** 节点未测量前的兜底高度取估算值的上限，连线换侧时不会因为尺寸差太多而误判。 */
const FALLBACK_HEIGHT = 220
const FALLBACK_WIDTH = NODE_WIDTH

const canvasRef = ref<HTMLElement | null>(null)
const canvasSize = ref({ width: 0, height: 0 })
const showMiniMap = computed(() => canvasSize.value.width >= 620 && canvasSize.value.height >= 340)
const compactMiniMap = computed(() => canvasSize.value.width < 960 || canvasSize.value.height < 520)
const nodes = shallowRef<Node<ObjectNodeData, 'object'>[]>([])
const edges = shallowRef<Edge<LinkEdgeData, 'link'>[]>([])
const nodeTypes = markRaw({ object: ObjectNode })
const edgeTypes = markRaw({ link: LinkEdge })
const zoom = ref(1)

let fitted = false
let resizeFrame = 0
let lastVisibleSize = { width: 0, height: 0 }
/** 自动布局后等节点重新测量完再贴合，直接用测量尺寸算包围盒。 */
let fitAfterLayout = false
/** 画布首次贴合完成前先不显示：默认视口在左上角，直接播贴合动画会看到内容从角落滑到中间。 */
const ready = ref(false)
/** 节点重建后恢复选中，避免编辑结构时选中态丢失。 */
let pendingSelection: ElementRef | null = null

useResizeObserver(canvasRef, ([entry]) => {
  if (!entry) return
  const width = Math.round(entry.contentRect.width)
  const height = Math.round(entry.contentRect.height)
  // 缓存页签临时离开文档时会变为零，保留上次可见尺寸和用户视角。
  if (width <= 0 || height <= 0) return
  canvasSize.value = { width, height }
  const changed = lastVisibleSize.width > 0
    && (width !== lastVisibleSize.width || height !== lastVisibleSize.height)
  lastVisibleSize = { width, height }
  if (!changed || !fitted) return
  cancelAnimationFrame(resizeFrame)
  resizeFrame = requestAnimationFrame(() => fitAll(false))
})

function toBoxes(overrides?: Record<string, { x: number; y: number }>): NodeBox[] {
  return store.structure.value.objectTypes.map((item) => {
    const internal = getInternalNode(item.id)
    const position = overrides?.[item.id] ?? internal?.internals.positionAbsolute ?? store.positions.value[item.id] ?? { x: 0, y: 0 }
    return {
      id: item.id,
      position,
      measured: internal?.measured ?? { width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT },
    }
  })
}

function buildNodes(): Node<ObjectNodeData, 'object'>[] {
  const actions = store.structure.value.actions
  return store.structure.value.objectTypes.map((item) => {
    const rows = item.properties.slice(0, NODE_PROPERTY_LIMIT).map((property) => ({
      id: property.id,
      name: property.name,
      label: property.display_name || property.name,
      type: property.type,
      required: property.required,
      primary: property.name === item.primary_key,
      computed: property.source === 'computed',
    }))
    const related = actions
      .filter((action) => action.object_type_id === item.id)
      .map((action) => ({ id: action.id, label: action.display_name || action.name, requiresApproval: action.requires_approval }))
    const selected = store.selection.value?.kind === 'object' && store.selection.value.id === item.id
    const size = estimateNodeSize(item.properties.length, related.length)
    return {
      id: item.id,
      type: 'object' as const,
      position: store.positions.value[item.id] ?? { x: 0, y: 0 },
      initialWidth: size.width,
      initialHeight: size.height,
      selected,
      data: {
        title: item.display_name || item.name,
        name: item.name,
        icon: item.icon,
        color: item.color,
        rows,
        extraRows: Math.max(0, item.properties.length - NODE_PROPERTY_LIMIT),
        actions: related,
      },
    }
  })
}

function buildEdges(baseNodes: NodeBox[]): Edge<LinkEdgeData, 'link'>[] {
  const links = store.structure.value.linkTypes
  const offsets = parallelOffsets(
    links.map((item) => ({ id: item.id, source: item.source_object_type_id, target: item.target_object_type_id })),
  )
  const byId = new Map(baseNodes.map((node) => [node.id, node]))
  return links.map((item) => {
    const source = byId.get(item.source_object_type_id)
    const target = byId.get(item.target_object_type_id)
    const [sourceSide, targetSide] = source && target ? edgeHandleSides(source, target) : ['right', 'left']
    const selected = store.selection.value?.kind === 'link' && store.selection.value.id === item.id
    return {
      id: item.id,
      type: 'link',
      source: item.source_object_type_id,
      target: item.target_object_type_id,
      sourceHandle: `source-${sourceSide}`,
      targetHandle: `target-${targetSide}`,
      selected,
      label: `${item.display_name || item.name}  ${CARDINALITY_LABEL[item.cardinality] ?? ''}`.trim(),
      markerEnd: MarkerType.ArrowClosed,
      data: { label: item.display_name || item.name, offset: offsets.get(item.id) ?? 0 },
    }
  })
}

function rebuild() {
  const boxes = toBoxes()
  pendingSelection = store.selection.value
  nodes.value = buildNodes()
  edges.value = buildEdges(boxes)
  void nextTick(() => {
    if (!pendingSelection) return
    const id = pendingSelection.id
    if (pendingSelection.kind === 'object' && store.structure.value.objectTypes.some((item) => item.id === id)) {
      nodes.value = nodes.value.map((node) => (node.id === id ? { ...node, selected: true } : node))
    }
    pendingSelection = null
  })
}

watch(
  () => [store.structure.value, store.layoutGeneration.value] as const,
  () => rebuild(),
  { immediate: true },
)

// 自动布局后把新布局贴合到视口，否则新坐标可能落在可视区之外
watch(
  () => store.autoLayoutGeneration.value,
  () => {
    fitAfterLayout = true
  },
)

// 换版本/重新加载后重新贴合视口
watch(
  () => store.workspace.value?.version_id,
  () => {
    fitted = false
  },
)

/**
 * 节点或边的集合一变（新建、删除、撤销、导入）就贴合视口（照参考 Canvas topologyKey，延迟 80ms 等新节点渲染）。
 * 只改属性、拖动不触发；首次加载由 onNodesInitialized 贴合。
 */
const topologyKey = computed(() => {
  const current = store.structure.value
  const nodeIds = current.objectTypes.map((item) => item.id).sort().join(',')
  const edgeIds = current.linkTypes.map((item) => item.id).sort().join(',')
  return `${nodeIds}|${edgeIds}`
})
let topologyTimer: ReturnType<typeof setTimeout> | undefined
watch(topologyKey, () => {
  if (!fitted) return
  clearTimeout(topologyTimer)
  topologyTimer = setTimeout(fitAll, 80)
})

/** 拖动节点时端点换侧：只更新连到该节点的边，且只改真正换侧的。 */
let dragFrame = 0
function rerouteOnDrag(nodeId: string, position: { x: number; y: number }) {
  cancelAnimationFrame(dragFrame)
  dragFrame = requestAnimationFrame(() => {
    const boxes = toBoxes({ [nodeId]: position })
    const byId = new Map(boxes.map((box) => [box.id, box]))
    for (const edge of edges.value) {
      if (edge.source !== nodeId && edge.target !== nodeId) continue
      const source = byId.get(edge.source)
      const target = byId.get(edge.target)
      if (!source || !target) continue
      const [sourceSide, targetSide] = edgeHandleSides(source, target)
      if (edge.sourceHandle === `source-${sourceSide}` && edge.targetHandle === `target-${targetSide}`) continue
      void updateEdge(edge.id, { sourceHandle: `source-${sourceSide}`, targetHandle: `target-${targetSide}` })
    }
  })
}

function onNodeDrag({ node }: NodeDragEvent<Node<ObjectNodeData, 'object'>>) {
  rerouteOnDrag(node.id, node.position)
}

function onNodeDragStop({ node }: NodeDragEvent<Node<ObjectNodeData, 'object'>>) {
  store.moveNodes({ [node.id]: { x: Math.round(node.position.x), y: Math.round(node.position.y) } })
}

// 照参考：单击只选中，双击才打开定义面板；点空白只清选中，不关面板
function onNodeClick({ node }: NodeMouseEvent<Node<ObjectNodeData, 'object'>>) {
  store.select({ kind: 'object', id: node.id })
}

function onNodeDoubleClick({ node }: NodeMouseEvent<Node<ObjectNodeData, 'object'>>) {
  store.openEdit({ kind: 'object', id: node.id })
}

function onEdgeClick({ edge }: EdgeMouseEvent<Edge<LinkEdgeData, 'link'>>) {
  store.select({ kind: 'link', id: edge.id })
}

function onEdgeDoubleClick({ edge }: EdgeMouseEvent<Edge<LinkEdgeData, 'link'>>) {
  store.openEdit({ kind: 'link', id: edge.id })
}

function onPaneClick() {
  store.select(null)
  closeMenu()
}

function onConnect(connection: Connection) {
  if (!store.editable.value) return
  if (!connection.source || !connection.target) return
  emit('connect', { source: connection.source, target: connection.target })
}

function onNodesInitialized() {
  if (fitAfterLayout) {
    fitAfterLayout = false
    fitted = true
    fitAll()
    // 节点逐个测量：首帧包围盒可能漏掉最后几个，等测量稳定后再贴合一次
    setTimeout(fitAll, 320)
    return
  }
  if (fitted) return
  fitted = true
  // 宽屏保持原来的 100% 初始视角，嵌入小工作区则完整展示节点。
  const compact = (canvasRef.value?.clientWidth ?? 0) < 960 || (canvasRef.value?.clientHeight ?? 0) < 480
  fitAll(false, compact ? undefined : 1)
}

/**
 * 自己算包围盒再设视口。内置 fitView 依赖刚重建节点的测量缓存，
 * 自动布局后常常按旧尺寸换算，节点会被裁在视口外。
 */
function fitAll(animate = true, forceZoom?: number) {
  const el = canvasRef.value
  if (!el) return
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = []
  for (const item of store.structure.value.objectTypes) {
    const internal = getInternalNode(item.id)
    const position = internal?.internals.positionAbsolute ?? store.positions.value[item.id]
    if (!position) continue
    boxes.push({
      x: position.x,
      y: position.y,
      width: internal?.measured.width ?? FALLBACK_WIDTH,
      height: internal?.measured.height ?? FALLBACK_HEIGHT,
    })
  }
  const width = el.clientWidth
  const height = el.clientHeight
  if (!boxes.length || !width || !height) {
    // 没有对象可贴合（空图）：画布照常显示，只是没什么可定位的
    if (!boxes.length) ready.value = true
    return
  }
  const minX = Math.min(...boxes.map((box) => box.x))
  const minY = Math.min(...boxes.map((box) => box.y))
  const maxX = Math.max(...boxes.map((box) => box.x + box.width))
  const maxY = Math.max(...boxes.map((box) => box.y + box.height))
  // 数字 padding 的单位是像素：左侧让出工具栏、底部让出阶段条
  const compact = width < 620 || height < 340
  const padding = compact
    ? { top: 52, right: 24, bottom: 64, left: 64 }
    : { top: 40, right: 48, bottom: 72, left: 72 }
  const viewport = forceZoom !== undefined
    ? { x: (width - padding.left - padding.right) / 2 - forceZoom * (minX + maxX) / 2, y: (height - padding.top - padding.bottom) / 2 - forceZoom * (minY + maxY) / 2, zoom: forceZoom }
    : getViewportForBounds({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, width, height, 0.1, 0.9, padding)
  if (ready.value && animate) {
    void setViewport(viewport, { duration: 200 })
    return
  }
  // 首次贴合直接落位，贴合完成后再显示画布，省掉「从左上角滑到中间」的动画
  void setViewport(viewport, { duration: 0 }).then(() => {
    ready.value = true
  })
}

/** 搜索/校验定位：把目标元素移到视口中心。 */
function focusElement(ref: ElementRef) {
  if (ref.kind === 'object') {
    const internal = getInternalNode(ref.id)
    const position = internal?.internals.positionAbsolute ?? store.positions.value[ref.id]
    if (!position) return
    const width = internal?.measured.width ?? FALLBACK_WIDTH
    const height = internal?.measured.height ?? FALLBACK_HEIGHT
    void setCenter(position.x + width / 2, position.y + height / 2, { zoom: 1, duration: 240 })
    return
  }
  if (ref.kind === 'link') {
    const link = store.structure.value.linkTypes.find((item) => item.id === ref.id)
    if (!link) return
    const points = [link.source_object_type_id, link.target_object_type_id].map((id) => getInternalNode(id))
    const centers = points.map((internal) => internal?.internals.positionAbsolute).filter((point): point is { x: number; y: number } => Boolean(point))
    if (!centers.length) return
    const x = centers.reduce((sum, point) => sum + point.x + FALLBACK_WIDTH / 2, 0) / centers.length
    const y = centers.reduce((sum, point) => sum + point.y + FALLBACK_HEIGHT / 2, 0) / centers.length
    void setCenter(x, y, { zoom: 1, duration: 240 })
  }
}

// ---------- 右键菜单 ----------
type MenuTarget = { kind: 'node'; id: string } | { kind: 'edge'; id: string } | { kind: 'pane'; x: number; y: number }
const menuTarget = shallowRef<MenuTarget | null>(null)
const menuOpen = ref(false)

function onNodeContextMenu({ event, node }: NodeMouseEvent<Node<ObjectNodeData, 'object'>>) {
  event.preventDefault()
  store.select({ kind: 'object', id: node.id })
  menuTarget.value = { kind: 'node', id: node.id }
  menuOpen.value = true
}

function onEdgeContextMenu({ event, edge }: EdgeMouseEvent<Edge<LinkEdgeData, 'link'>>) {
  event.preventDefault()
  store.select({ kind: 'link', id: edge.id })
  menuTarget.value = { kind: 'edge', id: edge.id }
  menuOpen.value = true
}

function onPaneContextMenu(event: MouseEvent) {
  event.preventDefault()
  menuTarget.value = { kind: 'pane', x: event.clientX, y: event.clientY }
  menuOpen.value = true
}

function closeMenu() {
  menuOpen.value = false
}

const menuItems = computed(() => {
  const target = menuTarget.value
  if (!target) return []
  const editable = store.editable.value
  if (target.kind === 'node') {
    return [
      // 文案照参考 Canvas 右键菜单；只读态是我们多出来的，按列表的「查看…详情」
      { label: editable ? '编辑对象' : '查看对象详情', icon: editable ? 'i-lucide-pencil' : 'i-lucide-eye', onSelect: () => store.openEdit({ kind: 'object', id: target.id }) },
      { label: '创建关系', icon: 'i-lucide-link', disabled: !editable, onSelect: () => emit('startLink', target.id) },
      {
        label: '浏览实例数据',
        icon: 'i-lucide-table',
        // 和运行时菜单一致：各阶段都能打开，不可浏览的阶段由面板显示「仅查看」
        onSelect: () => emit('browseInstances', target.id),
      },
      { label: '居中显示', icon: 'i-lucide-crosshair', onSelect: () => focusElement({ kind: 'object', id: target.id }) },
      { label: '删除…', icon: 'i-lucide-trash-2', color: 'error' as const, disabled: !editable, onSelect: () => emit('requestDelete', { kind: 'object', id: target.id }) },
    ]
  }
  if (target.kind === 'edge') {
    return [
      { label: editable ? '编辑关系' : '查看关系详情', icon: editable ? 'i-lucide-pencil' : 'i-lucide-eye', onSelect: () => store.openEdit({ kind: 'link', id: target.id }) },
      { label: '居中显示', icon: 'i-lucide-crosshair', onSelect: () => focusElement({ kind: 'link', id: target.id }) },
      { label: '删除…', icon: 'i-lucide-trash-2', color: 'error' as const, disabled: !editable, onSelect: () => emit('requestDelete', { kind: 'link', id: target.id }) },
    ]
  }
  return [
    {
      label: '在此创建对象',
      icon: 'i-lucide-box',
      disabled: !editable,
      onSelect: () => {
        if (target.kind !== 'pane') return
        // 打开创建表单，应用后落在右键点击的位置（照参考 Canvas 的 pendingNodePosition）
        store.openCreate('object', screenToFlowPosition({ x: target.x, y: target.y }))
      },
    },
    { label: '自动布局', icon: 'i-lucide-layout-grid', onSelect: () => store.autoLayout('dagre', 'LR') },
    { label: '显示全部', icon: 'i-lucide-crosshair', onSelect: () => fitAll() },
  ]
})

onBeforeUnmount(() => {
  cancelAnimationFrame(dragFrame)
  cancelAnimationFrame(resizeFrame)
  clearTimeout(topologyTimer)
})

function onViewportChange({ zoom: z }: { zoom: number }) {
  zoom.value = z
}

defineExpose({ focusElement, fitAll })
</script>

<template>
  <div ref="canvasRef" :class="$style.canvas">
    <UContextMenu v-model:open="menuOpen" :items="menuItems" :modal="false">
      <div :class="$style.canvasInner">
        <VueFlow
          v-model:nodes="nodes"
          v-model:edges="edges"
          :node-types="nodeTypes"
          :edge-types="edgeTypes"
          :class="[$style.flow, { [$style.hidden]: !ready }]"
          :connection-mode="ConnectionMode.Loose"
          :nodes-draggable="true"
          :nodes-connectable="store.editable.value"
          :edges-reconnectable="false"
          :delete-key-code="null"
          :snap-to-grid="true"
          :snap-grid="[12, 12]"
          :min-zoom="0.1"
          :max-zoom="2"
          :only-render-visible-elements="true"
          :default-edge-options="{ type: 'link' }"
          :pro-options="{ hideAttribution: true }"
          @connect="onConnect"
          @node-click="onNodeClick"
          @node-double-click="onNodeDoubleClick"
          @node-drag="onNodeDrag"
          @node-drag-stop="onNodeDragStop"
          @node-context-menu="onNodeContextMenu"
          @edge-click="onEdgeClick"
          @edge-double-click="onEdgeDoubleClick"
          @edge-context-menu="onEdgeContextMenu"
          @pane-click="onPaneClick"
          @pane-context-menu="onPaneContextMenu"
          @nodes-initialized="onNodesInitialized"
          @viewport-change="onViewportChange"
        >
          <Background :gap="24" :size="1" />
          <MiniMap v-if="showMiniMap" :class="$style.minimap" pannable zoomable :node-border-radius="4" :width="compactMiniMap ? 120 : 160" :height="compactMiniMap ? 80 : 110" />
          <Controls :class="$style.controls" :show-interactive="false" position="bottom-left" />
          <Panel position="bottom-left" :class="$style.zoomBadge">{{ Math.round(zoom * 100) }}%</Panel>
        </VueFlow>
      </div>
    </UContextMenu>

    <div v-if="store.structure.value.objectTypes.length === 0" :class="$style.empty">
      <div :class="$style.emptyCard">
        <i :class="[$style.emptyIcon, 'icon icon-box']" />
        <p :class="$style.emptyText">{{ store.editable.value ? '从第一个对象开始' : '暂无模型结构可展示' }}</p>
        <UButton v-if="store.editable.value" icon="i-lucide-plus" label="创建对象" @click="store.openCreate('object')" />
      </div>
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
