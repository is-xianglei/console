<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  VueFlow,
  setupVueFlow,
  type EdgeMouseEvent,
  type NodeDragEvent,
  type NodeMouseEvent,
} from '@xyflow/vue'
import * as workspaceApi from '@/http/ontology/workspace'
import type { CanvasLayout } from '@/interfaces/ontology/model'
import { STRUCTURE_CANVAS_KEY } from '../../context'
import { createLayoutSaver } from '../../layout-saver'
import { saveErrorLabel, saveErrorTitle, saveStatusLabel } from '../../save-status'
import {
  SEARCH_KIND_LABEL,
  buildSearchIndex,
  buildStructureGraph,
  computePanelYieldViewport,
  decorateStructure,
  filterSearch,
  functionDependencyMeta,
  functionUsage,
  l2WritebackDivisor,
  nodeSelection,
  resyncSavedNodes,
  routeStructureEdges,
  sameEdgeHandles,
  selectionElementId,
  sentinelDependencyMeta,
  sentinelUsage,
  sharedObjectAnchors,
  type DetailSelection,
  type SearchFocus,
  type SearchKind,
  type SearchResult,
  type StructureEdge,
  type StructureNode,
  type StructureSentinel,
  type StructureWorkspace,
} from '../../structure-graph'
import BusinessModelModal from '../business-model-modal/index.vue'
import DocModal from '../doc-modal/index.vue'
import ElementPanel from '../element-panel/index.vue'
import SentinelPanel from '../sentinel-panel/index.vue'
import StructureEdgeView from '../structure-edge/index.vue'
import StructureNodeView from '../structure-node/index.vue'

defineOptions({ name: 'OntologyStructureCanvas' })

const props = defineProps<{
  ontologyId: number
  ontologyName: string
  workspace: StructureWorkspace
}>()

const emit = defineEmits<{ reload: [] }>()

const nodeTypes = { structure: StructureNodeView as never }
const edgeTypes = { structure: StructureEdgeView as never }

/** 初始与切层适配的缩放下限 0.35：再小节点文字已经不可读。 */
const FIT_OPTIONS = { padding: 0.2, minZoom: 0.35, maxZoom: 0.9 }
const ARROW = { type: MarkerType.ArrowClosed, width: 16, height: 16, color: 'var(--text-dim)' }
const LEVEL_ITEMS = [
  { value: '1', label: 'L1 结构概览' },
  { value: '2', label: 'L2 结构展开' },
]

const { fitView, getNodes, getViewport, setViewport, getInternalNode } = setupVueFlow<StructureNode, StructureEdge>()

const level = ref<'1' | '2'>('1')
const zoom = ref(1)
const levelValue = computed(() => Number(level.value) as 1 | 2)
const nodes = shallowRef<StructureNode[]>([])
const edges = shallowRef<StructureEdge[]>([])
/** 未带箭头与连接点的原始边：拖拽落点后按新位置重新挑边时用。 */
const baseEdges = shallowRef<StructureEdge[]>([])
const detail = ref<DetailSelection | null>(null)
const searchSelection = ref<SearchResult | null>(null)
const searchTerm = ref('')
/** 候选框只在有输入时弹出（照参考）。 */
const searchOpen = ref(false)
const searchMenuOpen = computed(() => searchOpen.value && searchTerm.value.trim().length > 0)
const searchFocus = ref<SearchFocus | null>(null)
const functionId = ref('')
/** 选中的哨兵：既是依赖高亮，也决定哨兵面板开不开（照参考，面板关掉高亮也一起清）。 */
const sentinelId = ref('')
const docOpen = ref(false)
const businessOpen = ref(false)
const ready = ref(false)
const canvasRef = ref<HTMLElement | null>(null)
/** 拖动进行中：保存落地时不吸附，当前拖拽位置是更新的用户意图。 */
let dragging = false
/** 每次选函数或哨兵递增，让排队中的适配与让位平移作废。 */
let selectionToken = 0
/**
 * 保存成功的坐标并入画布输入（建图和锚点都用它）：版本刷新前切层级不丢位置。
 * overlay 绑定保存时的版本，换版后自然失效，不会先用旧坐标建一次新版本的图。
 */
const layoutOverlay = shallowRef<{ versionId: number; positions: CanvasLayout }>({ versionId: props.workspace.versionId, positions: {} })

