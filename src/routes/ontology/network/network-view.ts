/** 本体网络页的数据整形：选择器选项、分析高亮、推演分组、拟变更值解析。纯函数，便于单测。 */
import type { NetworkDirection } from '@/interfaces/ontology/api'
import type {
  NetworkGraphNode,
  NetworkImpactResult,
  NetworkOntologySection,
  NetworkPathResult,
  PropertyType,
} from '@/interfaces/ontology/model'
import type { NetworkCanvasHighlight } from './network-graph-option'

export type NetworkMode = 'browse' | 'path' | 'impact'

/** 路径 / 推演的关系方向（文案同参考）。 */
export const DIRECTION_OPTIONS: { label: string; value: NetworkDirection }[] = [
  { label: '双向关系', value: 'both' },
  { label: '仅正向', value: 'outgoing' },
  { label: '仅反向', value: 'incoming' },
]

/** 推演的传播深度：1–4 跳。 */
export const IMPACT_DEPTH_OPTIONS: { label: string; value: number }[] = [1, 2, 3, 4].map((value) => ({ label: `${value} 跳`, value }))

/** 首屏默认勾选上限：本体多时只取前几个，避免首屏过载。 */
export const DEFAULT_SELECTED_MAX = 8

/** 未发布的本体没有运行数据，不能加入网络。 */
export function isSelectable(section: Pick<NetworkOntologySection, 'published'>): boolean {
  return section.published
}

/** 首屏默认勾选：可选本体里的前 DEFAULT_SELECTED_MAX 个。 */
export function defaultSelection(overview: NetworkOntologySection[]): number[] {
  return overview.filter(isSelectable).slice(0, DEFAULT_SELECTED_MAX).map((item) => item.id)
}

/** 按总览顺序排列已选 id（剔除已不存在或不可选的），保证请求与配色顺序稳定。 */
export function orderSelection(overview: NetworkOntologySection[], selected: number[]): number[] {
  const set = new Set(selected)
  return overview.filter((item) => set.has(item.id) && isSelectable(item)).map((item) => item.id)
}

export interface InstanceOption {
  label: string
  value: string
  ontologyId: number
}

/** 实例选择器选项（同参考）：显示「[本体] 类型 · 名称」，按实例名称排序。 */
export function instanceOptions(nodes: NetworkGraphNode[], ontologyId?: number): InstanceOption[] {
  return nodes
    .filter((node) => node.kind === 'instance' && (!ontologyId || node.ontology_id === ontologyId))
    .sort((a, b) => a.label.localeCompare(b.label, 'zh-CN') || a.id.localeCompare(b.id))
    .map((node) => ({ label: impactTargetText(node), value: node.id, ontologyId: node.ontology_id }))
}

/**
 * 分析结果的画布高亮（同参考）：和当前模式无关，结果一直叠加，直到清除或运行另一种分析。
 * 路径与推演结果同一时刻只有一个。
 */
export function buildHighlight(
  pathResult: NetworkPathResult | null,
  pathIndex: number,
  impactResult: NetworkImpactResult | null,
): NetworkCanvasHighlight {
  if (pathResult) {
    const path = pathResult.paths[pathIndex]
    if (!path) return {}
    return { pathNodeIds: new Set(path.node_ids), pathEdgeIds: new Set(path.edge_ids) }
  }
  if (impactResult) {
    const changed = impactResult.impacts.find((item) => item.classification === 'changed')
    return {
      changeNodeId: changed?.node_id,
      directImpactIds: new Set(impactResult.impacts.filter((item) => item.classification === 'direct').map((item) => item.node_id)),
      indirectImpactIds: new Set(impactResult.impacts.filter((item) => item.classification === 'indirect').map((item) => item.node_id)),
    }
  }
  return {}
}

/** 推演对象的只读展示（同参考）：「[本体] 类型 · 名称」。 */
export function impactTargetText(node: Pick<NetworkGraphNode, 'label' | 'ontology_name' | 'object_type_label'>): string {
  const prefix = node.ontology_name ? `[${node.ontology_name}] ` : ''
  return `${prefix}${[node.object_type_label, node.label].filter(Boolean).join(' · ')}`
}

/** 某条路径途经的节点名称（结果节点里查不到时退回 id）。 */
export function pathLabels(result: NetworkPathResult, pathIndex: number): string[] {
  const labels = new Map(result.nodes.map((node) => [node.id, node.label]))
  return (result.paths[pathIndex]?.node_ids ?? []).map((id) => labels.get(id) ?? id)
}

export type ImpactItem = NetworkImpactResult['impacts'][number]
export type ImpactClass = ImpactItem['classification']

export const IMPACT_CLASSES: { key: ImpactClass; label: string }[] = [
  { key: 'changed', label: '变更' },
  { key: 'direct', label: '直接影响' },
  { key: 'indirect', label: '间接影响' },
]

/** 推演结果按变更 / 直接 / 间接分组，组内按跳数、名称排序；空组不返回。 */
export function groupImpacts(result: NetworkImpactResult): { key: ImpactClass; label: string; items: ImpactItem[] }[] {
  return IMPACT_CLASSES
    .map((group) => ({
      ...group,
      items: result.impacts
        .filter((item) => item.classification === group.key)
        .sort((a, b) => a.depth - b.depth || a.label.localeCompare(b.label, 'zh-CN')),
    }))
    .filter((group) => group.items.length > 0)
}

/** 字段值展示（同参考）：对象转 JSON，null / undefined 显示「空值」。 */
export function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) return '空值'
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/** 拟变更值按属性类型解析：数字、布尔转成对应类型，解析不了的原样当字符串提交。 */
export function parseProposedValue(raw: string, type?: PropertyType | string): unknown {
  const value = raw.trim()
  if (value === 'null') return null
  if (type === 'number') {
    const parsed = Number(value)
    return value !== '' && Number.isFinite(parsed) ? parsed : value
  }
  if (type === 'boolean') {
    if (value === 'true' || value === '是') return true
    if (value === 'false' || value === '否') return false
  }
  return value
}

/** 实例详情字段：先属性后派生值，名称用对象类型里的显示名。 */
export function detailFields(detail: {
  object_type: { properties: Array<{ name: string; display_name?: string }> }
  properties: Record<string, unknown>
  computed: Record<string, unknown>
}): { name: string; label: string; value: string }[] {
  const labels = new Map(detail.object_type.properties.map((item) => [item.name, item.display_name || item.name]))
  return [...Object.entries(detail.properties), ...Object.entries(detail.computed)]
    .map(([name, value]) => ({ name, label: labels.get(name) ?? name, value: stringifyValue(value) }))
}
