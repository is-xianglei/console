// 实例数据标签的纯数据整形：类型选择、过滤条件、表格列、分页区间、图表数据桶。
// 搬自 OpenOntology instanceStatsFormat.ts / FormalInstancesView.tsx 中与组件无关的部分。

import type {
  CatalogLinkType,
  CatalogObjectType,
  FilterValue,
  InstanceCatalog,
  InstanceStatsField,
  InstanceTypeStats,
  LegacyProjectionStatus,
  LinkRow,
  ObjectRow,
  RuntimeDay,
  SchemaProperty,
} from '@/interfaces/ontology/model'
import { columnDisplayLabel, formatFilterValue, instanceSourceLabel } from './instance-format'

export type InstanceKind = 'object' | 'link'

export interface TypeSelection {
  kind: InstanceKind
  id: string
}

/** 属性名 → 选中的取值（多选，精确匹配）。 */
export type ActiveFilters = Record<string, FilterValue[]>

export const PAGE_SIZES = [20, 50, 100] as const

/** 类型分布图最多画 8 类（照参考），其余不显示。 */
export const TYPE_CHART_LIMIT = 8

const TYPE_PARAM_RE = /^(object|link):(.+)$/

/** 解析 URL 上的 type=object:<id> / link:<id>。 */
export function parseTypeParam(value: unknown): TypeSelection | null {
  if (typeof value !== 'string') return null
  const match = TYPE_PARAM_RE.exec(value)
  if (!match) return null
  return { kind: match[1] as InstanceKind, id: match[2]! }
}

export function formatTypeParam(selection: TypeSelection): string {
  return `${selection.kind}:${selection.id}`
}

export function sameSelection(a: TypeSelection | null, b: TypeSelection | null): boolean {
  return a?.kind === b?.kind && a?.id === b?.id
}

export function selectionExists(catalog: InstanceCatalog, selection: TypeSelection | null): boolean {
  if (!selection) return false
  const list: Array<{ id: string }> = selection.kind === 'object' ? catalog.object_types : catalog.link_types
  return list.some((item) => item.id === selection.id)
}

/**
 * 目录加载或刷新后决定选中哪个类型：当前选中仍存在就保留；否则 URL 指定的；
 * 再否则第一个有实例的对象类型，没有对象类型时退到关系类型。
 */
export function resolveSelection(catalog: InstanceCatalog, current: TypeSelection | null, requested: TypeSelection | null): TypeSelection | null {
  if (selectionExists(catalog, current)) return current
  if (selectionExists(catalog, requested)) return requested
  const firstObject = catalog.object_types.find((item) => item.instance_count > 0) ?? catalog.object_types[0]
  if (firstObject) return { kind: 'object', id: firstObject.id }
  const firstLink = catalog.link_types.find((item) => item.instance_count > 0) ?? catalog.link_types[0]
  return firstLink ? { kind: 'link', id: firstLink.id } : null
}

export function typeLabel(item: { name: string; display_name?: string }): string {
  return item.display_name || item.name
}

export function objectTypeName(catalog: InstanceCatalog | null | undefined, objectTypeId: string): string {
  const objectType = catalog?.object_types.find((item) => item.id === objectTypeId)
  return objectType ? typeLabel(objectType) : objectTypeId
}

/** 关系类型在目录里显示为「源 → 目标」。 */
export function linkEndpointsLabel(catalog: InstanceCatalog | null | undefined, link: Pick<CatalogLinkType, 'source_object_type_id' | 'target_object_type_id'>): string {
  return `${objectTypeName(catalog, link.source_object_type_id)} → ${objectTypeName(catalog, link.target_object_type_id)}`
}

export function findSelectedType(catalog: InstanceCatalog | null | undefined, selection: TypeSelection | null): CatalogObjectType | CatalogLinkType | null {
  if (!catalog || !selection) return null
  if (selection.kind === 'object') return catalog.object_types.find((item) => item.id === selection.id) ?? null
  return catalog.link_types.find((item) => item.id === selection.id) ?? null
}

// ---------- 过滤 ----------

