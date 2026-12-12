// 数据生产线流程条的节点：数据流水线 → 数据任务池 → 数据资产湖 → 本体数据映射 → 本体网络图谱。
// 资产湖页和任务池页顶部共用；节点有没有页面集中写在这里，新页面接上时只改 route。

export type FlowNodeKey = 'pipelines' | 'tasks' | 'lake' | 'mapping' | 'network'

export interface FlowNodeDefinition {
  key: FlowNodeKey
  label: string
  /** lucide 图标。 */
  icon: string
  /** 能跳转的页面；没有页面时为 null，节点按「即将开放」显示。 */
  route: string | null
}

export const FLOW_NODES: readonly FlowNodeDefinition[] = [
  { key: 'pipelines', label: '数据流水线', icon: 'i-lucide-git-branch', route: '/data/pipelines' },
  { key: 'tasks', label: '数据任务池', icon: 'i-lucide-list-checks', route: '/data/pipelines/sync-tasks' },
  { key: 'lake', label: '数据资产湖', icon: 'i-lucide-database', route: '/data/structured' },
  { key: 'mapping', label: '本体数据映射', icon: 'i-lucide-boxes', route: null },
  { key: 'network', label: '本体网络图谱', icon: 'i-lucide-network', route: '/ontology/ontologies' },
]

export type FlowNodeState = 'current' | 'link' | 'unavailable'

export interface FlowNodeView extends FlowNodeDefinition {
  state: FlowNodeState
  /** 不可用原因，用作提示和读屏文案。 */
  reason: string
}

/** 按当前页给每个节点定状态：当前页高亮，没有页面的节点不可点。 */
export function resolveFlowNodes(current: FlowNodeKey): FlowNodeView[] {
  return FLOW_NODES.map((node) => {
    if (node.key === current) return { ...node, state: 'current', reason: '' }
    if (!node.route) return { ...node, state: 'unavailable', reason: `${node.label}暂未开放` }
    return { ...node, state: 'link', reason: '' }
  })
}