const layout = computed<CanvasLayout>(() => {
  const overlay = layoutOverlay.value
  if (overlay.versionId !== props.workspace.versionId) return props.workspace.canvasLayout
  return { ...props.workspace.canvasLayout, ...overlay.positions }
})
const effectiveWorkspace = computed<StructureWorkspace>(() => ({ ...props.workspace, canvasLayout: layout.value }))
const anchors = computed(() => sharedObjectAnchors(props.workspace, layout.value))

const {
  state: saveState,
  countdown: saveCountdown,
  error: saveError,
  schedule: scheduleSave,
  unsaved: unsavedPosition,
  reset: resetSaver,
  flush: flushLayout,
  flushNow: flushLayoutNow,
  dispose: disposeSaver,
} = createLayoutSaver({
  save: (positions) => workspaceApi.saveLayout(props.ontologyId, { version_id: props.workspace.versionId, positions }),
  // 返回的是后端合并后的全量布局，overlay 直接等于它；再把本批节点吸到重建后的位置，
  // 碰撞让位和坐标取整马上呈现（照参考）。拖动进行中不吸附。
  onSaved: (result, keys) => {
    layoutOverlay.value = { versionId: result.version_id, positions: { ...result.positions } }
    if (dragging || result.version_id !== props.workspace.versionId) return
    const built = buildStructureGraph(effectiveWorkspace.value, levelValue.value)
    nodes.value = resyncSavedNodes(nodes.value, built.nodes, keys)
    edges.value = withArrows(routeStructureEdges(baseEdges.value, nodes.value))
  },
  onReload: () => emit('reload'),
})

const activeSentinel = computed<StructureSentinel | null>(() => {
  const id = sentinelId.value
  return id ? props.workspace.sentinels.find((item) => item.id === id) ?? null : null
})

// ===== 图构建 =====
function withArrows(items: StructureEdge[]) {
  return items.map((edge) => (edge.data?.kind === 'relation' ? { ...edge, markerEnd: ARROW } : edge))
}

function rebuild(fit: boolean) {
  const built = buildStructureGraph(effectiveWorkspace.value, levelValue.value)
  baseEdges.value = built.edges
  edges.value = withArrows(built.edges)
  nodes.value = built.nodes
  if (fit) fitCanvas()
}

/** 等节点完成测量再适配：Vue Flow 靠 ResizeObserver 量卡片尺寸，立即 fit 会读到 0。zoom100=true 时以 100% 居中不缩放（首次打开）。 */
function fitCanvas(duration = 0, zoom100 = false) {
  if (zoom100) {
    window.setTimeout(() => {
      const all = getNodes.value
      if (!all.length) return
      const xs = all.map((n) => n.position.x)
      const ys = all.map((n) => n.position.y)
      const centerX = (Math.min(...xs) + Math.max(...xs)) / 2
      const centerY = (Math.min(...ys) + Math.max(...ys)) / 2
      void setViewport({ x: -centerX + (canvasRef.value?.clientWidth ?? 800) / 2, y: -centerY + (canvasRef.value?.clientHeight ?? 600) / 2, zoom: 1 }, { duration })
    }, 80)
    return
  }
  window.setTimeout(() => void fitView({ ...FIT_OPTIONS, duration }), 80)
}

/**
 * 面板让位（照参考 computePanelYieldViewport）：选中元素被右缘详情/哨兵面板挡住时，
 * 保持缩放、只平移视口；没挡住不动。
 */
function yieldToPanel(ids: string[]) {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect || !ids.length) return
  const viewport = getViewport()
  const boxes = ids.flatMap((id) => {
    const internal = getInternalNode(id)
    if (!internal) return []
    const { x, y } = internal.internals.positionAbsolute
    return [{ x, y, width: internal.measured.width ?? 0, height: internal.measured.height ?? 0 }]
  })
  const next = computePanelYieldViewport({
    canvasWidth: rect.width,
    canvasHeight: rect.height,
    viewX: viewport.x,
    zoom: viewport.zoom,
    boxes,
  })
  if (next) void setViewport(next, { duration: 280 })
}

// 节点重置与视口适配只跟随「版本 × 层级」：保存成功并入 overlay 时显示坐标没变，不重建
watch(() => `${props.workspace.versionId}:${level.value}`, () => rebuild(ready.value), { immediate: true })
watch(ready, (value) => {
  if (value) fitCanvas(0, true)
})