/** 稳定序列化：键排序、剔除空数组，用来判断条件是否变化、作为请求去重键。 */
export function serializeFilters(filters: ActiveFilters): string {
  const keys = Object.keys(filters).filter((key) => Array.isArray(filters[key]) && filters[key]!.length > 0).sort()
  if (!keys.length) return ''
  const payload: ActiveFilters = {}
  for (const key of keys) payload[key] = filters[key]!
  return JSON.stringify(payload)
}

/** 再点同一个值即取消；某属性的值清空后整个键删掉。 */
export function toggleFilterValue(filters: ActiveFilters, name: string, value: FilterValue): ActiveFilters {
  const existing = filters[name] ?? []
  const values = existing.includes(value) ? existing.filter((item) => item !== value) : [...existing, value]
  const next = { ...filters }
  if (values.length) next[name] = values
  else delete next[name]
  return next
}

export function compactFilters(filters: ActiveFilters): ActiveFilters | undefined {
  const serialized = serializeFilters(filters)
  return serialized ? (JSON.parse(serialized) as ActiveFilters) : undefined
}

export interface FilterChip {
  key: string
  label: string
  /** source：来源过滤；property：属性值过滤（带 name/value，移除时逐个取消）。 */
  kind: 'source' | 'property'
  name?: string
  value?: FilterValue
}

export function buildFilterChips(filters: ActiveFilters, source: string | null, columns: Array<{ name: string; label?: string }>): FilterChip[] {
  const chips: FilterChip[] = []
  if (source !== null) chips.push({ key: `source=${source}`, label: `来源 = ${instanceSourceLabel(source)}`, kind: 'source' })
  for (const name of Object.keys(filters).sort()) {
    for (const value of filters[name] ?? []) {
      chips.push({
        key: `${name}=${String(value)}`,
        label: `${columnDisplayLabel(name, columns)} = ${formatFilterValue(value)}`,
        kind: 'property',
        name,
        value,
      })
    }
  }
  return chips
}

// ---------- 表格列 ----------

export interface DataColumn {
  name: string
  label: string
  type?: string
  primary?: boolean
  required?: boolean
  computed?: boolean
  /** 关系实例里出现、但不在发布结构里的字段。 */
  runtime?: boolean
}

/**
 * 对象表列顺序：主键 → 必填 → 普通 → 派生；对象表只认发布结构里的属性，
 * 实例 JSON 里遗留的投影键不是本体属性，不能悄悄变成业务列。
 * 关系表在结构属性之后补上实例里出现的运行字段。
 */
export function buildDataColumns(properties: SchemaProperty[], primaryKey: string | null | undefined, rows: Array<ObjectRow | LinkRow>, kind: InstanceKind): DataColumn[] {
  const weight = (column: DataColumn) => (column.primary ? 0 : column.required ? 1 : column.computed ? 3 : 2)
  const columns: DataColumn[] = properties
    .map((property) => ({
      name: property.name,
      label: property.display_name || property.name,
      type: property.type,
      primary: kind === 'object' && Boolean(primaryKey) && (property.id === primaryKey || property.name === primaryKey),
      required: Boolean(property.required),
      computed: property.source === 'computed',
    }))
    // 稳定排序：同权重保持建模时的属性顺序
    .map((column, index) => ({ column, index }))
    .sort((a, b) => weight(a.column) - weight(b.column) || a.index - b.index)
    .map(({ column }) => column)
  if (kind === 'object') return columns
  const known = new Set(columns.map((column) => column.name))
  const runtime = new Map<string, DataColumn>()
  for (const row of rows) {
    for (const name of Object.keys(row.properties ?? {})) {
      if (!known.has(name) && !runtime.has(name)) runtime.set(name, { name, label: name, runtime: true })
    }
  }
  return [...columns, ...runtime.values()]
}

/** 派生列优先取 computed，缺失时回落到 properties（旧数据把派生值存在属性里）。 */
export function cellValue(row: ObjectRow | LinkRow, column: DataColumn): unknown {
  if (column.computed && 'computed' in row) return row.computed?.[column.name] ?? row.properties?.[column.name]
  return row.properties?.[column.name]
}

// ---------- 分页 ----------

export function pageRange(page: number, pageSize: number, total: number): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: 0 }
  const start = (Math.max(1, page) - 1) * pageSize + 1
  return { start: Math.min(start, total), end: Math.min(start + pageSize - 1, total) }
}

/** 总页数；没有数据时也算 1 页（照参考，页脚显示「1 / 1」）。 */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize))
}

