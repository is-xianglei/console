// 哨兵条件与动作参数的编译，照 OpenOntology sentinelDefinitionCompiler.ts。
// 生成的文本要交给 AgentOS 求值，语法以后端为准：
// - 条件走 ontology/expression.py：属性用下标 a["prop"]；字符串字面量不支持转义；没有 in 运算符，包含用 contains(容器, 值)。
// - 动作参数走 ontology/sentinels.py render_parameters：非字符串原样传；整串 {{表达式}} 按表达式取值；
//   其余字符串里的 {{alias.prop}} 按文本替换，{{event.xxx}} 取事件上下文；对象形式的
//   {source_type: 'primary_id'} 取主对象实例 ID，{source_type: 'event', property} 取事件上下文（照参考 sourceType）。

import type { ActionParameter, SentinelConditionRow, SentinelParameterBinding } from '@/interfaces/ontology/model'

export type SentinelOperator = SentinelConditionRow['op']

const NUMERIC_TYPES = ['number', 'integer', 'int', 'float', 'double', 'decimal', 'currency', 'date', 'datetime', 'time']
const NUMBER_TYPES = ['number', 'integer', 'int', 'float', 'double', 'decimal', 'currency']

export const isSentinelNumericType = (type?: string) => !!type && NUMERIC_TYPES.includes(type.toLowerCase())

export const SENTINEL_OPERATOR_LABELS: Record<SentinelOperator, string> = {
  '==': '等于',
  '!=': '不等于',
  '>': '大于',
  '>=': '大于等于',
  '<': '小于',
  '<=': '小于等于',
  contains: '包含',
}

export function sentinelOperatorsForType(type?: string): SentinelOperator[] {
  if (!type) return ['==', '!=', '>', '>=', '<', '<=']
  const normalized = type.toLowerCase()
  if (isSentinelNumericType(type)) return ['>', '>=', '<', '<=', '==', '!=']
  if (normalized === 'boolean' || normalized === 'bool') return ['==', '!=']
  return ['==', '!=', 'contains']
}

/** 后端字符串字面量没有转义：不含双引号用双引号，否则用单引号；两种引号都有时无法表达，返回 null。 */
export function quoteSentinelString(text: string): string | null {
  if (!text.includes('"')) return `"${text}"`
  if (!text.includes("'")) return `'${text}'`
  return null
}

/** 属性引用一律用下标，属性名里有中文、空格或符号也能求值。 */
export function sentinelPropertyRef(alias: string, property: string): string | null {
  const key = quoteSentinelString(property)
  return key === null ? null : `${alias}[${key}]`
}

export function compileSentinelConditionRow(row: SentinelConditionRow): string | null {
  if (!row.left_alias || !row.left_prop) return null
  const left = sentinelPropertyRef(row.left_alias, row.left_prop)
  if (left === null) return null
  let right: string | null
  if (row.right_kind === 'property') {
    if (!row.right_alias || !row.right_prop) return null
    right = sentinelPropertyRef(row.right_alias, row.right_prop)
  } else {
    const value = String(row.right_value ?? '').trim()
    if (value === '') return null
    right = /^-?\d+(\.\d+)?$/.test(value) || value === 'true' || value === 'false' ? value : quoteSentinelString(value)
  }
  if (right === null) return null
  if (row.op === 'contains') return `contains(${left}, ${right})`
  return `${left} ${row.op} ${right}`
}

export function compileSentinelCondition(rows: SentinelConditionRow[], logic: 'and' | 'or'): string {
  return rows
    .map(compileSentinelConditionRow)
    .filter((part): part is string => Boolean(part))
    .join(` ${logic} `)
}

// ---------- 动作参数绑定 ----------

export type SentinelParameterMode = 'default' | 'property' | 'constant' | 'primary_id' | 'event' | 'template'

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const PROPERTY_TEMPLATE = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:\.\s*([A-Za-z_][A-Za-z0-9_]*)|\[\s*(?:"([^"]*)"|'([^']*)')\s*\])\s*\}\}$/

/** 「取命中对象属性」写成整串模板 {{a.prop}}：后端按表达式求值，保留原值类型。 */
export function sentinelPropertyTemplate(alias: string, property: string): string | null {
  if (IDENTIFIER.test(property)) return `{{${alias}.${property}}}`
  const ref = sentinelPropertyRef(alias, property)
  return ref === null ? null : `{{${ref}}}`
}