// 换发布版本：详情、搜索、函数和哨兵的高亮一起清掉，旧版本的待保存坐标丢弃
watch(() => props.workspace.versionId, () => {
  resetSaver()
  clearSelection()
  clearDependency()
})

// ===== 高亮 =====
const dependency = computed(() => {
  if (functionId.value) return functionUsage(props.workspace, functionId.value)
  if (sentinelId.value) return sentinelUsage(props.workspace, sentinelId.value)
  return null
})

const decor = computed(() => decorateStructure(dependency.value, searchFocus.value, baseEdges.value))

const selectedElement = computed(() => selectionElementId(detail.value))
const selectedNodes = computed<ReadonlySet<string>>(() => new Set(selectedElement.value.nodeId ? [selectedElement.value.nodeId] : []))
const selectedEdges = computed<ReadonlySet<string>>(() => new Set(selectedElement.value.edgeId ? [selectedElement.value.edgeId] : []))

provide(STRUCTURE_CANVAS_KEY, { decor, selectedNodes, selectedEdges })

// ===== 工具条 =====
const searchIndex = computed(() => buildSearchIndex(props.workspace, levelValue.value))
const searchResults = computed(() => filterSearch(searchIndex.value, searchTerm.value))
const functionItems = computed(() => props.workspace.functions.map((fn) => ({
  value: fn.id,
  label: fn.display_name || fn.name,
  technicalName: fn.name,
  description: fn.description ?? '',
  meta: functionDependencyMeta(fn),
  icon: 'i-lucide-square-function',
})))
const sentinelItems = computed(() => props.workspace.sentinels.map((item) => ({
  value: item.id,
  label: item.display_name || item.name,
  technicalName: item.name,
  description: item.description ?? '',
  meta: sentinelDependencyMeta(item),
  dynamic: item.origin === 'assistant_dynamic',
  icon: 'i-lucide-shield-check',
})))
const sentinelSourceCounts = computed(() => {
  const dynamic = sentinelItems.value.filter((item) => item.dynamic).length
  return { builtin: sentinelItems.value.length - dynamic, dynamic }
})

const scopeText = computed(() => {
  const objects = props.workspace.objectTypes.length
  const links = props.workspace.linkTypes.length
  if (levelValue.value === 1) return `L1 · ${objects} 对象 · ${links} 关系`
  const properties = props.workspace.objectTypes.reduce((sum, item) => sum + item.properties.length, 0)
  return `L2 · ${objects} 对象 · ${links} 关系 · ${properties} 属性 · ${props.workspace.actions.length} 动作`
})

const saveText = computed(() => saveStatusLabel(saveState.value, saveCountdown.value))
const saveErrorText = computed(() => saveErrorLabel(saveError.value))
const saveErrorHint = computed(() => saveErrorTitle(saveError.value))
const saveIcon = computed(() => {
  if (saveState.value === 'saving') return 'icon-loader-circle'
  if (saveState.value === 'saved') return 'icon-check'
  return 'icon-clock-3'
})

// ===== 选择与聚焦 =====
function clearSearch() {
  searchFocus.value = null
  searchSelection.value = null
  searchTerm.value = ''
}

function clearSelection() {
  detail.value = null
  clearSearch()
}

function focusNode(id: string, context: string[]) {
  searchFocus.value = { type: 'node', id, context }
  const node = getNodes.value.find((item) => item.id === id)
  if (node) void fitView({ nodes: [node], padding: 1.4, maxZoom: 1.35, duration: 320 })
}

function changeLevel(value: unknown) {
  const next = String(value) as '1' | '2'
  if (next === level.value) return
  level.value = next
  clearSelection()
  clearDependency()
}

/** 搜索选中只聚焦和高亮，不开详情面板（照参考）。 */
function onSearchSelect(result: SearchResult | null) {
  if (!result) {
    // 搜索框的 × 清空：搜索词和高亮一起清掉
    searchFocus.value = null
    searchTerm.value = ''
    return
  }
  clearDependency()
  if (result.kind === 'relation') {
    const edge = baseEdges.value.find((item) => item.id === result.id)
    if (!edge) return
    searchFocus.value = { type: 'edge', id: edge.id, context: [edge.source, edge.target] }
    const targets = getNodes.value.filter((node) => node.id === edge.source || node.id === edge.target)
    void fitView({ nodes: targets, padding: 0.6, maxZoom: 1.25, duration: 320 })
    return
  }
  const node = getNodes.value.find((item) => item.id === result.id)
  if (!node?.data) return
  focusNode(node.id, node.data.parentObjectId ? [node.data.parentObjectId] : [])
}

