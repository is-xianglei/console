// 治理推演页的格式化助手（参照 OpenOntology governanceFormat.ts），与组件解耦便于单测。
// 目标：待审批、事实流、弹窗对同一目标的展示口径一致，内部协议串翻译成可读中文。

import type { FactKind } from '@/interfaces/ontology/model'

export interface TargetLabelLike {
  objectTypeName?: string | null
  objectInstanceLabel?: string | null
}

/** 目标摘要：实例标签已带类型名前缀时不再重复拼接。 */
export function readableTargetSummary(target: TargetLabelLike, fallback = '未提供可读目标名称'): string {
  const type = target.objectTypeName?.trim() || ''
  const label = target.objectInstanceLabel?.trim() || ''
  if (type && label) {
    if (label === type) return label
    if (label.startsWith(`${type} · `) || label.startsWith(`${type}·`)) return label
    return `${type} · ${label}`
  }
  return label || type || fallback
}

export interface DecisionValue {
  decision: 'approved' | 'rejected'
  reason?: string
}

/** 决策事实值可读化：兼容字符串值（"APPROVED"）与对象值（{ decision, reason }）。 */
export function formatDecisionValue(value: unknown): DecisionValue | null {
  if (typeof value === 'string') {
    const normalized = value.trim().toUpperCase()
    if (normalized === 'APPROVED') return { decision: 'approved' }
    if (normalized === 'REJECTED') return { decision: 'rejected' }
    return null
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    const raw = typeof record.decision === 'string' ? record.decision.trim().toUpperCase() : ''
    if (raw !== 'APPROVED' && raw !== 'REJECTED') return null
    const result: DecisionValue = { decision: raw === 'APPROVED' ? 'approved' : 'rejected' }
    if (typeof record.reason === 'string' && record.reason.trim()) result.reason = record.reason.trim()
    return result
  }
  return null
}

/** 来源里的 ID 翻成名字；查不到时原样显示 ID。 */
export interface FactSourceNames {
  action?: (id: string) => string | undefined
  fn?: (id: string) => string | undefined
  sentinel?: (id: string) => string | undefined
}

const PLAIN_SOURCES: Record<string, string> = {
  pipeline: '数据管道',
  import: '人工导入',
  manual: '人工录入',
  collector: '采集',
  action: '动作',
  trial: '试跑',
}

/** 事实来源可读化：协议式来源（user:// action:// fn: sentinel:// ontology-release://）翻成中文。 */
export function formatFactSource(source: string | null | undefined, names: FactSourceNames = {}): string {
  if (!source) return '—'
  if (source.startsWith('user://')) return `${source.slice('user://'.length)} · 人工`
  if (source.startsWith('action://')) {
    const id = source.slice('action://'.length)
    return `动作 · ${names.action?.(id) ?? id}`
  }
  if (source.startsWith('sentinel://')) {
    const id = source.slice('sentinel://'.length)
    return `哨兵 · ${names.sentinel?.(id) ?? id}`
  }
  if (source.startsWith('fn:')) {
    const id = source.slice('fn:'.length)
    return `函数 · ${names.fn?.(id) ?? id}`
  }
  if (source.startsWith('ontology-release://')) return '发布快照'
  return PLAIN_SOURCES[source] ?? source
}

/** 单元格里的值：对象转 JSON，过长截断；空值用 ∅。 */
export function formatFactValue(value: unknown, max = 40): string {
  if (value === null || value === undefined || value === '') return '∅'
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** 完整值（悬停提示用），不截断。 */
export function rawFactValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

export const FACT_KINDS: ReadonlyArray<{ kind: FactKind; label: string }> = [
  { kind: 'property', label: '属性' },
  { kind: 'derived', label: '派生' },
  { kind: 'link', label: '链接' },
  { kind: 'object', label: '存在' },
  { kind: 'decision', label: '决策' },
  { kind: 'absence', label: '缺席' },
]

export function factKindLabel(kind: string): string {
  return FACT_KINDS.find((item) => item.kind === kind)?.label ?? kind
}

export interface AutonomyKpiLike {
  level: string
  decisions?: { approved?: number; rejected?: number } | null
}

export interface SentinelKpiLike {
  enabled?: boolean
  muted?: boolean
}

export interface GovernanceKpis {
  pendingCount: number
  sentinelsTotal: number
  sentinelsOnline: number
  sentinelsMuted: number
  sentinelsDisabled: number
  actionsTotal: number
  levelCounts: { L0: number; L1: number; L2: number }
  decisionsApproved: number
  decisionsRejected: number
  decisionsTotal: number
  approvalRate: number | null
}

/** KPI 卡数据：全部由已加载的查询派生，不额外请求。 */
export function buildGovernanceKpis(input: {
  pending: unknown[]
  autonomy: AutonomyKpiLike[]
  sentinels: SentinelKpiLike[]
}): GovernanceKpis {
  const { pending, autonomy, sentinels } = input
  const levelCounts = { L0: 0, L1: 0, L2: 0 }
  let decisionsApproved = 0
  let decisionsRejected = 0
  for (const item of autonomy) {
    if (item.level === 'L0' || item.level === 'L1' || item.level === 'L2') levelCounts[item.level] += 1
    decisionsApproved += item.decisions?.approved ?? 0
    decisionsRejected += item.decisions?.rejected ?? 0
  }
  const decisionsTotal = decisionsApproved + decisionsRejected
  return {
    pendingCount: pending.length,
    sentinelsTotal: sentinels.length,
    sentinelsOnline: sentinels.filter((item) => item.enabled !== false && !item.muted).length,
    sentinelsMuted: sentinels.filter((item) => item.enabled !== false && item.muted).length,
    sentinelsDisabled: sentinels.filter((item) => item.enabled === false).length,
    actionsTotal: autonomy.length,
    levelCounts,
    decisionsApproved,
    decisionsRejected,
    decisionsTotal,
    approvalRate: decisionsTotal > 0 ? decisionsApproved / decisionsTotal : null,
  }
}

/** 节点与卡片上的计数：千分位，过万用「万」，避免徽标被长数字撑开。 */
export function formatCount(value: number): string {
  if (Math.abs(value) >= 10_000) return `${(value / 10_000).toFixed(1).replace(/\.0$/, '')}万`
  return value.toLocaleString('en-US')
}

export function formatPercent(rate: number | null | undefined): string {
  return rate === null || rate === undefined || !Number.isFinite(rate) ? '—' : `${Math.round(rate * 100)}%`
}

/** 自治等级晋升条件的可读说明（工作台批准率单元格的悬停提示）。 */
export function buildPromoteReason(input: {
  recommendation: 'promote' | 'demote' | 'observe' | null
  recentCount: number
  recentApprovalRate: number | null
  promoteMinDecisions: number
  promoteRate: number
}): string {
  if (input.recommendation === 'promote') return '批准率已达标，在草稿中提高自治等级并重新发布后生效'
  return `晋升条件：近 ${input.promoteMinDecisions} 次批准率 ≥ ${Math.round(input.promoteRate * 100)}%（当前 ${input.recentCount} 次 · ${formatPercent(input.recentApprovalRate)}）`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 本地时间 HH:mm（同步条的「更新」时间）。 */
export function formatClock(at: number | Date): string {
  const date = at instanceof Date ? at : new Date(at)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 本地时间 MM-DD HH:mm（履历、待审批条目）。 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** UTC 日期键 YYYY-MM-DD → 图表横轴 M/D。 */
export function formatDayLabel(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date)
  return match ? `${Number(match[1])}/${Number(match[2])}` : date
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}
