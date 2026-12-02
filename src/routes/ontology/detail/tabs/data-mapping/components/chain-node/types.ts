// 链路全景的节点 / 边数据。必须是 type 别名（要满足 Record<string, unknown>）才能当 xyflow 数据。
import type { ChainNodeKind, StatusColor } from '../../mapping-model'

export type { ChainNodeKind }

/** 节点徽标的颜色，与清单状态徽标同一套。 */
export type ChainTone = StatusColor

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

export type ChainHeaderData = {
  label: string
  count: number
}