/** 输入新搜索词时立即清掉上一次的搜索高亮（照参考）。 */
function onSearchInput() {
  searchFocus.value = null
}

// ===== 窄屏工具条：横向滚动，右缘还有内容时显示渐隐（照参考） =====
const toolbarScrollRef = ref<HTMLElement | null>(null)
const toolbarMoreRight = ref(false)

function updateToolbarHint() {
  const element = toolbarScrollRef.value
  if (!element) return
  toolbarMoreRight.value = element.scrollWidth - element.clientWidth - element.scrollLeft > 4
}

useResizeObserver(toolbarScrollRef, updateToolbarHint)

/**
 * 选函数或哨兵：切到 L2 高亮依赖链；只有选哨兵才让位详情面板（哨兵面板接替）。
 * 清空选择器只清这一类高亮，不动层级、搜索和面板。
 */
function chooseDependency(kind: 'function' | 'sentinel', id: string) {
  const token = ++selectionToken
  if (!id) {
    if (kind === 'function') functionId.value = ''
    else sentinelId.value = ''
    return
  }
  clearSearch()
  if (kind === 'function') {
    functionId.value = id
    sentinelId.value = ''
  } else {
    sentinelId.value = id
    functionId.value = ''
    detail.value = null
  }
  if (level.value !== '2') level.value = '2'
  const alive = () => selectionToken === token && (kind !== 'sentinel' || sentinelId.value === id)
  // 等 L2 节点完成测量再适配；哨兵在适配落定后再让位面板，用实时节点几何
  window.setTimeout(() => {
    if (!alive()) return
    const fitted = fitView({ padding: 0.2, minZoom: 0.35, maxZoom: 0.88, duration: 280 })
    if (kind !== 'sentinel') return
    const targets = new Set(props.workspace.sentinels.find((item) => item.id === id)?.bindings.map((binding) => binding.object_type_id) ?? [])
    void fitted.then(() => {
      if (alive()) yieldToPanel(getNodes.value.filter((node) => targets.has(node.id)).map((node) => node.id))
    }, () => {})
  }, 120)
}

function clearDependency() {
  functionId.value = ''
  sentinelId.value = ''
}

// 画布内浮动面板同一时间只留一个：点节点、点关系即让位哨兵面板，哨兵高亮一起清掉
function onNodeClick({ node }: NodeMouseEvent<StructureNode>) {
  sentinelId.value = ''
  if (!node.data) return
  detail.value = nodeSelection(node.data)
  yieldToPanel([node.id])
}

function onEdgeClick({ edge }: EdgeMouseEvent<StructureEdge>) {
  if (edge.data?.kind !== 'relation' || !edge.data.entityId) return
  sentinelId.value = ''
  detail.value = { kind: 'relation', id: edge.data.entityId }
  yieldToPanel([edge.source, edge.target])
}

/** 点空白只关面板；搜索高亮要点搜索框的 × 才清（照参考）。 */
function onPaneClick() {
  detail.value = null
  sentinelId.value = ''
}

function onSelectElement(selection: DetailSelection) {
  detail.value = selection
  const { nodeId } = selectionElementId(selection)
  if (nodeId) focusNode(nodeId, selection.parentObjectId ? [selection.parentObjectId] : [])
}

// ===== 拖拽保存 =====
const drag = shallowRef<{
  objectId: string
  parentStart: { x: number; y: number }
  childStarts: Record<string, { x: number; y: number }>
} | null>(null)

function onDragStart({ node }: NodeDragEvent<StructureNode>) {
  dragging = true
  if (levelValue.value !== 2 || node.data?.kind !== 'object') {
    drag.value = null
    return
  }
  const childStarts: Record<string, { x: number; y: number }> = {}
  nodes.value.forEach((item) => {
    if (item.data?.parentObjectId === node.id) childStarts[item.id] = { ...item.position }
  })
  drag.value = { objectId: node.id, parentStart: { ...node.position }, childStarts }
}

