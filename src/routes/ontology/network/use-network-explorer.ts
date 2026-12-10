import { computed, inject, onScopeDispose, provide, ref, shallowRef, watch, type InjectionKey, type Ref } from 'vue'
// 只取配色组合式，不走 @/components 桶文件（它带 .vue，单测环境不编译模板）。
import { useChartTheme } from '@/components/chart/theme'
import { ApiError } from '@/http'
import * as networkApi from '@/http/ontology/network'
import type { NetworkDirection } from '@/interfaces/ontology/api'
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
  zoom: number
  zoomBy: (factor: number) => void
  fit: () => void
  focusNode: (nodeId: string) => void
}

/** 操作区顶部那条可关闭的分析错误（同参考：路径、推演、实例详情共用）；详情失败带重试。 */
export interface NetworkAnalysisError {
  message: string
  source: 'analysis' | 'detail'
  retry?: () => void
}

const GRAPH_DEBOUNCE_MS = 300
/** 同参考：同一组参数 30 秒内切回来直接用上次的图，不重新请求。 */
const GRAPH_CACHE_MS = 30_000
/** 同参考：手动刷新后这段时间内的请求带 fresh=true，后端跳过缓存直接查库。 */
const FRESH_WINDOW_MS = 3_000
const PATH_MAX_DEPTH = 5
const PATH_MAX_COUNT = 3
/** 推演传播深度默认 3 跳，可选 1–4 跳（同参考）。 */
const IMPACT_DEFAULT_DEPTH = 3

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof ApiError || error instanceof Error) return error.message || fallback
  return fallback
}

/** 详情、路径、推演带的 release_id 已不是当前发布：画布过期了，要重新建图。 */
function isReleaseChanged(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'release_context_changed'
}

/** 建图时某本体所用的发布 ID；不在图里或未发布时为 null。 */
type ReleaseOf = (ontologyId: number) => number | null

/**
 * 单个实例节点的详情加载：固定读建图时的发布，按「发布 + 节点 id」缓存，切换节点时丢弃过期响应。
 * 重新建图后发布变了会自动重读；发布已切换（409）时交给 onReleaseChanged 重新建图。
 */
function useInstanceDetail(
  node: Ref<NetworkGraphNode | null>,
  cache: Map<string, NetworkInstanceDetail>,
  releaseOf: ReleaseOf,
  onReleaseChanged: () => void,
) {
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
    const releaseId = releaseOf(current.ontology_id)
    const key = `${releaseId ?? ''}|${current.id}`
    const cached = cache.get(key)
    if (cached && !force) {
      detail.value = cached
      loading.value = false
      return
    }
    detail.value = null
    loading.value = true
    try {
      const result = await networkApi.getInstanceDetail(current.ontology_id, current.entity_id, releaseId)
      cache.set(key, result)
      if (token === seq) detail.value = result
    } catch (cause) {
      if (token !== seq) return
      error.value = messageOf(cause, '实例详情加载失败')
      if (isReleaseChanged(cause)) onReleaseChanged()
    } finally {
      if (token === seq) loading.value = false
    }
  }

  watch(
    () => (node.value ? `${releaseOf(node.value.ontology_id) ?? ''}|${node.value.id}` : ''),
    () => void load(),
    { immediate: true },
  )
  onScopeDispose(() => { seq += 1 })

  return { detail, loading, error, reload: () => load(true) }
}

