// 执行链拼装（参照 OpenOntology chainModel.ts）：把上游数据资产与治理环路组装成七列
// 数据采集 → 数据资产湖 → 字段映射 → 本体实例 → 哨兵引擎 → 审批裁决 → 动作执行
// 的节点与连线，推导「链路导读」与点选高亮的上下游，并算出只读画布的布局与视口。
// 全部是纯函数；上游数据缺失时对应列留空，不影响治理环路。

import type { AutonomyActionStat, MappingFieldBag } from '@/interfaces/ontology/model'
import {
  buildConditionSentence,
  findTriggerFiring,
  LEVEL_LABEL,
  SENTINEL_STATE_LABEL,
  sentinelState,
  type ActionDefLike,
  type FiringLike,
  type PendingLogLike,
  type SentinelLike,
} from './story-model'

export type ChainColumn = 0 | 1 | 2 | 3 | 4 | 5 | 6

export type ChainNodeKind = 'pipeline' | 'dataset' | 'mapping' | 'instanceHub' | 'instance' | 'sentinel' | 'pending' | 'action'

export type ChainTone = 'ok' | 'warn' | 'danger' | 'muted'

export interface ChainNode {
  id: string
  column: ChainColumn
  kind: ChainNodeKind
  title: string
  sub?: string
  /** 状态圆点：tone 定颜色，text 进提示与读屏。 */
  status?: { text: string; tone: ChainTone }
  /** 计数徽标：行数、字段数、命中数、自动执行次数等。 */
  count?: { value: number; label: string }
  /** 业务 ID：pending 为日志 ID，其余为实体自身 ID。 */
  refId?: string
}

export type ChainEdgeKind = 'flow' | 'hit' | 'auto'

export interface ChainEdge {
  id: string
  from: string
  to: string
  kind: ChainEdgeKind
}

export interface ChainGuide {
  id: string
  title: string
  sub: string
  nodeIds: string[]
  pendingLogId: string
}

export interface ChainMappingLike {
  id: string
  entityClass?: string | null
  curatedDatasetId?: string | null
  targetObjectTypeId?: string | null
  fieldMapping?: MappingFieldBag | null
}

export interface ChainLinkMappingLike {
  id: string
  srcDatasetId?: string | null
  tgtDatasetId?: string | null
  edgeDatasetId?: string | null
}

export interface ChainDatasetLike {
  id: string
  name?: string | null
  rowCount?: number | null
  /** 0~100 */
  qualityScore?: number | null
  producerPipelineId?: string | null
  /** 成品数据集审核状态；人工数据集为 null。 */
  reviewStatus?: 'approved' | 'pending_review' | 'rejected' | null
}

export interface ChainPipelineLike {
  id: string
  name?: string | null
  status?: string | null
  /** 最近一次运行的结果（success / failed），与发布状态 status 是两件事。 */
  last_run_status?: string | null
  engine?: string | null
  enabled?: boolean | null
}

export type ChainAutonomyLike = Pick<AutonomyActionStat, 'actionId' | 'level' | 'autoRuns'>

export interface BuildChainInput {
  pending: PendingLogLike[]
  firings: Array<FiringLike>
  sentinels: SentinelLike[]
  actions: ActionDefLike[]
  autonomy: ChainAutonomyLike[]
  mappings: ChainMappingLike[]
  /** 关系映射在字段映射列合成一个节点：逐条展开会把这一列拉得很长，画布缩到看不清。 */
  linkMappings?: ChainLinkMappingLike[]
  /** 已被本体映射引用的数据集（调用方预过滤）。 */
  datasets: ChainDatasetLike[]
  /** 产出上述数据集的管道（调用方预过滤）。 */
  pipelines: ChainPipelineLike[]
  /** 实例总数（对象实例 + 关系实例），未知为 null。 */
  instanceTotal: number | null
  targetLabel: (log: PendingLogLike) => string
  objectTypeName?: (objectTypeId: string) => string
}

export interface GovernanceChain {
  nodes: ChainNode[]
  edges: ChainEdge[]
  guides: ChainGuide[]
  /** 每列表头的计数。 */
  columnCounts: number[]
}

export const CHAIN_COLUMNS: ReadonlyArray<{ column: ChainColumn; name: string }> = [
  { column: 0, name: '数据采集' },
  { column: 1, name: '数据资产湖' },
  { column: 2, name: '字段映射' },
  { column: 3, name: '本体实例' },
  { column: 4, name: '哨兵引擎' },
  { column: 5, name: '审批裁决' },
  { column: 6, name: '动作执行' },
]

export const INSTANCE_HUB_ID = 'inst-hub'
export const LINK_MAPPINGS_ID = 'map:links'

const ENGINE_LABEL: Record<string, string> = { n8n: 'n8n 编排', python: 'Python 脚本' }

