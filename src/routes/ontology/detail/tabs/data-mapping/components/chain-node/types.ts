// 链路全景的节点 / 边数据。必须是 type 别名（要满足 Record<string, unknown>）才能当 xyflow 数据。
import type { ChainNodeKind } from '../../mapping-model'

export type { ChainNodeKind }

export type ChainTone = 'success' | 'info' | 'warning' | 'error' | 'muted'

export type ChainNodeData = {
  kind: ChainNodeKind
  title: string
  sub: string
  badge: string | null
  tone: ChainTone
  highlighted: boolean
  dimmed: boolean
}

export type ChainEdgeData = {
  highlighted: boolean
  dimmed: boolean
}