/** 本体网络页的全部状态与动作：页面创建后 provide，子组件 inject。 */
export function createNetworkExplorer() {
  // ── 数据范围 ──
  const overview = shallowRef<NetworkOntologySection[]>([])
  const overviewLoading = ref(false)
  const overviewError = ref<string | null>(null)
  const selectedIds = ref<number[]>([])
  let seeded = false
  let overviewSeq = 0
  let freshUntil = 0
  const isFresh = () => Date.now() < freshUntil

  // ── 展示 ──
  const level = ref<1 | 2>(1)
  const limitPerType = ref<5 | 10 | 20>(10)
  const bridgeSameName = ref(true)
  /** 输入框里的文字；回车提交后才进 query 参与建图（同参考）。 */
  const queryInput = ref('')
  const query = ref('')

  // ── 图 ──
  const graph = shallowRef<NetworkGraphData | null>(null)
  const graphLoading = ref(false)
  const graphError = ref<string | null>(null)
  let graphSeq = 0
  let graphTimer: ReturnType<typeof setTimeout> | undefined
  const graphCache = new Map<string, { data: NetworkGraphData; at: number }>()

  const selectableOverview = computed(() => overview.value.filter(isSelectable))
  const orderedSelection = computed(() => orderSelection(overview.value, selectedIds.value))

  // 同参考：按本次建图返回的本体顺序 10 色循环取色，勾选变化时颜色跟着变。
  const theme = useChartTheme()
  const colors = computed(() => ontologyColorMap(graph.value?.ontologies ?? [], theme.value.seriesExtended))
  /** 没取到分类色时（不在本次图里的本体、缺归属的节点）用的中性色。 */
  const otherColor = computed(() => theme.value.muted)

  const graphParams = computed(() => ({
    ontology_ids: orderedSelection.value,
    level: level.value,
    limit_per_type: limitPerType.value,
    bridge_same_name: bridgeSameName.value,
    // 同参考：L1 也带上搜索词，后端只在 L2 用它筛实例。
    query: query.value || undefined,
  }))

  function cachedGraph(key: string): NetworkGraphData | null {
    const entry = graphCache.get(key)
    if (!entry) return null
    if (Date.now() - entry.at < GRAPH_CACHE_MS) return entry.data
    graphCache.delete(key)
    return null
  }

  async function loadOverview() {
    const token = ++overviewSeq
    overviewLoading.value = true
    overviewError.value = null
    try {
      const result = await networkApi.getOverview({ fresh: isFresh() })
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
    graphError.value = null
    if (!params.ontology_ids.length) {
      graph.value = null
      graphLoading.value = false
      return
    }
    const key = JSON.stringify(params)
    const hit = cachedGraph(key)
    if (hit) {
      graph.value = hit
      graphLoading.value = false
      return
    }
    graphLoading.value = true
    try {
      const result = await networkApi.getGraph(params, { fresh: isFresh() })
      graphCache.set(key, { data: result, at: Date.now() })
      if (token !== graphSeq) return
      graph.value = result
    } catch (cause) {
      if (token !== graphSeq) return
      // 同参考：失败时画布照常显示（空图），错误放在操作区顶部。
      graph.value = null
      graphError.value = messageOf(cause, '本体网络加载失败')
    } finally {
      if (token === graphSeq) graphLoading.value = false
    }
  }

  function scheduleGraph() {
    clearTimeout(graphTimer)
    // 首次加载、命中缓存都不等防抖；之后连续勾选合并成一次请求。
    const params = graphParams.value
    if (!graph.value || !params.ontology_ids.length || cachedGraph(JSON.stringify(params))) {
      void loadGraph()
      return
    }
    graphTimer = setTimeout(() => void loadGraph(), GRAPH_DEBOUNCE_MS)
  }

  /** 同参考：手动刷新后 3 秒内的总览、建图请求都带 fresh=true，计数是最新的；之前缓存的图作废。 */
  function refresh() {
    freshUntil = Date.now() + FRESH_WINDOW_MS
    graphCache.clear()
    void loadOverview()
    void loadGraph()
  }

  // 每个本体建图时所用的发布：详情、路径、推演都带上它，后端发现发布已切换就拒绝，不会把两个版本混在一起。
  const releaseIds = computed(() => new Map((graph.value?.ontologies ?? []).map((item) => [item.id, item.release_id])))
  const releaseOf: ReleaseOf = (ontologyId) => releaseIds.value.get(ontologyId) ?? null

  function toggleOntology(id: number, checked: boolean) {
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
  /** 同参考：路径和推演共用一个方向，下拉放在路径表单里。 */
  const direction = ref<NetworkDirection>('both')
  /** 同参考：路径、推演共用一个加载态和一条可关闭的错误。 */
  const analysisLoading = ref(false)
  const analysisError = shallowRef<NetworkAnalysisError | null>(null)
  let analysisSeq = 0

  const pathSourceId = ref<string | undefined>()
  const pathTargetId = ref<string | undefined>()
  const pathResult = shallowRef<NetworkPathResult | null>(null)
  const pathIndex = ref(0)

  const impactProperty = ref<string | undefined>()
  const proposedValue = ref('')
  const impactDepth = ref(IMPACT_DEFAULT_DEPTH)
  const impactResult = shallowRef<NetworkImpactResult | null>(null)

  // 同参考：范围、层级、限量、桥接变了只重新建图，分析结果保留并叠加到新图上；只有提交搜索才清。
  watch(() => JSON.stringify(graphParams.value), scheduleGraph)

  /** 路径或推演结果（同一时刻只有一个），和当前模式无关，一直叠加到画布上。 */
  const overlay = computed(() => pathResult.value ?? impactResult.value)

  const displayGraph = computed(() => {
    const base = graph.value ?? { nodes: [], edges: [] }
    const extra = overlay.value
    return mergeOverlay(base, extra?.nodes ?? [], extra?.edges ?? [])
  })

  const nodeById = computed(() => new Map(displayGraph.value.nodes.map((node) => [node.id, node])))
  const allInstanceOptions = computed(() => instanceOptions(displayGraph.value.nodes))
  const pathSource = computed(() => (pathSourceId.value && nodeById.value.get(pathSourceId.value)) || null)
  const pathTarget = computed(() => (pathTargetId.value && nodeById.value.get(pathTargetId.value)) || null)
  // 路径只在单个本体内查找，终点限定为起点所属本体的实例。
  const targetOptions = computed(() =>
    pathSource.value ? allInstanceOptions.value.filter((item) => item.ontologyId === pathSource.value!.ontology_id) : allInstanceOptions.value)

  const legend = computed(() => legendItems(graph.value?.ontologies ?? [], colors.value, otherColor.value))

  const highlight = computed(() => buildHighlight(pathResult.value, pathIndex.value, impactResult.value))

  function setPathSource(nodeId: string | undefined) {
    pathSourceId.value = nodeId
    const source = nodeId ? nodeById.value.get(nodeId) : null
    if (source && pathTarget.value && pathTarget.value.ontology_id !== source.ontology_id) pathTargetId.value = undefined
  }

  function setPathTarget(nodeId: string | undefined) {
    pathTargetId.value = nodeId
    const target = nodeId ? nodeById.value.get(nodeId) : null
    if (target && pathSource.value && pathSource.value.ontology_id !== target.ontology_id) pathSourceId.value = undefined
  }

  /** 关掉画布上的分析摘要（✕）：清掉路径和推演结果，画布回到常态。 */
  function clearAnalysis() {
    pathResult.value = null
    impactResult.value = null
    pathIndex.value = 0
  }

  function dismissAnalysisError() {
    analysisError.value = null
  }

  function failAnalysis(cause: unknown, fallback: string) {
    analysisError.value = { message: messageOf(cause, fallback), source: 'analysis' }
    if (isReleaseChanged(cause)) {
      clearAnalysis()
      refresh()
    }
  }

  async function runPath() {
    const source = pathSource.value
    const target = pathTarget.value
    if (!source || !target || source.id === target.id) {
      analysisError.value = { message: '请选择两个不同的实例作为起点和终点', source: 'analysis' }
      return
    }
    const token = ++analysisSeq
    analysisLoading.value = true
    analysisError.value = null
    try {
      const result = await networkApi.findPaths(source.ontology_id, {
        source_instance_id: source.entity_id,
        target_instance_id: target.entity_id,
        direction: direction.value,
        max_depth: PATH_MAX_DEPTH,
        max_paths: PATH_MAX_COUNT,
        release_id: releaseOf(source.ontology_id),
      })
      if (token !== analysisSeq) return
      pathResult.value = result
      impactResult.value = null
      pathIndex.value = 0
    } catch (cause) {
      if (token === analysisSeq) failAnalysis(cause, '路径查找失败')
    } finally {
      if (token === analysisSeq) analysisLoading.value = false
    }
  }

  // ── 节点选中 ──
  const selectedNodeId = ref<string | undefined>()
  // 叠加的分析节点也在 nodeById 里：选中的节点不在基础图时，仍能从路径、推演结果里找到（同参考）。
  const selectedNode = computed(() => (selectedNodeId.value && nodeById.value.get(selectedNodeId.value)) || null)
  const detailCache = new Map<string, NetworkInstanceDetail>()
  const selectedDetail = useInstanceDetail(selectedNode, detailCache, releaseOf, refresh)

  // 同参考：实例详情失败也走顶部那条分析错误；重新加载详情时撤掉上一次的详情错误。
  watch(selectedDetail.error, (message) => {
    if (message) analysisError.value = { message, source: 'detail', retry: () => void selectedDetail.reload() }
    else if (analysisError.value?.source === 'detail') analysisError.value = null
  })

  /** 同参考：推演对象固定是画布当前选中的实例，换选节点就换对象。 */
  const impactInstance = computed(() => (selectedNode.value?.kind === 'instance' ? selectedNode.value : null))

  // 换成另一类实例后，原来选的字段不属于新类型就清掉（参考会留着一个无效字段）。
  watch(selectedDetail.detail, (detail) => {
    if (detail && impactProperty.value && !detail.object_type.properties.some((item) => item.name === impactProperty.value)) {
      impactProperty.value = undefined
    }
  })

  async function runImpact() {
    const instance = impactInstance.value
    const detail = selectedDetail.detail.value
    if (!instance || !detail) {
      analysisError.value = { message: '请先在画布中选择一个实例', source: 'analysis' }
      return
    }
    if (!impactProperty.value || !proposedValue.value.trim()) {
      analysisError.value = { message: '请选择拟议变更字段并输入新值', source: 'analysis' }
      return
    }
    const property = detail.object_type.properties.find((item) => item.name === impactProperty.value)
    const token = ++analysisSeq
    analysisLoading.value = true
    analysisError.value = null
    try {
      const result = await networkApi.analyzeImpact(instance.ontology_id, {
        instance_id: instance.entity_id,
        property: impactProperty.value,
        proposed_value: parseProposedValue(proposedValue.value, property?.type),
        direction: direction.value,
        max_depth: impactDepth.value,
        release_id: releaseOf(instance.ontology_id),
      })
      if (token !== analysisSeq) return
      impactResult.value = result
      pathResult.value = null
    } catch (cause) {
      if (token === analysisSeq) failAnalysis(cause, '影响推演失败')
    } finally {
      if (token === analysisSeq) analysisLoading.value = false
    }
  }

  // ── 搜索 ──
  /** 同参考：回车提交搜索，提交时清掉路径和推演结果。 */
  function submitSearch() {
    query.value = queryInput.value.trim()
    clearAnalysis()
  }

  /** 清空输入框并撤掉搜索条件，分析结果保留（同参考）。 */
  function clearSearch() {
    queryInput.value = ''
    query.value = ''
  }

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

  /** 节点详情里的「模拟影响」：切到推演，字段和拟变更值清空重填（同参考）。 */
  function startImpact() {
    mode.value = 'impact'
    impactProperty.value = undefined
    proposedValue.value = ''
  }

  /** 节点详情里点实例字段：切到推演并预填这个字段，已填的值保留（同参考）。 */
  function startImpactWithField(field: string) {
    mode.value = 'impact'
    impactProperty.value = field
  }

  onScopeDispose(() => {
    clearTimeout(graphTimer)
    overviewSeq += 1
    graphSeq += 1
    analysisSeq += 1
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
    queryInput,
    query,
    submitSearch,
    clearSearch,

    graph,
    graphLoading,
    graphError,
    loadGraph,
    refresh,
    displayGraph,
    nodeById,
    legend,

    mode,
    direction,
    analysisLoading,
    analysisError,
    dismissAnalysisError,
    clearAnalysis,
    allInstanceOptions,
    targetOptions,
    pathSourceId,
    pathTargetId,
    pathResult,
    pathIndex,
    setPathSource,
    setPathTarget,
    runPath,

    impactInstance,
    impactProperty,
    proposedValue,
    impactDepth,
    impactResult,
    runImpact,

    highlight,
    selectedNodeId,
    selectedNode,
    selectedDetail,

    canvas,
    focusNode,
    startPathFrom,
    startImpact,
    startImpactWithField,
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
