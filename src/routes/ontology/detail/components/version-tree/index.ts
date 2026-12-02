import type { VersionNode } from '@/interfaces/ontology/model'

// 版本树的纯整形逻辑。阶段分档照参考项目按场景分两套，互不影响：
// - 历史版本弹窗（版本行状态字、图例、弹窗里的演化图）：五档，照参考 VersionsTab 的 stageOf / STAGE_META；
// - 总览「版本演化」卡片：三档，照参考 VersionEvolutionCard 的 stageOf，所有发布版同色。

/** 历史版本弹窗的五档。merged = 已晋级成发布版的草稿分支（参考叫 archived，文案「已发布的分支」）。 */
export type VersionStage = 'current' | 'release' | 'draft' | 'trial' | 'merged'

/** 图例顺序与文案照参考 VersionsTab 的版本状态图例。 */
export const VERSION_STAGES: readonly VersionStage[] = ['current', 'release', 'draft', 'trial', 'merged']

export const VERSION_STAGE_LABEL: Record<VersionStage, string> = {
  current: '当前发布',
  release: '历史发布',
  draft: '草稿态',
  trial: '试跑态',
  merged: '已发布的分支',
}

/** 只引用主题令牌，亮/暗主题自动跟随。 */
export const VERSION_STAGE_COLOR: Record<VersionStage, string> = {
  current: 'var(--ui-primary)',
  release: 'var(--text-dim)',
  draft: 'var(--status-info)',
  trial: 'var(--status-warning)',
  merged: 'var(--status-think)',
}

export function versionStage(node: VersionNode, currentReleaseId: number | null): VersionStage {
  if (node.id === currentReleaseId) return 'current'
  if (node.node_kind === 'release') return 'release'
  if (node.lifecycle_status === 'superseded') return 'merged'
  if (node.lifecycle_status === 'trial_ready') return 'trial'
  return 'draft'
}

/** 已发布的分支：状态字统一叫「已发布的分支」，晋升成哪个发布版收进悬停提示（照参考 promotedTooltip）。 */
export function promotedTooltip(stage: VersionStage, promotedTo?: string | null): string | null {
  return stage === 'merged' && promotedTo ? `该分支已完成隔离试跑并晋升为正式发布 ${promotedTo}` : null
}

/** 总览版本演化的三档：发布版不分当前与历史，superseded 的草稿算试跑态。 */
export type EvolutionStage = 'draft' | 'trial' | 'release'

export function evolutionStage(node: VersionNode): EvolutionStage {
  if (node.node_kind === 'release') return 'release'
  if (node.lifecycle_status === 'trial_ready' || node.lifecycle_status === 'superseded') return 'trial'
  return 'draft'
}

/** 节点提示与状态栏里的阶段名。 */
export const EVOLUTION_STAGE_LABEL: Record<EvolutionStage, string> = {
  draft: '草稿态',
  trial: '试跑态',
  release: '发布态',
}

/** 总览卡片的图例：草稿 / 试跑 / 发布。 */
export const EVOLUTION_LEGEND: ReadonlyArray<{ stage: EvolutionStage; label: string }> = [
  { stage: 'draft', label: '草稿' },
  { stage: 'trial', label: '试跑' },
  { stage: 'release', label: '发布' },
]

/** 草稿分支 id → 它晋级成的发布版号。 */
export function promotedTargets(versions: readonly VersionNode[]): Map<number, string> {
  const targets = new Map<number, string>()
  for (const node of versions) {
    if (node.node_kind === 'release' && node.promoted_from_id) targets.set(node.promoted_from_id, node.version_number)
  }
  return targets
}

/**
 * 从历史发布恢复出来的草稿：父版本是发布版，验证基线（base_release_id）却不是它（照参考 VersionsTab 的 recoveryFromVersion）。
 * 返回父发布版号；不是恢复草稿时返回 null。
 */
export function recoverySourceVersion(node: VersionNode, byId: ReadonlyMap<number, VersionNode>): string | null {
  if (node.node_kind !== 'draft' || !node.parent_version_id || !node.base_release_id) return null
  const parent = byId.get(node.parent_version_id)
  if (!parent || parent.node_kind !== 'release' || node.base_release_id === parent.id) return null
  return parent.version_number
}

function createdAtOf(node: VersionNode): number {
  const value = Date.parse(node.created_at || node.published_at || '')
  return Number.isFinite(value) ? value : 0
}

/** 按创建时间升序；同一时刻按版本号自然序，保证结果稳定。 */
export function compareVersions(left: VersionNode, right: VersionNode): number {
  return createdAtOf(left) - createdAtOf(right)
    || left.version_number.localeCompare(right.version_number, undefined, { numeric: true })
}

export interface VersionTreeItem {
  node: VersionNode
  stage: VersionStage
  children: VersionTreeItem[]
}

/**
 * 弹窗里的缩进树：发布版永远在第一列主干（即使它也有 parent），
 * 草稿/试跑分支挂在 parent 下面，用层级直接表达「谁由谁派生」。
 * parent 缺失（已删除或从未发布的首个草稿）的节点也提到主干上，不会丢。
 */