export function parseSentinelPropertyTemplate(spec: string): { alias: string; property: string } | null {
  const match = PROPERTY_TEMPLATE.exec(spec)
  if (!match) return null
  return { alias: match[1]!, property: match[2] ?? match[3] ?? match[4] ?? '' }
}

/** 事件上下文可取的键（照参考 SENTINEL_EVENT_PARAMETER_PROPERTIES，键名按后端 snake_case）。 */
export const SENTINEL_EVENT_PROPERTIES: ReadonlyArray<{ label: string; value: string }> = [
  { label: '触发边沿（enter/leave）', value: 'edge' },
  { label: '命中键', value: 'match_key' },
  { label: '触发时间', value: 'occurred_at' },
  { label: '哨兵 ID', value: 'sentinel_id' },
  { label: '哨兵名称', value: 'sentinel_name' },
]

const EVENT_PROPERTY_ALIASES: Record<string, string> = { matchKey: 'match_key', occurredAt: 'occurred_at', sentinelId: 'sentinel_id', sentinelName: 'sentinel_name' }

/** 对象形式的绑定来源（照参考 sourceType，后端两种写法都认）；不是对象或没有来源时为 null。 */
function structuredSource(spec: SentinelParameterBinding | undefined): string | null {
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return null
  const source = spec.source_type ?? spec.sourceType ?? spec.source
  return typeof source === 'string' ? source.trim().toLowerCase().replace(/-/g, '_') : null
}

/** 「事件上下文」绑定取的键，驼峰旧值换成 snake_case。 */
export function sentinelEventProperty(spec: SentinelParameterBinding | undefined): string {
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return 'edge'
  const property = String(spec.property ?? 'edge')
  return EVENT_PROPERTY_ALIASES[property] ?? property
}

/** 按存储值推断参数来源；aliases 为当前监听对象的代号，引用不到的整串模板按字符串模板处理。 */
export function sentinelParameterMode(spec: SentinelParameterBinding | undefined, aliases: string[]): SentinelParameterMode {
  if (spec === undefined) return 'default'
  const source = structuredSource(spec)
  if (source === 'primary_id' || source === 'target_id') return 'primary_id'
  if (source === 'event' || source === 'event_property' || source === 'edge') return 'event'
  if (typeof spec === 'string' && (spec.includes('{{') || spec.includes('}}'))) {
    const ref = parseSentinelPropertyTemplate(spec)
    return ref && aliases.includes(ref.alias) ? 'property' : 'template'
  }
  return 'constant'
}

export function coerceSentinelConstant(raw: string, type?: string): SentinelParameterBinding {
  const normalized = String(type || '').toLowerCase()
  if (NUMBER_TYPES.includes(normalized)) {
    if (raw === '') return ''
    const value = Number(raw)
    // 非法原文原样保留并提示，不能让 NaN 经 JSON 序列化悄悄变成 null
    return Number.isFinite(value) ? value : raw
  }
  if (normalized === 'boolean' || normalized === 'bool') return raw === 'true'
  if (['json', 'object', 'array'].includes(normalized)) {
    try {
      return JSON.parse(raw) as SentinelParameterBinding
    } catch {
      return raw
    }
  }
  return raw
}

/** 固定值是数值类型参数却存着非空字符串（输入了非法数字）。 */
export function isInvalidNumericConstant(spec: SentinelParameterBinding | undefined, type?: string): boolean {
  return NUMBER_TYPES.includes(String(type || '').toLowerCase()) && typeof spec === 'string' && spec !== ''
}

export function sentinelParameterOptions(parameter: Pick<ActionParameter, 'options'>): Array<{ label: string; value: unknown }> {
  return (parameter.options ?? []).map((option) => {
    if (option !== null && typeof option === 'object' && !Array.isArray(option) && Object.prototype.hasOwnProperty.call(option, 'value')) {
      return { label: option.label || String(option.value), value: option.value }
    }
    return { label: String(option), value: option }
  })
}

export function sentinelConstantText(spec: SentinelParameterBinding | undefined): string {
  if (spec === undefined) return ''
  return typeof spec === 'object' ? JSON.stringify(spec) : String(spec)
}