/** 拖动中按实时位置重挑连接边（照参考）；连接边没变时不替换边数组。 */
function rerouteLive(dragged: StructureNode[]) {
  const moved = new Map(dragged.map((item) => [item.id, item.position]))
  const current = nodes.value.map((item) => {
    const position = moved.get(item.id)
    return position ? { ...item, position } : item
  })
  const routed = withArrows(routeStructureEdges(baseEdges.value, current))
  if (!sameEdgeHandles(edges.value, routed)) edges.value = routed
}

function onDrag({ node, nodes: dragged }: NodeDragEvent<StructureNode>) {
  const group = drag.value
  if (group && group.objectId === node.id) {
    const dx = node.position.x - group.parentStart.x
    const dy = node.position.y - group.parentStart.y
    nodes.value = nodes.value.map((item) => {
      const start = group.childStarts[item.id]
      return start ? { ...item, position: { x: start.x + dx, y: start.y + dy } } : item
    })
  }
  rerouteLive(dragged.length ? dragged : [node])
}

function onDragStop({ node }: NodeDragEvent<StructureNode>) {
  const group = drag.value
  drag.value = null
  dragging = false
  // 落点确定后按最终位置再挑一次连接边，避免边从卡片背面穿出
  edges.value = withArrows(routeStructureEdges(baseEdges.value, nodes.value))

  if (!group || group.objectId !== node.id) {
    if (levelValue.value === 1) scheduleSave({ [`l1:${node.id}`]: node.position })
    else if (node.data?.kind !== 'object') scheduleSave({ [`l2:${node.id}`]: node.position })
    return
  }
  const dx = node.position.x - group.parentStart.x
  const dy = node.position.y - group.parentStart.y
  const positions: CanvasLayout = {}
  Object.entries(group.childStarts).forEach(([id, start]) => {
    positions[`l2:${id}`] = { x: start.x + dx, y: start.y + dy }
  })
  // L2 整组拖：对象改写共享锚点，显示位移按除数折回 l1 键（放大绕质心，需扣掉质心跟随项）
  const base = unsavedPosition(`l1:${node.id}`) ?? anchors.value.get(node.id)
  if (base) {
    const divisor = l2WritebackDivisor(props.workspace.objectTypes.length)
    positions[`l1:${node.id}`] = { x: base.x + dx / divisor, y: base.y + dy / divisor }
  }
  scheduleSave(positions)
}

function onInit() {
  ready.value = true
}

function onViewportChange({ zoom: z }: { zoom: number }) {
  zoom.value = z
}

// ===== 生命周期：切标签立即提交未保存布局；Esc 关面板 =====
let listening = false

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (detail.value === null && sentinelId.value === '') return
  const target = event.target
  if (target instanceof Element && target.closest('input, textarea, [contenteditable="true"], [role="dialog"], [role="listbox"]')) return
  if (document.querySelector('[role="dialog"], [role="listbox"]')) return
  detail.value = null
  sentinelId.value = ''
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') flushLayoutNow()
}

function start() {
  if (listening) return
  listening = true
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('visibilitychange', onVisibilityChange)
}

function stop() {
  if (!listening) return
  listening = false
  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  flushLayoutNow()
}

onMounted(start)
onActivated(start)
onDeactivated(stop)
onBeforeUnmount(() => {
  stop()
  disposeSaver()
})

const searchKindLabel = (kind: SearchKind) => SEARCH_KIND_LABEL[kind]

const READONLY_HINT = '当前页面只允许调整并保存画布布局，不允许修改本体模型结构'

/** 小地图按节点种类取色；CSS 变量在 SVG 的 fill 里同样生效。 */
function minimapColor(node: { data?: unknown }) {
  const kind = (node.data as { kind?: string } | undefined)?.kind
  if (kind === 'property') return 'var(--status-think)'
  if (kind === 'action') return 'var(--status-warning)'
  return 'var(--ui-primary)'
}
</script>

