// 实例值、来源、事实的展示转译。表格、详情抽屉和过滤条共用，保证同一个值在各处说法一致。
// 搬自 OpenOntology instanceValueDisplay.ts：日期时间 YYYY-MM-DD HH:mm:ss，纯日期 YYYY/MM/DD，布尔原样显示 true/false。

import type { CatalogObjectType, FilterValue, InstanceFact, ObjectRow } from '@/interfaces/ontology/model'

export type InstanceValueDisplay =
  | { kind: 'empty' }
  | { kind: 'array'; text: string }
  | { kind: 'object'; text: string }
  | { kind: 'number'; text: string }
  | { kind: 'date'; text: string; raw: string }
  | { kind: 'datetime'; text: string; raw: string }
  | { kind: 'text'; text: string }

// 后端 DateTime 列序列化时可能不带时区，语义却是 UTC；不补 Z 会被按本地时区解析，东八区下慢 8 小时
const EXPLICIT_TIMEZONE_RE = /(Z|[+-]\d\d:?\d\d)$/
const DATE_ONLY_TYPE_RE = /^date$/i
const MOMENT_TYPE_RE = /^(datetime|timestamp|timestamptz|time)$/i
// 只认带时刻的完整 ISO 串，避免把「2026-08」或编号之类的普通文本误判成时间
const ISO_MOMENT_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/
const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})/

const pad2 = (value: number) => String(value).padStart(2, '0')

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('zh-CN')
}

/** 统计值（最小/平均/最大）：照参考取整加千分位；不是数值时显示「—」。 */
export function formatMetric(value: number | string | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? formatNumber(value) : '—'
}

/** 过滤值展示：布尔转中文，其余原样。 */
export function formatFilterValue(value: FilterValue): string {
  if (value === true) return '是'
  if (value === false) return '否'
  return String(value)
}

/** 类型画像里按取值过滤后的反馈：「已过滤：a、b（再次点击条形可取消）」；没有过滤时为空。 */
export function profileFilterHint(values: readonly FilterValue[] | undefined): string {
  if (!values?.length) return ''
  return `已过滤：${values.map(formatFilterValue).join('、')}（再次点击条形可取消）`
}

export function parseServerTime(value: string): Date | null {
  const date = new Date(EXPLICIT_TIMEZONE_RE.test(value) ? value : `${value}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** 本地时区 YYYY-MM-DD HH:mm:ss；无法解析时原样返回。 */
export function formatInstanceDateTime(value: string): string {
  const date = parseServerTime(value)
  if (!date) return value
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

export function resolveInstanceValueDisplay(value: unknown, type?: string | null): InstanceValueDisplay {
  if (value === null || value === undefined || value === '') return { kind: 'empty' }
  if (Array.isArray(value)) return { kind: 'array', text: JSON.stringify(value) }
  // 对象值缩进成多行 JSON，表格和抽屉里都能读全
  if (typeof value === 'object') return { kind: 'object', text: JSON.stringify(value, null, 2) }
  if (typeof value === 'number') return { kind: 'number', text: value.toLocaleString('zh-CN') }

  const text = String(value)
  const columnType = type ? type.trim().replace(/\(.*\)/, '') : ''
  // 纯日期没有时刻，按本地时区补时刻会凭空造出「08:00:00」，只取日期部分
  if (columnType && DATE_ONLY_TYPE_RE.test(columnType)) {
    const match = ISO_DATE_PREFIX_RE.exec(text)
    if (match) return { kind: 'date', text: `${match[1]}/${match[2]}/${match[3]}`, raw: text }
    return { kind: 'text', text }
  }
  const isMomentColumn = columnType ? MOMENT_TYPE_RE.test(columnType) : false
  if ((isMomentColumn || ISO_MOMENT_RE.test(text)) && parseServerTime(text) !== null) {
    return { kind: 'datetime', text: formatInstanceDateTime(text), raw: text }
  }
  return { kind: 'text', text }
}

/** 实例写入来源，与总览页口径一致。 */
export function instanceSourceLabel(source?: string | null): string {
  const normalized = (source ?? '').trim()
  switch (normalized) {
    case 'pipeline': return '管道灌入'
    case 'collector': return '采集器'
    case 'action': return '动作执行'
    case 'import': return '数据导入'
    case 'manual': return '手工录入'
    case 'trial': return '试跑'
    case '': return '来源未知'
    default: return normalized
  }
}

export function instanceFactKindLabel(kind?: string | null): string {
  const normalized = (kind ?? '').trim()
  switch (normalized) {
    case 'property': return '属性'
    case 'derived': return '派生'
    case 'decision': return '决策'
    case 'link': return '关系'
    case 'object': return '存在性'
    case 'absence': return '缺席'
    case '': return '事件'
    default: return normalized
  }
}

/** 协议式来源（user:// action:// ontology-release:// fn:）与治理区同一套说法；其他返回 null。 */
export function formatProtocolFactSource(source: string): string | null {
  if (source.startsWith('user://')) return `${source.slice('user://'.length)} · 人工`
  if (source.startsWith('action://')) return `动作 · ${source.slice('action://'.length)}`
  if (source.startsWith('ontology-release://')) return '发布快照'
  if (source.startsWith('fn:')) return `函数 · ${source.slice('fn:'.length)}`
  return null
}

export function instanceFactSourceLabel(source?: string | null): string {
  const normalized = (source ?? '').trim()
  return formatProtocolFactSource(normalized) ?? instanceSourceLabel(normalized)
}

/** 事实行与过滤条共用的列名查表；查不到（历史字段、运行字段）时保留技术名。 */
export function columnDisplayLabel(propertyName: string, columns: Array<{ name: string; label?: string }>): string {
  return columns.find((column) => column.name === propertyName)?.label || propertyName
}

/** 存在性事实的人话；不是存在性事实时返回 null，由调用方按属性行渲染。 */
export function instanceFactBodyText(fact: Pick<InstanceFact, 'kind' | 'present'>): string | null {
  if ((fact.kind ?? '').trim() !== 'object') return null
  return fact.present === false ? '实例已删除' : '实例创建'
}

export function factValueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number') return value.toLocaleString('zh-CN')
  return JSON.stringify(value)
}

// 照参考 InstanceDetailDrawer：主键值 → name/title/label/displayName → 外部 ID → 实例 ID。
// 属性里取不到主键值时用接口给的 primary_key_value，实例 ID 是 instance_key，最后才用
const LABEL_KEYS = ['name', 'title', 'label', 'displayName'] as const

export function instanceLabel(row: Pick<ObjectRow, 'id' | 'properties' | 'external_id' | 'primary_key_value'>, objectType?: Pick<CatalogObjectType, 'primary_key' | 'properties'> | null): string {
  const readable = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value))
  const properties = row.properties ?? {}
  const primary = objectType?.properties.find((item) => item.id === objectType.primary_key || item.name === objectType.primary_key)
  const primaryValue = (primary ? readable(properties[primary.name]) : null) ?? readable(row.primary_key_value)
  if (primaryValue !== null) return primaryValue
  for (const key of LABEL_KEYS) {
    const value = readable(properties[key])
    if (value !== null) return value
  }
  return row.external_id || row.id
}