export function buildVersionForest(versions: readonly VersionNode[], currentReleaseId: number | null): VersionTreeItem[] {
  const sorted = [...versions].sort(compareVersions)
  const known = new Set(sorted.map((node) => node.id))
  const items = new Map(sorted.map((node) => [node.id, { node, stage: versionStage(node, currentReleaseId), children: [] as VersionTreeItem[] }]))
  const roots: VersionTreeItem[] = []
  for (const node of sorted) {
    const item = items.get(node.id)!
    const parentId = node.node_kind === 'release' ? null : node.parent_version_id
    if (parentId && known.has(parentId) && parentId !== node.id) items.get(parentId)!.children.push(item)
    else roots.push(item)
  }
  return roots
}

export type VersionEdgeKind = 'main' | 'branch' | 'merge'

export interface VersionGraphEdge {
  id: string
  /** 版本 ID。 */
  source: number
  target: number
  /** main = 发布版之间的主干；branch = 派生出草稿；merge = 草稿晋级成发布版。 */
  kind: VersionEdgeKind
}

export function versionGraphEdges(versions: readonly VersionNode[]): VersionGraphEdge[] {
  const byId = new Map(versions.map((node) => [node.id, node]))
  const edges: VersionGraphEdge[] = []
  const seen = new Set<string>()
  const push = (source: number, target: number, kind: VersionEdgeKind) => {
    const key = `${source}->${target}`
    if (source === target || seen.has(key)) return
    seen.add(key)
    edges.push({ id: `${kind}:${key}`, source, target, kind })
  }
  for (const node of [...versions].sort(compareVersions)) {
    const parent = node.parent_version_id ? byId.get(node.parent_version_id) : undefined
    if (parent) push(parent.id, node.id, parent.node_kind === 'release' && node.node_kind === 'release' ? 'main' : 'branch')
    if (node.promoted_from_id && byId.has(node.promoted_from_id)) push(node.promoted_from_id, node.id, 'merge')
  }
  return edges
}

export interface VersionLaneNode {
  /** 版本 ID；交给 cytoscape 时再转成字符串。 */
  id: number
  node: VersionNode
  /** 历史版本弹窗的五档 */
  stage: VersionStage
  /** 总览版本演化的三档 */
  evolution: EvolutionStage
  /** 时间列：每个版本独占一列，按创建时间从左往右。 */
  col: number
  /** 泳道：发布版在 0 号主干，分支在上（正）下（负）交替展开。 */
  lane: number
  /** 圆心坐标，直接喂给 cytoscape 的 position。 */
  position: { x: number; y: number }
}

export interface VersionLaneLayout {
  nodes: VersionLaneNode[]
  edges: VersionGraphEdge[]
}

export interface VersionLaneOptions {
  colGap?: number
  laneGap?: number
}

/**
 * 版本演化图的泳道排版：发布版排成一条水平主干，草稿从父版本往上下两侧交替分出，
 * 分支上再派生的继续往外一道。每个版本独占一列，所以同一泳道上的节点不会叠在一起。
 */
export function layoutVersionLanes(
  versions: readonly VersionNode[],
  currentReleaseId: number | null,
  options: VersionLaneOptions = {},
): VersionLaneLayout {
  const { colGap = 88, laneGap = 54 } = options
  const sorted = [...versions].sort(compareVersions)
  const laneById = new Map<number, number>()
  const siblingCount = new Map<number | '__root__', number>()
  const nodes = sorted.map((node, col): VersionLaneNode => {
    let lane = 0
    if (node.node_kind !== 'release') {
      const parentLane = node.parent_version_id ? laneById.get(node.parent_version_id) : undefined
      if (parentLane) {
        lane = parentLane + Math.sign(parentLane)
      } else {
        const key = node.parent_version_id ?? '__root__'
        const index = siblingCount.get(key) ?? 0
        siblingCount.set(key, index + 1)
        const distance = Math.floor(index / 2) + 1
        lane = index % 2 === 0 ? distance : -distance
      }
    }
    laneById.set(node.id, lane)
    const stage = versionStage(node, currentReleaseId)
    // 0 写成 +0：y = -0 在快照里和 0 不相等
    return { id: node.id, node, stage, evolution: evolutionStage(node), col, lane, position: { x: col * colGap, y: lane === 0 ? 0 : -lane * laneGap } }
  })
  return { nodes, edges: versionGraphEdges(sorted) }
}

/** 播放时逐个版本出现，每一步配一句话说清这个版本是怎么来的。只用于总览，阶段按三档判定，文案照参考 VersionEvolutionCard 的 steps。 */
export function versionStepText(item: VersionLaneNode, byId: ReadonlyMap<number, VersionNode>): string {
  const { node, stage, evolution } = item
  const current = stage === 'current' ? '（当前运行版本）' : ''
  if (node.node_kind === 'release') {
    const promoted = node.promoted_from_id ? byId.get(node.promoted_from_id)?.version_number : undefined
    return promoted
      ? `${promoted} 完成验证并晋级，发布 ${node.version_number}${current}`
      : `${node.version_number} 建立稳定发布基线${current}`
  }
  if (evolution === 'trial') return `${node.version_number} 已完成隔离试跑，等待发布决策`
  const parent = node.parent_version_id ? byId.get(node.parent_version_id)?.version_number : undefined
  return `${node.version_number}${parent ? ` 从 ${parent}` : ''} 派生，进入草稿态`
}
