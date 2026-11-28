import { computed, inject, onScopeDispose, provide, ref, shallowRef, watch, type InjectionKey, type Ref } from 'vue'
// 只取配色组合式，不走 @/components 桶文件（它带 .vue，单测环境不编译模板）。
import { useChartTheme } from '@/components/chart/theme'
import { ApiError } from '@/http'
import * as networkApi from '@/http/ontology/network'
import type {
  NetworkGraphData,
  NetworkGraphNode,
  NetworkImpactResult,
  NetworkInstanceDetail,
  NetworkOntologySection,
  NetworkPathResult,
} from '@/interfaces/ontology/model'
import { legendItems, mergeOverlay, ontologyColorMap } from './network-model'
import {
  buildHighlight,
  defaultSelection,
  instanceOptions,
  isSelectable,
  orderSelection,
  parseProposedValue,
  type NetworkMode,
} from './network-view'

/** 画布对外的视图控制，由画布组件挂上来。 */
export interface NetworkCanvasApi {
  zoomBy: (factor: number) => void
  fit: () => void
  focusNode: (nodeId: string) => void
}

const GRAPH_DEBOUNCE_MS = 300
const PATH_MAX_DEPTH = 5
const PATH_MAX_COUNT = 3
const IMPACT_MAX_DEPTH = 3

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof ApiError || error instanceof Error) return error.message || fallback
  return fallback
}

/** 单个实例节点的详情加载：按节点 id 缓存，切换节点时丢弃过期响应。 */
function useInstanceDetail(node: Ref<NetworkGraphNode | null>, cache: Map<string, NetworkInstanceDetail>) {
  const detail = shallowRef<NetworkInstanceDetail | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let seq = 0

  async function load(force = false) {
    const current = node.value
    const token = ++seq
    error.value = null
    if (!current || current.kind !== 'instance') {
      detail.value = null
      loading.value = false
      return
    }
    const cached = cache.get(current.id)
    if (cached && !force) {
      detail.value = cached
      loading.value = false
      return
    }
    detail.value = null
    loading.value = true
    try {
      const result = await networkApi.getInstanceDetail(current.ontologyId, current.entityId)
      cache.set(current.id, result)
      if (token === seq) detail.value = result
    } catch (cause) {
      if (token === seq) error.value = messageOf(cause, '实例详情加载失败')
    } finally {
      if (token === seq) loading.value = false
    }
  }

  watch(() => node.value?.id, () => void load(), { immediate: true })
  onScopeDispose(() => { seq += 1 })

  return { detail, loading, error, reload: () => load(true) }
}

