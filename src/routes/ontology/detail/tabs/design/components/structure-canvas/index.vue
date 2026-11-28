<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, provide, ref, shallowRef, watch } from 'vue'
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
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
import { saveStatusLabel } from '../../save-status'
import {
  SEARCH_KIND_LABEL,
  buildSearchIndex,
  buildStructureGraph,
  decorateStructure,
  filterSearch,
  functionUsage,
  l2WritebackDivisor,
  nodeSelection,
  routeStructureEdges,
  selectionElementId,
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
  ontologyId: string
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
  { value: '1', label: 'L1 概览' },
  { value: '2', label: 'L2 展开' },
]

const { fitView, getNodes } = setupVueFlow<StructureNode, StructureEdge>()

const level = ref<'1' | '2'>('1')
const levelValue = computed(() => Number(level.value) as 1 | 2)
const nodes = shallowRef<StructureNode[]>([])
const edges = shallowRef<StructureEdge[]>([])
/** 未带箭头与连接点的原始边：拖拽落点后按新位置重新挑边时用。 */
const baseEdges = shallowRef<StructureEdge[]>([])
const detail = ref<DetailSelection | null>(null)
const activeSentinelId = ref<string | null>(null)
const searchSelection = ref<SearchResult | null>(null)
const searchTerm = ref('')
const searchFocus = ref<SearchFocus | null>(null)
const functionId = ref('')
const sentinelId = ref('')
const docOpen = ref(false)
const businessOpen = ref(false)
const ready = ref(false)
/** 保存成功的坐标并入画布输入：版本刷新前切层级不丢位置。 */
const layoutOverlay = ref<CanvasLayout>({})

const layout = computed<CanvasLayout>(() => ({ ...props.workspace.canvasLayout, ...layoutOverlay.value }))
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
  save: (positions) => workspaceApi.saveLayout(props.ontologyId, { versionId: props.workspace.versionId, positions }),
  // 只更新 overlay，不重建节点：屏幕上的位置已经是用户拖到的位置，重建会让刚放下的卡片跳一下
  onSaved: (result) => {
    layoutOverlay.value = { ...result.positions }
  },
  onReload: () => emit('reload'),
})

const activeSentinel = computed<StructureSentinel | null>(() => {
  const id = activeSentinelId.value
  return id ? props.workspace.sentinels.find((item) => item.id === id) ?? null : null
})

// ===== 图构建 =====
const graph = computed(() => buildStructureGraph(props.workspace, levelValue.value))

function withArrows(items: StructureEdge[]) {
  return items.map((edge) => (edge.data?.kind === 'relation' ? { ...edge, markerEnd: ARROW } : edge))
}

function rebuild(fit: boolean) {
  const built = graph.value
  baseEdges.value = built.edges
  edges.value = withArrows(built.edges)
  nodes.value = built.nodes
  if (fit) fitCanvas()
}

/** 等节点完成测量再适配：Vue Flow 靠 ResizeObserver 量卡片尺寸，立即 fit 会读到 0。 */
function fitCanvas(duration = 0) {
  window.setTimeout(() => void fitView({ ...FIT_OPTIONS, duration }), 80)
}

watch(graph, () => rebuild(ready.value), { immediate: true })
watch(ready, (value) => {
  if (value) fitCanvas()
})

