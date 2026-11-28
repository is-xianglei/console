import type { VersionNode } from '@/interfaces/ontology/model'

// 版本树的纯整形逻辑：总览的「版本演化」图和历史版本弹窗的缩进树共用同一套阶段判定与配色，
// 两处看到的同一个版本永远是同一种颜色、同一个说法。

/** 列表里的阶段：决定状态文字和行上能做的操作。merged = 已晋级成发布版的草稿分支。 */
export type VersionStage = 'current' | 'release' | 'draft' | 'trial' | 'merged'

/** 着色只分四组：还在流转的（当前发布 / 草稿 / 试跑）各一色，已经退场的统一灰掉。 */
export type VersionTone = 'release' | 'draft' | 'trial' | 'superseded'

export const VERSION_TONES: ReadonlyArray<{ tone: VersionTone; label: string }> = [
  { tone: 'release', label: '当前发布' },
  { tone: 'draft', label: '草稿' },
  { tone: 'trial', label: '试跑' },
  { tone: 'superseded', label: '已归档' },
]

/** 只引用主题令牌，亮/暗主题自动跟随。 */
export const VERSION_TONE_COLOR: Record<VersionTone, string> = {
  release: 'var(--ui-primary)',
  draft: 'var(--status-info)',
  trial: 'var(--status-warning)',
  superseded: 'var(--text-dim)',
}

const STAGE_TONE: Record<VersionStage, VersionTone> = {
  current: 'release',
  release: 'superseded',
  draft: 'draft',
  trial: 'trial',
  merged: 'superseded',
}

export function versionStage(node: VersionNode, currentReleaseId: string | null): VersionStage {
  if (node.id === currentReleaseId) return 'current'
  if (node.node_kind === 'release') return 'release'
  if (node.lifecycle_status === 'superseded') return 'merged'
  if (node.lifecycle_status === 'trial_ready') return 'trial'
  return 'draft'
}

export function stageTone(stage: VersionStage): VersionTone {
  return STAGE_TONE[stage]
}

/** 状态文字。已晋级的分支直接说出它成了哪个发布版，比「已发布的分支」少一次反查。 */
export function versionStageLabel(stage: VersionStage, promotedTo?: string | null): string {
  switch (stage) {
    case 'current':
      return '当前发布'
    case 'release':
      return '已归档'
    case 'draft':
      return '草稿'
    case 'trial':
      return '试跑'
    case 'merged':
      return promotedTo ? `已发布为 ${promotedTo}` : '已归档'
  }
}

/** 草稿分支 id → 它晋级成的发布版号。 */
export function promotedTargets(versions: readonly VersionNode[]): Map<string, string> {
  const targets = new Map<string, string>()
  for (const node of versions) {
    if (node.node_kind === 'release' && node.promoted_from_id) targets.set(node.promoted_from_id, node.version_number)
  }
  return targets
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
export function buildVersionForest(versions: readonly VersionNode[], currentReleaseId: string | null): VersionTreeItem[] {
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
  source: string
  target: string
  /** main = 发布版之间的主干；branch = 派生出草稿；merge = 草稿晋级成发布版。 */
  kind: VersionEdgeKind
}

export function versionGraphEdges(versions: readonly VersionNode[]): VersionGraphEdge[] {
  const byId = new Map(versions.map((node) => [node.id, node]))
  const edges: VersionGraphEdge[] = []
  const seen = new Set<string>()
  const push = (source: string, target: string, kind: VersionEdgeKind) => {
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
  id: string
  node: VersionNode
  stage: VersionStage
  tone: VersionTone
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
  currentReleaseId: string | null,
  options: VersionLaneOptions = {},
): VersionLaneLayout {
  const { colGap = 88, laneGap = 54 } = options
  const sorted = [...versions].sort(compareVersions)
  const laneById = new Map<string, number>()
  const siblingCount = new Map<string, number>()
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
    return { id: node.id, node, stage, tone: stageTone(stage), col, lane, position: { x: col * colGap, y: lane === 0 ? 0 : -lane * laneGap } }
  })
  return { nodes, edges: versionGraphEdges(sorted) }
}

/** 播放时逐个版本出现，每一步配一句话说清这个版本是怎么来的。 */
export function versionStepText(item: VersionLaneNode, byId: ReadonlyMap<string, VersionNode>): string {
  const { node, stage } = item
  const current = stage === 'current' ? '（当前发布）' : ''
  if (node.node_kind === 'release') {
    const promoted = node.promoted_from_id ? byId.get(node.promoted_from_id)?.version_number : undefined
    return promoted ? `${promoted} 通过试跑，发布为 ${node.version_number}${current}` : `${node.version_number} 建立发布基线${current}`
  }
  if (stage === 'trial') return `${node.version_number} 完成试跑，等待发布`
  const parent = node.parent_version_id ? byId.get(node.parent_version_id)?.version_number : undefined
  return parent ? `${node.version_number} 从 ${parent} 派生` : `${node.version_number} 新建草稿`
}