/** 页码输入框提交：解析成整数并夹到 1～pages；输入不是数字时返回 null（输入框退回当前页）。 */
export function clampPageInput(draft: string, pages: number): number | null {
  const value = Number.parseInt(draft.trim(), 10)
  if (!Number.isFinite(value)) return null
  return Math.min(Math.max(1, value), Math.max(1, pages))
}

// ---------- 概览 ----------

export interface TypeSlice {
  key: string
  label: string
  count: number
  /** 类型自己的颜色；没有时由图表按分类色循环取。 */
  color: string | null
  selection: TypeSelection
}

/** 类型分布：只取有实例的类型，按数量倒序取前 8 类，其余不显示（照参考，不合并成「其他」）。 */
export function buildTypeSlices(catalog: InstanceCatalog, limit = TYPE_CHART_LIMIT): TypeSlice[] {
  return [
    ...catalog.object_types.map((item) => ({ key: `object:${item.id}`, label: typeLabel(item), count: item.instance_count, color: item.color || null, selection: { kind: 'object' as const, id: item.id } })),
    ...catalog.link_types.map((item) => ({ key: `link:${item.id}`, label: typeLabel(item), count: item.instance_count, color: item.color || null, selection: { kind: 'link' as const, id: item.id } })),
  ]
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
}

export interface SourceSlice {
  key: string
  /** 原始来源值，点击过滤时原样带给接口。 */
  source: string
  label: string
  count: number
}

/** 来源构成与汇总条共用：列出全部有实例的来源，按条数倒序（照参考，不合并成「其他」）。 */
export function buildSourceSlices(bySource: Record<string, number> | null | undefined): SourceSlice[] {
  return Object.entries(bySource ?? {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([source, count]) => ({ key: source, source, label: instanceSourceLabel(source), count }))
}

/** 当前发布的对象实例、关系实例总数（取自实例目录）。 */
export function catalogInstanceTotals(catalog: InstanceCatalog): { objects: number; links: number } {
  return {
    objects: catalog.object_types.reduce((sum, item) => sum + item.instance_count, 0),
    links: catalog.link_types.reduce((sum, item) => sum + item.instance_count, 0),
  }
}

/** 近 7 天活跃：哨兵命中（含错误）与动作执行（含失败）的总次数。 */
export function activityTotal(days: RuntimeDay[] | null | undefined): number {
  return (days ?? []).reduce((sum, day) => sum
    + (day.firings?.fired ?? 0) + (day.firings?.error ?? 0)
    + (day.action_runs?.success ?? 0) + (day.action_runs?.failed ?? 0), 0)
}

// ---------- 画像 ----------

export interface ProfileFields {
  categories: InstanceStatsField[]
  numbers: InstanceStatsField[]
  dates: InstanceStatsField[]
}

export function splitProfileFields(stats: InstanceTypeStats | null | undefined): ProfileFields {
  const fields = stats?.fields ?? []
  return {
    categories: fields.filter((field) => field.kind === 'category' && (field.values?.length ?? 0) > 0),
    numbers: fields.filter((field) => field.kind === 'number' && (field.histogram?.length ?? 0) > 0),
    dates: fields.filter((field) => field.kind === 'date' && field.min !== undefined && field.min !== null),
  }
}

export function coveragePercent(coverage: number): string {
  return `${Math.round(Math.max(0, Math.min(1, coverage)) * 100)}%`
}

/** 事实分页：服务端时间倒序稳定分页，返回不足一页即没有更多。 */
export function hasMorePages(lastPageLength: number, pageSize: number): boolean {
  return lastPageLength >= pageSize
}

// ---------- 历史实例 ----------

export type LegacyAction = 'adopt' | 'open-mapping' | null

/**
 * 历史实例横幅给哪个操作（照参考）：能归属且是工作区管理员时给归属；
 * 否则后端建议先发布草稿时给「查看数据映射」；其余不给。
 */
export function resolveLegacyAction(legacy: Pick<LegacyProjectionStatus, 'can_adopt' | 'recommended_action'> | null | undefined, canManage: boolean): LegacyAction {
  if (!legacy) return null
  if (legacy.can_adopt && canManage) return 'adopt'
  return legacy.recommended_action === 'publish_draft' ? 'open-mapping' : null
}
