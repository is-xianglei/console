/** 本体网络页的数据整形：选择器选项、分析高亮、推演分组、拟变更值解析。纯函数，便于单测。 */
import type {
  NetworkGraphNode,
  NetworkImpactResult,
  NetworkOntologySection,
  NetworkPathResult,
  PropertyType,
} from '@/interfaces/ontology/model'
import type { NetworkCanvasHighlight } from './network-graph-option'

export type NetworkMode = 'browse' | 'path' | 'impact'

/** 首屏默认勾选上限：本体多时只取前几个，避免首屏过载。 */
export const DEFAULT_SELECTED_MAX = 8

/** 未发布的本体没有运行数据，不能加入网络。 */
export function isSelectable(section: Pick<NetworkOntologySection, 'published'>): boolean {
  return section.published
}

/** 首屏默认勾选：可选本体里的前 DEFAULT_SELECTED_MAX 个。 */
export function defaultSelection(overview: NetworkOntologySection[]): string[] {
  return overview.filter(isSelectable).slice(0, DEFAULT_SELECTED_MAX).map((item) => item.id)
}

/** 按总览顺序排列已选 id（剔除已不存在或不可选的），保证请求与配色顺序稳定。 */
export function orderSelection(overview: NetworkOntologySection[], selected: string[]): string[] {
  const set = new Set(selected)
  return overview.filter((item) => set.has(item.id) && isSelectable(item)).map((item) => item.id)
}

export interface InstanceOption {
  label: string
  value: string
  description: string
  ontologyId: string
}

/** 实例选择器选项：按名称排序，描述里带本体与类型，便于同名实例区分。 */
export function instanceOptions(nodes: NetworkGraphNode[], ontologyId?: string): InstanceOption[] {
  return nodes
    .filter((node) => node.kind === 'instance' && (!ontologyId || node.ontologyId === ontologyId))
    .map((node) => ({
      label: node.label,
      value: node.id,
      description: [node.ontologyName, node.objectTypeLabel].filter(Boolean).join(' · '),
      ontologyId: node.ontologyId,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'zh-CN') || a.value.localeCompare(b.value))
}

/** 当前模式下的画布高亮：只展示当前模式的结果，切回浏览即恢复常态。 */
export function buildHighlight(
  mode: NetworkMode,
  pathResult: NetworkPathResult | null,
  pathIndex: number,
  impactResult: NetworkImpactResult | null,
): NetworkCanvasHighlight {
  if (mode === 'path' && pathResult) {
    const path = pathResult.paths[pathIndex]
    if (!path) return {}
    return { pathNodeIds: new Set(path.nodeIds), pathEdgeIds: new Set(path.edgeIds) }
  }
  if (mode === 'impact' && impactResult) {
    const changed = impactResult.impacts.find((item) => item.classification === 'changed')
    return {
      changeNodeId: changed?.nodeId,
      directImpactIds: new Set(impactResult.impacts.filter((item) => item.classification === 'direct').map((item) => item.nodeId)),
      indirectImpactIds: new Set(impactResult.impacts.filter((item) => item.classification === 'indirect').map((item) => item.nodeId)),
      impactEdgeIds: new Set(impactResult.edges.map((edge) => edge.id)),
    }
  }
  return {}
}

/** 某条路径途经的节点名称（结果节点里查不到时退回 id）。 */
export function pathLabels(result: NetworkPathResult, pathIndex: number): string[] {
  const labels = new Map(result.nodes.map((node) => [node.id, node.label]))
  return (result.paths[pathIndex]?.nodeIds ?? []).map((id) => labels.get(id) ?? id)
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

/** 字段值展示：对象转 JSON，空值显示破折号。 */
export function stringifyValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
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
  objectType: { properties: Array<{ name: string; displayName?: string }> }
  properties: Record<string, unknown>
  computed: Record<string, unknown>
}): { name: string; label: string; value: string }[] {
  const labels = new Map(detail.objectType.properties.map((item) => [item.name, item.displayName || item.name]))
  return [...Object.entries(detail.properties), ...Object.entries(detail.computed)]
    .map(([name, value]) => ({ name, label: labels.get(name) ?? name, value: stringifyValue(value) }))
}