/** 本体网络页的全部状态与动作：页面创建后 provide，子组件 inject。 */
export function createNetworkExplorer() {
  // ── 数据范围 ──
  const overview = shallowRef<NetworkOntologySection[]>([])
  const overviewLoading = ref(false)
  const overviewError = ref<string | null>(null)
  const selectedIds = ref<string[]>([])
  let seeded = false
  let overviewSeq = 0

  // ── 展示 ──
  const level = ref<1 | 2>(1)
  const limitPerType = ref<5 | 10 | 20>(10)
  const bridgeSameName = ref(true)
  const query = ref('')

  // ── 图 ──
  const graph = shallowRef<NetworkGraphData | null>(null)
  const graphLoading = ref(false)
  const graphError = ref<string | null>(null)
  let graphSeq = 0
  let graphTimer: ReturnType<typeof setTimeout> | undefined

  const selectableOverview = computed(() => overview.value.filter(isSelectable))
  const orderedSelection = computed(() => orderSelection(overview.value, selectedIds.value))

  // 按可选本体在总览里的顺序取色：勾选、取消不会让其他本体换颜色。
  const theme = useChartTheme()
  const colors = computed(() => ontologyColorMap(selectableOverview.value, theme.value.series))
  const otherColor = computed(() => theme.value.muted)

  const graphParams = computed(() => ({
    ontology_ids: orderedSelection.value,
    level: level.value,
    limit_per_type: limitPerType.value,
    bridge_same_name: bridgeSameName.value,
    // L1 只有对象类型，搜索只对 L2 的实例生效。
    query: level.value === 2 ? query.value.trim() || undefined : undefined,
  }))

  async function loadOverview() {
    const token = ++overviewSeq
    overviewLoading.value = true
    overviewError.value = null
    try {
      const result = await networkApi.getOverview()
      if (token !== overviewSeq) return
      overview.value = result
      if (!seeded) {
        seeded = true
        selectedIds.value = defaultSelection(result)
      }
    } catch (cause) {
      if (token === overviewSeq) overviewError.value = messageOf(cause, '本体清单加载失败')
    } finally {
      if (token === overviewSeq) overviewLoading.value = false
    }
  }

  async function loadGraph() {
    clearTimeout(graphTimer)
    const token = ++graphSeq
    const params = graphParams.value
    if (!params.ontology_ids.length) {
      graph.value = null
      graphLoading.value = false
      graphError.value = null
      return
    }
    graphLoading.value = true
    graphError.value = null
    try {
      const result = await networkApi.getGraph(params)
      if (token !== graphSeq) return
      graph.value = result
    } catch (cause) {
      if (token === graphSeq) graphError.value = messageOf(cause, '本体网络加载失败')
    } finally {
      if (token === graphSeq) graphLoading.value = false
    }
  }

  function scheduleGraph() {
    clearTimeout(graphTimer)
    // 首次加载不等防抖；之后连续勾选、输入合并成一次请求。
    graphTimer = setTimeout(() => void loadGraph(), graph.value ? GRAPH_DEBOUNCE_MS : 0)
  }

  function refresh() {
    void loadOverview()
    void loadGraph()
  }

  function toggleOntology(id: string, checked: boolean) {
    const set = new Set(selectedIds.value)
    if (checked) set.add(id)
    else set.delete(id)
    selectedIds.value = orderSelection(overview.value, [...set])
  }

  function selectAll() {
    selectedIds.value = selectableOverview.value.map((item) => item.id)
  }

  function clearSelection() {
    selectedIds.value = []
  }

  // ── 分析 ──
  const mode = ref<NetworkMode>('browse')

  const pathSourceId = ref<string | undefined>()
  const pathTargetId = ref<string | undefined>()
  const pathResult = shallowRef<NetworkPathResult | null>(null)
  const pathIndex = ref(0)
  const pathLoading = ref(false)
  const pathError = ref<string | null>(null)
  let pathSeq = 0

  const impactInstanceId = ref<string | undefined>()
  const impactProperty = ref<string | undefined>()
  const proposedValue = ref('')
  const impactResult = shallowRef<NetworkImpactResult | null>(null)
  const impactLoading = ref(false)
  const impactError = ref<string | null>(null)
  let impactSeq = 0

  watch(() => JSON.stringify(graphParams.value), () => {
    // 范围变了，旧的分析结果对不上新图，先清掉。
    clearPath()
    clearImpact()
    scheduleGraph()
  })

  const overlay = computed(() => {
    if (mode.value === 'path') return pathResult.value
    if (mode.value === 'impact') return impactResult.value
    return null
  })

  const displayGraph = computed(() => {
    const base = graph.value ?? { nodes: [], edges: [] }
    const extra = overlay.value
    return mergeOverlay(base, extra?.nodes ?? [], extra?.edges ?? [])
  })

  const nodeById = computed(() => new Map(displayGraph.value.nodes.map((node) => [node.id, node])))
  const allInstanceOptions = computed(() => instanceOptions(displayGraph.value.nodes))
  const pathSource = computed(() => (pathSourceId.value && nodeById.value.get(pathSourceId.value)) || null)
  const pathTarget = computed(() => (pathTargetId.value && nodeById.value.get(pathTargetId.value)) || null)
  const impactInstance = computed(() => (impactInstanceId.value && nodeById.value.get(impactInstanceId.value)) || null)
  // 路径只在单个本体内查找，终点限定为起点所属本体的实例。
  const targetOptions = computed(() =>
    pathSource.value ? allInstanceOptions.value.filter((item) => item.ontologyId === pathSource.value!.ontologyId) : allInstanceOptions.value)

  const legend = computed(() => legendItems(graph.value?.ontologies ?? [], colors.value, otherColor.value))

  const highlight = computed(() => buildHighlight(mode.value, pathResult.value, pathIndex.value, impactResult.value))

  function setPathSource(nodeId: string | undefined) {
    pathSourceId.value = nodeId
    const source = nodeId ? nodeById.value.get(nodeId) : null
    if (source && pathTarget.value && pathTarget.value.ontologyId !== source.ontologyId) pathTargetId.value = undefined
    pathResult.value = null
    pathError.value = null
  }

  function setPathTarget(nodeId: string | undefined) {
    pathTargetId.value = nodeId
    const target = nodeId ? nodeById.value.get(nodeId) : null
    if (target && pathSource.value && pathSource.value.ontologyId !== target.ontologyId) pathSourceId.value = undefined
    pathResult.value = null
    pathError.value = null
  }

  async function runPath() {
    const source = pathSource.value
    const target = pathTarget.value
    if (!source || !target || source.id === target.id) {
      pathError.value = '请选择两个不同的实例作为起点和终点'
      return
    }
    const token = ++pathSeq
    pathLoading.value = true
    pathError.value = null
    try {
      const result = await networkApi.findPaths(source.ontologyId, {
        sourceInstanceId: source.entityId,
        targetInstanceId: target.entityId,
        maxDepth: PATH_MAX_DEPTH,
        maxPaths: PATH_MAX_COUNT,
      })
      if (token !== pathSeq) return
      pathResult.value = result
      pathIndex.value = 0
    } catch (cause) {
      if (token === pathSeq) pathError.value = messageOf(cause, '路径查找失败')
    } finally {
      if (token === pathSeq) pathLoading.value = false
    }
  }

  function clearPath() {
    pathSeq += 1
    pathLoading.value = false
    pathResult.value = null
    pathError.value = null
  }

  function setImpactInstance(nodeId: string | undefined) {
    if (impactInstanceId.value !== nodeId) {
      impactProperty.value = undefined
      proposedValue.value = ''
    }
    impactInstanceId.value = nodeId
    impactResult.value = null
    impactError.value = null
  }

  const detailCache = new Map<string, NetworkInstanceDetail>()
  const impactDetail = useInstanceDetail(impactInstance, detailCache)

  async function runImpact() {
    const instance = impactInstance.value
    const detail = impactDetail.detail.value
    if (!instance || !detail) {
      impactError.value = '请先选择一个实例'
      return
    }
    if (!impactProperty.value || !proposedValue.value.trim()) {
      impactError.value = '请选择属性并输入拟变更值'
      return
    }
    const property = detail.objectType.properties.find((item) => item.name === impactProperty.value)
    const token = ++impactSeq
    impactLoading.value = true
    impactError.value = null
    try {
      const result = await networkApi.analyzeImpact(instance.ontologyId, {
        instanceId: instance.entityId,
        property: impactProperty.value,
        proposedValue: parseProposedValue(proposedValue.value, property?.type),
        maxDepth: IMPACT_MAX_DEPTH,
      })
      if (token !== impactSeq) return
      impactResult.value = result
    } catch (cause) {
      if (token === impactSeq) impactError.value = messageOf(cause, '影响推演失败')
    } finally {
      if (token === impactSeq) impactLoading.value = false
    }
  }

  function clearImpact() {
    impactSeq += 1
    impactLoading.value = false
    impactResult.value = null
    impactError.value = null
  }

  // ── 节点选中 ──
  const selectedNodeId = ref<string | undefined>()
  const selectedNode = computed(() => (selectedNodeId.value && nodeById.value.get(selectedNodeId.value)) || null)
  const selectedDetail = useInstanceDetail(selectedNode, detailCache)

  // 新图里已经没有的节点，相关选择一并失效。
  watch(nodeById, (nodes) => {
    if (selectedNodeId.value && !nodes.has(selectedNodeId.value)) selectedNodeId.value = undefined
    if (pathSourceId.value && !nodes.has(pathSourceId.value)) pathSourceId.value = undefined
    if (pathTargetId.value && !nodes.has(pathTargetId.value)) pathTargetId.value = undefined
    if (impactInstanceId.value && !nodes.has(impactInstanceId.value)) setImpactInstance(undefined)
  })

  // ── 画布控制 ──
  const canvas = shallowRef<NetworkCanvasApi | null>(null)

  function focusNode(nodeId: string | undefined) {
    if (!nodeId) return
    selectedNodeId.value = nodeId
    canvas.value?.focusNode(nodeId)
  }

  function startPathFrom(nodeId: string, end: 'source' | 'target') {
    mode.value = 'path'
    if (end === 'source') setPathSource(nodeId)
    else setPathTarget(nodeId)
  }

  function startImpactFrom(nodeId: string) {
    mode.value = 'impact'
    setImpactInstance(nodeId)
  }

  onScopeDispose(() => {
    clearTimeout(graphTimer)
    overviewSeq += 1
    graphSeq += 1
    pathSeq += 1
    impactSeq += 1
  })

  return {
    overview,
    overviewLoading,
    overviewError,
    selectableOverview,
    colors,
    otherColor,
    selectedIds,
    orderedSelection,
    loadOverview,
    toggleOntology,
    selectAll,
    clearSelection,

    level,
    limitPerType,
    bridgeSameName,
    query,

    graph,
    graphLoading,
    graphError,
    loadGraph,
    refresh,
    displayGraph,
    nodeById,
    legend,

    mode,
    allInstanceOptions,
    targetOptions,
    pathSourceId,
    pathTargetId,
    pathResult,
    pathIndex,
    pathLoading,
    pathError,
    setPathSource,
    setPathTarget,
    runPath,
    clearPath,

    impactInstanceId,
    impactInstance,
    impactProperty,
    proposedValue,
    impactResult,
    impactLoading,
    impactError,
    impactDetail,
    setImpactInstance,
    runImpact,
    clearImpact,

    highlight,
    selectedNodeId,
    selectedNode,
    selectedDetail,

    canvas,
    focusNode,
    startPathFrom,
    startImpactFrom,
  }
}

export type NetworkExplorer = ReturnType<typeof createNetworkExplorer>

const EXPLORER_KEY: InjectionKey<NetworkExplorer> = Symbol('ontology-network-explorer')

export function provideNetworkExplorer(): NetworkExplorer {
  const explorer = createNetworkExplorer()
  provide(EXPLORER_KEY, explorer)
  return explorer
}

export function useNetworkExplorer(): NetworkExplorer {
  const explorer = inject(EXPLORER_KEY)
  if (!explorer) throw new Error('useNetworkExplorer 必须在本体网络页内使用')
  return explorer
}
