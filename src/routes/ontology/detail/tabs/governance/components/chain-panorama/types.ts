import type { ChainEdgeKind, ChainNode } from '../../chain-model'

// xyflow 要求节点/边数据满足 Record<string, unknown>，必须用 type 别名，不能是 interface。

export type ChainFlowNodeData = {
  node: ChainNode
  highlighted: boolean
  dimmed: boolean
}

export type ChainHeaderData = {
  label: string
  count: number
}

export type ChainFlowEdgeData = {
  kind: ChainEdgeKind
  highlighted: boolean
  dimmed: boolean
}
