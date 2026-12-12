// 数据集列类型与本体属性类型的归一化与兼容判定（搬自 OpenOntology mapping/mapping-types.ts）。

export type NormalizedType = 'string' | 'number' | 'datetime' | 'boolean' | 'array' | 'json' | (string & {})

export function normalizeType(value?: string | null): NormalizedType {
  const type = (value || 'string').trim().toLowerCase().replace(/\(.*\)/, '')
  if (['string', 'text', 'varchar', 'char', 'uuid'].includes(type)) return 'string'
  if (['int', 'integer', 'bigint', 'smallint', 'number', 'float', 'double', 'decimal', 'decimal128'].includes(type)) return 'number'
  if (['date', 'datetime', 'timestamp', 'time'].includes(type)) return 'datetime'
  if (['bool', 'boolean'].includes(type)) return 'boolean'
  if (['array', 'list', 'set'].includes(type)) return 'array'
  if (['json', 'object', 'map'].includes(type)) return 'json'
  return type
}

export function typesCompatible(source?: string | null, target?: string | null): boolean {
  const sourceType = normalizeType(source)
  const targetType = normalizeType(target)
  // 人工数据集用 JSON 契约保存结构化值，JSON 数组要能落到本体 array 属性上。
  if (sourceType === 'json' && targetType === 'array') return true
  return sourceType === targetType
}

const TYPE_LABEL: Record<string, string> = {
  string: '文本',
  number: '数字',
  datetime: '时间',
  boolean: '布尔',
  array: '数组',
  json: 'JSON',
}

export function typeLabel(type?: string | null): string {
  const normalized = normalizeType(type)
  return TYPE_LABEL[normalized] ?? type ?? '文本'
}

/** 关系基数简写，和图谱编辑器的关系列表一致（1:1 / 1:N / N:1 / N:N）；不认识的原样显示。 */
const CARDINALITY_LABEL: Record<string, string> = {
  'one-to-one': '1:1',
  'one-to-many': '1:N',
  'many-to-one': 'N:1',
  'many-to-many': 'N:N',
}

export function cardinalityLabel(cardinality?: string | null): string {
  return (cardinality && CARDINALITY_LABEL[cardinality]) || cardinality || ''
}