watch(() => props.workspace.versionId, () => {
  layoutOverlay.value = {}
  resetSaver()
  clearSelection()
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
const functionItems = computed(() => props.workspace.functions.map((fn) => ({ value: fn.id, label: fn.displayName || fn.name })))
const sentinelItems = computed(() => props.workspace.sentinels.map((item) => ({ value: item.id, label: item.displayName || item.name })))

const scopeText = computed(() => {
  const objects = props.workspace.objectTypes.length
  const links = props.workspace.linkTypes.length
  if (levelValue.value === 1) return `L1 · ${objects} 对象 · ${links} 关系`
  const properties = props.workspace.objectTypes.reduce((sum, item) => sum + item.properties.length, 0)
  return `L2 · ${objects} 对象 · ${links} 关系 · ${properties} 属性 · ${props.workspace.actions.length} 动作`
})

const saveText = computed(() => saveStatusLabel(saveState.value, saveCountdown.value))
const saveErrorText = computed(() => {
  const error = saveError.value
  if (!error) return '保存失败'
  return error.status ? `保存失败（${error.status}）：${error.reason}` : `保存失败：${error.reason}`
})
const saveIcon = computed(() => {
  if (saveState.value === 'saving') return 'icon-loader-circle'
  if (saveState.value === 'saved') return 'icon-check'
  return 'icon-clock-3'
})

// ===== 选择与聚焦 =====
function clearSelection() {
  detail.value = null
  searchFocus.value = null
  searchSelection.value = null
  searchTerm.value = ''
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

function onSearchSelect(result: SearchResult | null) {
  if (!result) {
    searchFocus.value = null
    return
  }
  clearDependency()
  if (result.kind === 'relation') {
    const edge = baseEdges.value.find((item) => item.id === result.id)
    if (!edge) return
    searchFocus.value = { type: 'edge', id: edge.id, context: [edge.source, edge.target] }
    const targets = getNodes.value.filter((node) => node.id === edge.source || node.id === edge.target)
    void fitView({ nodes: targets, padding: 0.6, maxZoom: 1.25, duration: 320 })
    if (edge.data?.entityId) detail.value = { kind: 'relation', id: edge.data.entityId }
    return
  }
  const node = getNodes.value.find((item) => item.id === result.id)
  if (!node?.data) return
  focusNode(node.id, node.data.parentObjectId ? [node.data.parentObjectId] : [])
  detail.value = nodeSelection(node.data)
}

/** 选函数或哨兵：切到 L2 高亮依赖链；哨兵同时打开详情卡。 */
function chooseDependency(kind: 'function' | 'sentinel', id: string) {
  searchFocus.value = null
  searchSelection.value = null
  searchTerm.value = ''
  detail.value = null
  if (kind === 'function') {
    functionId.value = id
    sentinelId.value = ''
    activeSentinelId.value = null
  } else {
    sentinelId.value = id
    functionId.value = ''
    activeSentinelId.value = id || null
  }
  if (!id) return
  if (level.value !== '2') level.value = '2'
  else fitCanvas(280)
}

function clearDependency() {
  functionId.value = ''
  sentinelId.value = ''
  activeSentinelId.value = null
}

function onNodeClick({ node }: NodeMouseEvent<StructureNode>) {
  activeSentinelId.value = null
  if (node.data) detail.value = nodeSelection(node.data)
}

function onEdgeClick({ edge }: EdgeMouseEvent<StructureEdge>) {
  if (edge.data?.kind !== 'relation' || !edge.data.entityId) return
  activeSentinelId.value = null
  detail.value = { kind: 'relation', id: edge.data.entityId }
}

function onPaneClick() {
  detail.value = null
  activeSentinelId.value = null
  searchFocus.value = null
  searchSelection.value = null
  searchTerm.value = ''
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

function onDrag({ node }: NodeDragEvent<StructureNode>) {
  const group = drag.value
  if (!group || group.objectId !== node.id) return
  const dx = node.position.x - group.parentStart.x
  const dy = node.position.y - group.parentStart.y
  nodes.value = nodes.value.map((item) => {
    const start = group.childStarts[item.id]
    return start ? { ...item, position: { x: start.x + dx, y: start.y + dy } } : item
  })
}

function onDragStop({ node }: NodeDragEvent<StructureNode>) {
  const group = drag.value
  drag.value = null
  // 落点确定后按新位置重挑连接边，避免边从卡片背面穿出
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

// ===== 生命周期：切标签立即提交未保存布局；Esc 关面板 =====
let listening = false

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (detail.value === null && activeSentinelId.value === null) return
  const target = event.target
  if (target instanceof Element && target.closest('input, textarea, [contenteditable="true"], [role="dialog"], [role="listbox"]')) return
  if (document.querySelector('[role="dialog"], [role="listbox"]')) return
  detail.value = null
  activeSentinelId.value = null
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
      <URadioGroup
        :model-value="level"
        :items="LEVEL_ITEMS"
        orientation="horizontal"
        variant="table"
        indicator="hidden"
        size="sm"
        :ui="{ fieldset: $style.levelGroup, item: $style.levelItem }"
        aria-label="图谱层级"
        @update:model-value="changeLevel"
      />

      <UInputMenu
        v-model="searchSelection"
        v-model:search-term="searchTerm"
        :items="searchResults"
        by="id"
        ignore-filter
        clear
        :reset-search-term-on-select="false"
        icon="i-lucide-search"
        :placeholder="level === '1' ? '搜索对象或关系' : '搜索对象、关系、属性或动作'"
        :class="$style.search"
        aria-label="搜索画布元素"
        @update:model-value="(value: SearchResult | null) => onSearchSelect(value)"
      >
        <template #item="{ item }">
          <div :class="$style.option">
            <span :class="$style.optionLabel">{{ item.label }}</span>
            <span :class="$style.optionMeta">
              {{ searchKindLabel(item.kind) }}<template v-if="item.context"> · {{ item.context }}</template>
            </span>
          </div>
        </template>
        <template #empty>
          <p :class="$style.optionEmpty">{{ searchTerm.trim() ? '没有匹配的元素' : '输入名称开始搜索' }}</p>
        </template>
      </UInputMenu>

      <USelectMenu
        :model-value="functionId"
        :items="functionItems"
        value-key="value"
        placeholder="计算函数"
        icon="i-lucide-square-function"
        clear
        :class="$style.picker"
        aria-label="按计算函数高亮依赖"
        @update:model-value="(value: unknown) => chooseDependency('function', String(value ?? ''))"
      />
      <USelectMenu
        :model-value="sentinelId"
        :items="sentinelItems"
        value-key="value"
        placeholder="哨兵"
        icon="i-lucide-shield-check"
        clear
        :class="$style.picker"
        aria-label="按哨兵高亮覆盖范围"
        @update:model-value="(value: unknown) => chooseDependency('sentinel', String(value ?? ''))"
      />

      <span :class="$style.spacer"></span>

      <UButton icon="i-lucide-file-text" label="业务文档" color="neutral" variant="outline" @click="docOpen = true" />
      <UButton icon="i-lucide-shapes" label="业务模型" color="neutral" variant="outline" @click="businessOpen = true" />
    </div>

    <div :class="$style.canvas">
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
      >
        <Background :gap="22" :size="1.2" color="var(--ui-border-muted)" />
        <Controls :show-interactive="false" position="top-left" :fit-view-options="FIT_OPTIONS" />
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
        <span :class="$style.statusScope">{{ scopeText }}</span>
        <template v-if="saveText || saveState === 'error'">
          <span :class="$style.divider" aria-hidden="true"></span>
          <button
            v-if="saveState === 'error'"
            type="button"
            :class="$style.saveError"
            :title="saveErrorText"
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
      </div>

      <div v-if="dependency" :class="$style.summary">
        <i class="icon" :class="sentinelId ? 'icon-shield-check' : 'icon-square-function'" aria-hidden="true"></i>
        <span :class="$style.summaryText">{{ dependency.summary || '没有找到直接依赖的元素' }}</span>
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
        :workspace="workspace"
        :sentinel="activeSentinel"
        @close="activeSentinelId = null"
      />
    </div>

    <DocModal v-model:open="docOpen" :ontology-id="ontologyId" :version-id="workspace.versionId" :version-label="workspace.version" />
    <BusinessModelModal v-model:open="businessOpen" :ontology-id="ontologyId" />
  </div>
</template>

<style module src="./index.module.css"></style>