<template>
  <div :class="$style.root">
    <div :class="$style.toolbar">
      <div :class="$style.toolbarMain">
        <div ref="toolbarScrollRef" :class="$style.toolbarScroll" @scroll.passive="updateToolbarHint">
          <URadioGroup
            :model-value="level"
            :items="LEVEL_ITEMS"
            orientation="horizontal"
            variant="table"
            indicator="hidden"
            size="sm"
            :ui="{ fieldset: $style.levelGroup, item: $style.levelItem }"
            aria-label="图谱视角"
            @update:model-value="changeLevel"
          />

          <UInputMenu
            v-model="searchSelection"
            v-model:search-term="searchTerm"
            :open="searchMenuOpen"
            :items="searchResults"
            by="id"
            ignore-filter
            clear
            :reset-search-term-on-select="false"
            icon="i-lucide-search"
            :placeholder="level === '1' ? '搜索对象实体或实体关系' : '搜索对象、关系、属性或动作'"
            :class="$style.search"
            aria-label="搜索本体结构"
            @update:open="(value: boolean) => (searchOpen = value)"
            @update:model-value="(value: SearchResult | null) => onSearchSelect(value)"
            @input="onSearchInput"
          >
            <template #item="{ item }">
              <div :class="$style.option">
                <span :class="[$style.kindPill, $style[`kind-${item.kind}`]]">{{ searchKindLabel(item.kind) }}</span>
                <span :class="$style.optionText">
                  <span :class="$style.optionLabel">{{ item.label }}</span>
                  <span :class="$style.optionMeta">{{ item.technicalName }}<template v-if="item.context"> · {{ item.context }}</template></span>
                </span>
                <i class="icon icon-chevron-right" :class="$style.optionArrow" aria-hidden="true"></i>
              </div>
            </template>
            <template #empty>
              <p :class="$style.optionEmpty" aria-live="polite">当前 L{{ level }} 视角没有匹配项</p>
            </template>
          </UInputMenu>

          <span :class="$style.toolbarDivider" aria-hidden="true"></span>

          <USelectMenu
            :model-value="functionId"
            :items="functionItems"
            value-key="value"
            :search-input="false"
            placeholder="计算函数 · 查看使用关系"
            icon="i-lucide-square-function"
            clear
            :class="$style.picker"
            :ui="{ content: $style.pickerContent }"
            aria-label="查看计算函数使用关系"
            @update:model-value="(value: unknown) => chooseDependency('function', String(value ?? ''))"
          >
            <template #content-top>
              <div :class="$style.pickerHead">
                <span>计算函数</span>
                <span :class="$style.pickerCount">{{ functionItems.length }}</span>
              </div>
            </template>
            <template #item-label="{ item }">
              <span :class="$style.pickerLabel">{{ item.label }}</span>
            </template>
            <template #item-description="{ item }">
              <span :class="$style.pickerLines">
                <span :class="$style.pickerTech">{{ item.technicalName }}</span>
                <span v-if="item.meta">{{ item.meta }}</span>
                <span v-if="item.description">{{ item.description }}</span>
              </span>
            </template>
            <template #empty>
              <p :class="$style.optionEmpty">当前发布版暂无计算函数</p>
            </template>
          </USelectMenu>
          <USelectMenu
            :model-value="sentinelId"
            :items="sentinelItems"
            value-key="value"
            :search-input="false"
            placeholder="哨兵规则 · 查看覆盖范围"
            icon="i-lucide-shield-check"
            clear
            :class="$style.picker"
            :ui="{ content: $style.pickerContent }"
            aria-label="查看哨兵规则覆盖范围"
            @update:model-value="(value: unknown) => chooseDependency('sentinel', String(value ?? ''))"
          >
            <template #content-top>
              <div :class="$style.pickerHead">
                <span>哨兵规则</span>
                <span :class="$style.pickerCount">{{ sentinelItems.length }}</span>
                <span :class="$style.pickerSources">公共哨兵 {{ sentinelSourceCounts.builtin }} · 动态哨兵 {{ sentinelSourceCounts.dynamic }}</span>
              </div>
            </template>
            <template #item-label="{ item }">
              <span :class="$style.pickerLabelRow">
                <span :class="$style.pickerLabel">{{ item.label }}</span>
                <span :class="[$style.sourceBadge, { [$style.sourceDynamic]: item.dynamic }]">{{ item.dynamic ? '动态哨兵' : '公共哨兵' }}</span>
              </span>
            </template>
            <template #item-description="{ item }">
              <span :class="$style.pickerLines">
                <span :class="$style.pickerTech">{{ item.technicalName }}</span>
                <span v-if="item.meta">{{ item.meta }}</span>
                <span v-if="item.description">{{ item.description }}</span>
              </span>
            </template>
            <template #empty>
              <p :class="$style.optionEmpty">当前发布版暂无哨兵规则</p>
            </template>
          </USelectMenu>
        </div>
        <span v-if="toolbarMoreRight" :class="$style.toolbarFade" aria-hidden="true"></span>
      </div>

      <div :class="$style.toolbarActions">
        <UButton icon="i-lucide-file-text" label="业务文档" color="neutral" variant="outline" title="查看当前本体结构关联的需求文档" @click="docOpen = true" />
        <UButton icon="i-lucide-shapes" label="业务模型" color="neutral" variant="outline" title="查看业务澄清沉淀的七类业务模型" @click="businessOpen = true" />
      </div>
    </div>

    <div ref="canvasRef" :class="$style.canvas">
      <VueFlow
        v-model:nodes="nodes"
        v-model:edges="edges"
        :node-types="nodeTypes"
        :edge-types="edgeTypes"
        :nodes-draggable="true"
        :nodes-connectable="false"
        :edges-reconnectable="false"
        :elements-selectable="true"
        :min-zoom="0.2"
        :max-zoom="2.4"
        :pro-options="{ hideAttribution: true }"
        @node-click="onNodeClick"
        @edge-click="onEdgeClick"
        @pane-click="onPaneClick"
        @node-drag-start="onDragStart"
        @node-drag="onDrag"
        @node-drag-stop="onDragStop"
        @init="onInit"
        @viewport-change="onViewportChange"
      >
        <Background :gap="22" :size="1.2" color="var(--ui-border-muted)" />
        <Controls :show-interactive="false" position="top-left" :fit-view-options="FIT_OPTIONS" />
        <Panel position="top-left" :class="$style.zoomBadge">{{ Math.round(zoom * 100) }}%</Panel>
        <MiniMap
          position="bottom-left"
          pannable
          zoomable
          :width="150"
          :height="96"
          :node-color="minimapColor"
          mask-color="color-mix(in srgb, var(--bg-deep) 55%, transparent)"
        />
      </VueFlow>

      <div :class="$style.status">
        <i class="icon icon-layers" :class="$style.statusIcon" aria-hidden="true"></i>
        <span :class="$style.statusScope">{{ scopeText }}</span>
        <template v-if="saveText || saveState === 'error'">
          <span :class="$style.divider" aria-hidden="true"></span>
          <button
            v-if="saveState === 'error'"
            type="button"
            :class="$style.saveError"
            :title="saveErrorHint"
            @click="flushLayout()"
          >
            <i class="icon icon-circle-alert" aria-hidden="true"></i>
            <span>{{ saveErrorText }} · 点击重试</span>
          </button>
          <span v-else :class="[$style.saveState, $style[`save-${saveState}`]]" role="status" aria-live="polite">
            <i class="icon" :class="saveIcon" aria-hidden="true"></i>
            <span>{{ saveText }}</span>
          </span>
        </template>
        <span :class="$style.divider" aria-hidden="true"></span>
        <span :class="$style.statusItem">发布版 <span :class="$style.statusVersion">{{ workspace.version }}</span></span>
        <span :class="$style.divider" aria-hidden="true"></span>
        <span :class="[$style.statusItem, $style.readonly]" :title="READONLY_HINT">
          <i class="icon icon-shield-check" aria-hidden="true"></i>
          发布快照 · 结构只读
        </span>
      </div>

      <div v-if="dependency" :class="$style.summary">
        <i class="icon icon-sparkles" :class="sentinelId ? $style.summarySentinel : $style.summaryFunction" aria-hidden="true"></i>
        <span :class="$style.summaryText">{{ dependency.summary || '没有找到直接使用节点' }}</span>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="xs" square aria-label="清除依赖高亮" @click="clearDependency" />
      </div>

      <ElementPanel
        v-if="detail && !activeSentinel"
        :workspace="workspace"
        :selection="detail"
        @close="detail = null"
        @select="onSelectElement"
        @choose-function="(id: string) => chooseDependency('function', id)"
        @choose-sentinel="(id: string) => chooseDependency('sentinel', id)"
      />

      <SentinelPanel
        v-if="activeSentinel"
        :ontology-id="ontologyId"
        :ontology-name="ontologyName"
        :workspace="workspace"
        :sentinel="activeSentinel"
        @close="sentinelId = ''"
      />
    </div>

    <DocModal
      v-model:open="docOpen"
      :ontology-id="ontologyId"
      :ontology-name="ontologyName"
      :version-id="workspace.versionId"
      :version-label="workspace.version"
    />
    <BusinessModelModal v-model:open="businessOpen" :ontology-id="ontologyId" />
  </div>
</template>

<style module src="./index.module.css"></style>
