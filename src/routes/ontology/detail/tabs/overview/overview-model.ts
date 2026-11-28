import type { FactKind, OntologyOverview, OverviewHealthItem, RuntimeDay } from '@/interfaces/ontology/model'

// 总览指标卡的数据整形。颜色只给出分类槽位序号，由组件按 useChartTheme 取色，亮/暗主题各自成套。

export interface Segment {
  key: string
  label: string
  value: number
  /** 分类色槽位（theme.series 下标），跟着实体走，不跟排名走。 */
  slot: number
}

/** 分类色只有 8 槽，第 8 槽留给「其他」。 */
const MAX_SLOTS = 8

/** 只把需要用户处理的（warn / action）摆上总览，info 级属于常规引导。 */
export function pendingHealthItems(health: readonly OverviewHealthItem[]): OverviewHealthItem[] {
  return health.filter((item) => item.level !== 'info')
}

export function structureSegments(model: OntologyOverview['model']): Segment[] {
  return [
    { key: 'objectTypes', label: '对象', value: model.objectTypes, slot: 0 },
    { key: 'linkTypes', label: '关系', value: model.linkTypes, slot: 1 },
    { key: 'actions', label: '动作', value: model.actions, slot: 2 },
    { key: 'functions', label: '函数', value: model.functions, slot: 3 },
    { key: 'sentinels', label: '哨兵', value: model.sentinels.total, slot: 4 },
  ]
}

/** 已知来源的固定顺序：同一个来源在任何本体里都是同一个颜色。 */
const SOURCE_ORDER: ReadonlyArray<[string, string]> = [
  ['pipeline', '管道灌入'],
  ['manual', '手工录入'],
  ['import', '批量导入'],
  ['action', '动作生成'],
  ['collector', '采集器'],
  ['trial', '试跑'],
]

export function sourceSegments(bySource: Readonly<Record<string, number>>): Segment[] {
  const known = new Map(SOURCE_ORDER)
  const segments: Segment[] = SOURCE_ORDER
    .map(([key, label], slot) => ({ key, label, value: bySource[key] ?? 0, slot }))
    .filter((item) => item.value > 0)
  const unknown = Object.entries(bySource)
    .filter(([key, value]) => !known.has(key) && value > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
  // 未知来源排在已知槽位之后，放不下的并进「其他」
  let slot = SOURCE_ORDER.length
  let other = 0
  for (const [key, value] of unknown) {
    if (slot < MAX_SLOTS - 1) {
      segments.push({ key, label: key, value, slot })
      slot += 1
    } else {
      other += value
    }
  }
  if (other > 0) segments.push({ key: '__other__', label: '其他', value: other, slot: MAX_SLOTS - 1 })
  return segments
}

export const FACT_KIND_LABEL: Record<FactKind, string> = {
  property: '属性',
  derived: '派生',
  link: '链接',
  object: '存在',
  decision: '决策',
  absence: '缺席',
}

export interface RankRow {
  key: string
  label: string
  value: number
}

/** 事实按类型的条形榜：取最多的前 limit 类，其余并成「其他」。 */
export function factRows(byKind: Partial<Record<FactKind, number>>, limit = 4): RankRow[] {
  const entries = (Object.entries(byKind) as Array<[FactKind, number | undefined]>)
    .map(([key, value]) => ({ key, label: FACT_KIND_LABEL[key] ?? key, value: value ?? 0 }))
    .filter((item) => item.value > 0)
    .sort((left, right) => right.value - left.value || left.key.localeCompare(right.key))
  if (entries.length <= limit) return entries
  const head = entries.slice(0, limit - 1)
  const rest = entries.slice(limit - 1).reduce((sum, item) => sum + item.value, 0)
  return [...head, { key: '__other__', label: '其他', value: rest }]
}

/** 显式绑定覆盖率（0–100 的整数）。没有映射时为 null，界面显示「—」而不是 0%。 */
export function mappingCoverage(mappings: OntologyOverview['data']['mappings']): number | null {
  if (mappings.total <= 0) return null
  return Math.round((mappings.bound / mappings.total) * 100)
}

export interface RuntimeTotals {
  fired: number
  error: number
  success: number
  failed: number
}

export function summarizeRuntime(days: readonly RuntimeDay[]): RuntimeTotals {
  return days.reduce<RuntimeTotals>((sum, day) => ({
    fired: sum.fired + day.firings.fired,
    error: sum.error + day.firings.error,
    success: sum.success + day.actionRuns.success,
    failed: sum.failed + day.actionRuns.failed,
  }), { fired: 0, error: 0, success: 0, failed: 0 })
}

const COUNT_FORMAT = new Intl.NumberFormat('zh-CN')

export function formatCount(value: number): string {
  return COUNT_FORMAT.format(value)
}

/** 横轴日期：YYYY-MM-DD → M/D。 */
export function shortDate(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date)
  return match ? `${Number(match[1])}/${Number(match[2])}` : date
}
