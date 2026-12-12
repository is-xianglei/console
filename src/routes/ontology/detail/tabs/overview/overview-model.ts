import type { FactKind, OntologyOverview, OverviewHealthItem, RuntimeDay } from '@/interfaces/ontology/model'

// 总览指标卡的数据整形。颜色只给出分类槽位序号，由组件按 useChartTheme 取色，亮/暗主题各自成套。

export interface Segment {
  key: string
  label: string
  value: number
  /** 分类色槽位（theme.series 下标）。 */
  slot: number
}

/** 分类色槽数，与 useChartTheme 的 series 一致；按名次取色时循环使用。 */
const SERIES_SLOTS = 8

/** 只把需要用户处理的（warn / action）摆上总览，info 级属于常规引导。 */
export function pendingHealthItems(health: readonly OverviewHealthItem[]): OverviewHealthItem[] {
  return health.filter((item) => item.level !== 'info')
}

export function structureSegments(model: OntologyOverview['model']): Segment[] {
  return [
    { key: 'objectTypes', label: '对象', value: model.object_types, slot: 0 },
    { key: 'linkTypes', label: '关系', value: model.link_types, slot: 1 },
    { key: 'actions', label: '动作', value: model.actions, slot: 2 },
    { key: 'functions', label: '函数', value: model.functions, slot: 3 },
    { key: 'sentinels', label: '哨兵', value: model.sentinels.total, slot: 4 },
  ]
}

/** 实例来源的中文名（同参考 SOURCE_LABEL），不认识的来源原样显示。 */
const SOURCE_LABEL: Readonly<Record<string, string>> = {
  manual: '手工录入',
  pipeline: '管道灌入',
  collector: '采集器',
  import: '批量导入',
  action: '动作生成',
}

/** 实例来源环形图：同参考，按数量倒序，按名次取色。 */
export function sourceSegments(bySource: Readonly<Record<string, number>>): Segment[] {
  return Object.entries(bySource)
    .sort((left, right) => right[1] - left[1])
    .map(([key, value], index) => ({ key, label: SOURCE_LABEL[key] || key, value, slot: index % SERIES_SLOTS }))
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

export interface FactRank {
  rows: RankRow[]
  /** 没列出来的类型数。 */
  hiddenKinds: number
}

/** 事实按类型的条形榜：同参考，按数量倒序列前 limit 类，其余只计类型数。 */
export function factRows(byKind: Partial<Record<FactKind, number>>, limit = 4): FactRank {
  const entries = (Object.entries(byKind) as Array<[FactKind, number | undefined]>)
    .map(([key, value]) => ({ key, label: FACT_KIND_LABEL[key] ?? key, value: value ?? 0 }))
    .filter((item) => item.value > 0)
    .sort((left, right) => right.value - left.value)
  return { rows: entries.slice(0, limit), hiddenKinds: Math.max(0, entries.length - limit) }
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
    success: sum.success + day.action_runs.success,
    failed: sum.failed + day.action_runs.failed,
  }), { fired: 0, error: 0, success: 0, failed: 0 })
}

const COUNT_FORMAT = new Intl.NumberFormat('zh-CN')

export function formatCount(value: number): string {
  return COUNT_FORMAT.format(value)
}

/** 横轴日期：YYYY-MM-DD → MM-DD（同参考 formatShortDate）。 */
export function shortDate(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date)
  return match ? `${match[1]}-${match[2]}` : date
}