function visibleFieldCount(fieldMapping: MappingFieldBag | null | undefined): number {
  return Object.keys(fieldMapping ?? {}).filter((key) => !key.startsWith('__')).length
}

export function buildGovernanceChain(input: BuildChainInput): GovernanceChain {
  const datasetNames = new Map(input.datasets.map((item) => [item.id, item.name?.trim() || item.id]))
  const nodes: ChainNode[] = []
  const edges: ChainEdge[] = []
  const edgeKeys = new Set<string>()
  const addEdge = (from: string, to: string, kind: ChainEdgeKind) => {
    const key = `${from}->${to}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({ id: `e:${key}`, from, to, kind })
  }
  const typeName = input.objectTypeName ?? ((id: string) => id || '未知类型')
  const linkMappings = input.linkMappings ?? []

  // ① 数据采集
  const pipelineIds = new Set(input.pipelines.map((item) => item.id))
  for (const pipeline of input.pipelines) {
    const status: ChainNode['status'] = pipeline.enabled === false
      ? { text: '已停用', tone: 'muted' }
      : pipeline.last_run_status === 'failed' ? { text: '最近运行失败', tone: 'danger' } : undefined
    nodes.push({
      id: `pipe:${pipeline.id}`,
      column: 0,
      kind: 'pipeline',
      title: pipeline.name?.trim() || pipeline.id,
      sub: pipeline.engine ? ENGINE_LABEL[pipeline.engine] ?? pipeline.engine : undefined,
      status,
      refId: pipeline.id,
    })
  }

  // ② 数据资产湖
  const datasetIds = new Set(input.datasets.map((item) => item.id))
  for (const dataset of input.datasets) {
    const status: ChainNode['status'] = dataset.reviewStatus === 'pending_review'
      ? { text: '待审核', tone: 'warn' }
      : dataset.reviewStatus === 'rejected' ? { text: '已驳回', tone: 'danger' } : undefined
    nodes.push({
      id: `ds:${dataset.id}`,
      column: 1,
      kind: 'dataset',
      title: dataset.name?.trim() || dataset.id,
      sub: dataset.qualityScore != null ? `质量 ${Math.round(dataset.qualityScore)}%` : undefined,
      status,
      count: dataset.rowCount != null ? { value: dataset.rowCount, label: '行' } : undefined,
      refId: dataset.id,
    })
    if (dataset.producerPipelineId && pipelineIds.has(dataset.producerPipelineId)) {
      addEdge(`pipe:${dataset.producerPipelineId}`, `ds:${dataset.id}`, 'flow')
    }
  }

  // ③ 字段映射
  for (const mapping of input.mappings) {
    const bound = Boolean(mapping.targetObjectTypeId)
    nodes.push({
      id: `map:${mapping.id}`,
      column: 2,
      kind: 'mapping',
      title: bound ? typeName(mapping.targetObjectTypeId!) : mapping.entityClass?.trim() || '字段映射',
      sub: mapping.curatedDatasetId
        ? datasetNames.get(mapping.curatedDatasetId) ?? mapping.curatedDatasetId
        : '未指定数据集',
      count: { value: visibleFieldCount(mapping.fieldMapping), label: '字段' },
      refId: mapping.id,
    })
    if (mapping.curatedDatasetId && datasetIds.has(mapping.curatedDatasetId)) {
      addEdge(`ds:${mapping.curatedDatasetId}`, `map:${mapping.id}`, 'flow')
    }
  }
  if (linkMappings.length) {
    nodes.push({
      id: LINK_MAPPINGS_ID,
      column: 2,
      kind: 'mapping',
      title: '关系映射',
      count: { value: linkMappings.length, label: '条' },
    })
    for (const linkMapping of linkMappings) {
      for (const datasetId of [linkMapping.srcDatasetId, linkMapping.tgtDatasetId, linkMapping.edgeDatasetId]) {
        if (datasetId && datasetIds.has(datasetId)) addEdge(`ds:${datasetId}`, LINK_MAPPINGS_ID, 'flow')
      }
    }
  }

  // ④ 本体实例：聚合枢纽 + 待审批命中的热点实例
  nodes.push({
    id: INSTANCE_HUB_ID,
    column: 3,
    kind: 'instanceHub',
    title: '本体实例',
    count: input.instanceTotal != null ? { value: input.instanceTotal, label: '个' } : undefined,
  })
  for (const mapping of input.mappings) addEdge(`map:${mapping.id}`, INSTANCE_HUB_ID, 'flow')
  if (linkMappings.length) addEdge(LINK_MAPPINGS_ID, INSTANCE_HUB_ID, 'flow')

  const hotInstanceIds = new Set<string>()
  for (const log of input.pending) {
    if (!log.objectInstanceId || hotInstanceIds.has(log.objectInstanceId)) continue
    hotInstanceIds.add(log.objectInstanceId)
    nodes.push({
      id: `inst:${log.objectInstanceId}`,
      column: 3,
      kind: 'instance',
      title: input.targetLabel(log),
      sub: log.objectTypeId ? typeName(log.objectTypeId) : undefined,
      status: { text: '被哨兵命中，等待审批', tone: 'danger' },
      refId: log.objectInstanceId,
    })
    // 上游血缘：目标类型与映射绑定类型一致时精确连到该映射，否则退回聚合枢纽
    const source = input.mappings.find((mapping) => mapping.targetObjectTypeId && mapping.targetObjectTypeId === log.objectTypeId)
    addEdge(source ? `map:${source.id}` : INSTANCE_HUB_ID, `inst:${log.objectInstanceId}`, 'flow')
  }

  // ⑤ 哨兵引擎：哨兵监听全部实例，从枢纽接入
  const sentinelIds = new Set(input.sentinels.map((item) => item.id))
  const hitsBySentinel = new Map<string, number>()
  for (const firing of input.firings) {
    hitsBySentinel.set(firing.sentinelId, (hitsBySentinel.get(firing.sentinelId) ?? 0) + (firing.matchCount || 0))
  }
  for (const sentinel of input.sentinels) {
    const state = sentinelState(sentinel)
    nodes.push({
      id: `sen:${sentinel.id}`,
      column: 4,
      kind: 'sentinel',
      title: (sentinel.displayName || sentinel.name || sentinel.id).trim(),
      sub: buildConditionSentence(sentinel),
      status: { text: SENTINEL_STATE_LABEL[state], tone: state === 'online' ? 'ok' : state === 'muted' ? 'warn' : 'muted' },
      count: { value: hitsBySentinel.get(sentinel.id) ?? 0, label: '近期命中' },
      refId: sentinel.id,
    })
    addEdge(INSTANCE_HUB_ID, `sen:${sentinel.id}`, 'flow')
  }

  // ⑦ 动作执行
  const actionIds = new Set(input.actions.map((item) => item.id))
  for (const action of input.actions) {
    const stat = input.autonomy.find((item) => item.actionId === action.id)
    nodes.push({
      id: `act:${action.id}`,
      column: 6,
      kind: 'action',
      title: (action.displayName || action.name || action.id).trim(),
      sub: stat ? `${stat.level} ${LEVEL_LABEL[stat.level]}` : undefined,
      status: stat?.level === 'L2' ? { text: '自动执行', tone: 'ok' } : undefined,
      count: stat ? { value: stat.autoRuns.total, label: '自动执行' } : undefined,
      refId: action.id,
    })
  }

  // ⑥ 审批裁决
  const guides: ChainGuide[] = []
  for (const log of input.pending) {
    const firing = findTriggerFiring(log, input.firings)
    const sourceSentinelId = log.triggerSource?.startsWith('sentinel:') ? log.triggerSource.slice('sentinel:'.length) : null
    const sentinel = input.sentinels.find((item) => item.id === (firing?.sentinelId ?? sourceSentinelId))
      ?? (log.triggerSource === 'manual' ? undefined : input.sentinels.find((item) => (item.actionIds ?? []).includes(log.actionId)))
    const nodeId = `pend:${log.id}`
    const target = log.objectInstanceId ? input.targetLabel(log) : undefined
    nodes.push({
      id: nodeId,
      column: 5,
      kind: 'pending',
      title: (log.actionName || log.actionId).trim(),
      sub: target,
      status: { text: '待裁决', tone: 'warn' },
      refId: log.id,
    })

    const guideNodeIds = [nodeId]
    if (log.objectInstanceId) {
      guideNodeIds.unshift(`inst:${log.objectInstanceId}`)
      addEdge(`inst:${log.objectInstanceId}`, nodeId, firing ? 'hit' : 'flow')
    }
    if (sentinel && sentinelIds.has(sentinel.id)) {
      addEdge(`sen:${sentinel.id}`, nodeId, 'hit')
      guideNodeIds.splice(guideNodeIds.length - 1, 0, `sen:${sentinel.id}`)
    }
    if (actionIds.has(log.actionId)) {
      addEdge(nodeId, `act:${log.actionId}`, 'flow')
      guideNodeIds.push(`act:${log.actionId}`)
    }
    guides.push({
      id: `guide:${log.id}`,
      title: `${target ?? (log.actionName || log.actionId)} · 停在审批`,
      sub: sentinel
        ? `哨兵「${(sentinel.displayName || sentinel.name || '').trim()}」命中后等待人工裁决`
        : log.triggerSource === 'manual' ? '人工发起，等待裁决' : '等待人工裁决',
      nodeIds: guideNodeIds,
      pendingLogId: log.id,
    })
  }

  // 哨兵 → 动作 的自治直连：该动作当前没有待审批时，链路经哨兵直通动作
  for (const sentinel of input.sentinels) {
    for (const actionId of sentinel.actionIds ?? []) {
      if (!actionIds.has(actionId)) continue
      if (!input.pending.some((log) => log.actionId === actionId)) addEdge(`sen:${sentinel.id}`, `act:${actionId}`, 'auto')
    }
  }

  // 表头计数与卡片一一对应：关系映射合成一张卡，数量另有徽标
  const columnCounts = [
    input.pipelines.length,
    input.datasets.length,
    input.mappings.length + (linkMappings.length ? 1 : 0),
    input.instanceTotal ?? 0,
    input.sentinels.length,
    input.pending.length,
    input.actions.length,
  ]
  return { nodes, edges, guides, columnCounts }
}

/**
 * 点选高亮：从某节点出发的整条上下游（含自身），双向 BFS。
 * blockedIds（实例聚合枢纽）作为终点，不穿过它继续扩展，否则全图连成一片，高亮失去意义。
 */
export function collectChainNeighborhood(nodeId: string, edges: ChainEdge[], blockedIds?: ReadonlySet<string>): Set<string> {
  const neighbors = new Map<string, string[]>()
  const link = (from: string, to: string) => {
    const list = neighbors.get(from)
    if (list) list.push(to)
    else neighbors.set(from, [to])
  }
  for (const edge of edges) {
    link(edge.from, edge.to)
    link(edge.to, edge.from)
  }
  const seen = new Set<string>([nodeId])
  const queue = [nodeId]
  while (queue.length) {
    const current = queue.shift()!
    if (current !== nodeId && blockedIds?.has(current)) continue
    for (const next of neighbors.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next)
        queue.push(next)
      }
    }
  }
  return seen
}

/* ═══ 布局与视口 ═══ */

export const CHAIN_NODE_WIDTH = 196
export const CHAIN_NODE_HEIGHT = 52
const NODE_GAP = 14
const COLUMN_STEP = 232
const HEADER_HEIGHT = 40

export interface ChainLayout {
  positions: Map<string, { x: number; y: number }>
  headers: Array<{ column: ChainColumn; x: number; y: number }>
  bbox: { width: number; height: number }
}

/** 七列固定布局：列内按出现顺序排列，矮列相对最高列竖向居中。 */
export function layoutChain(nodes: ChainNode[]): ChainLayout {
  const byColumn = new Map<number, ChainNode[]>()
  for (const node of nodes) {
    const list = byColumn.get(node.column)
    if (list) list.push(node)
    else byColumn.set(node.column, [node])
  }
  const step = CHAIN_NODE_HEIGHT + NODE_GAP
  const maxCount = Math.max(1, ...[...byColumn.values()].map((list) => list.length))
  const positions = new Map<string, { x: number; y: number }>()
  for (const [column, list] of byColumn) {
    const offset = ((maxCount - list.length) * step) / 2
    list.forEach((node, index) => {
      positions.set(node.id, { x: column * COLUMN_STEP, y: HEADER_HEIGHT + offset + index * step })
    })
  }
  return {
    positions,
    headers: CHAIN_COLUMNS.map((item) => ({ column: item.column, x: item.column * COLUMN_STEP, y: 0 })),
    bbox: {
      width: (CHAIN_COLUMNS.length - 1) * COLUMN_STEP + CHAIN_NODE_WIDTH,
      height: HEADER_HEIGHT + maxCount * step - NODE_GAP,
    },
  }
}

export interface ChainViewport {
  x: number
  y: number
  zoom: number
  /** 画布容器高度：随缩放后的内容走，内容多少就展示多少。 */
  height: number
}

/**
 * 按容器宽度贴合、封顶 1×、顶部对齐；高度跟着缩放后的内容走，整图始终完整可见。
 * 容器窄到 minZoom 也放不下时不再缩，水平方向靠拖拽平移查看。
 */
export function fitChainViewport(
  bbox: { width: number; height: number },
  containerWidth: number,
  options: { padding?: number; minZoom?: number; maxZoom?: number } = {},
): ChainViewport {
  const padding = options.padding ?? 16
  const minZoom = options.minZoom ?? 0.45
  const maxZoom = options.maxZoom ?? 1
  if (containerWidth <= 0 || bbox.width <= 0) {
    return { x: padding, y: padding, zoom: maxZoom, height: bbox.height * maxZoom + padding * 2 }
  }
  const zoom = Math.min(maxZoom, Math.max(minZoom, (containerWidth - padding * 2) / bbox.width))
  return {
    x: Math.max(padding, (containerWidth - bbox.width * zoom) / 2),
    y: padding,
    zoom,
    height: Math.ceil(bbox.height * zoom + padding * 2),
  }
}
