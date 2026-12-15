import { evaluationCases } from './fixtures'
import type { EvaluationRun, EvaluationSuite, Policy, PolicyOperation, PolicyScope, Quota, Risk, Trace } from './types'

export const evaluationVersions = ['v2.3.0', 'v2.4.1', 'v2.5.0'] as const

export function simulatePolicy(policies: Policy[], scope: PolicyScope, operation: PolicyOperation, includeId?: string) {
  return policies
    .filter((policy) => (policy.status === 'active' || (policy.status === 'draft' && policy.id === includeId))
      && policy.operation === operation && (policy.scope === 'all' || policy.scope === scope))
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
}

export function compareEvaluation(suite: EvaluationSuite, run: Pick<EvaluationRun, 'baseline' | 'target'>) {
  const cases = evaluationCases[suite].map((sample) => ({
    id: sample.id,
    name: sample.name,
    baseline: sample.passed[run.baseline],
    target: sample.passed[run.target],
  }))
  return {
    cases,
    baselinePassed: cases.filter((sample) => sample.baseline).length,
    targetPassed: cases.filter((sample) => sample.target).length,
    regressions: cases.filter((sample) => sample.baseline && !sample.target).length,
  }
}

export const riskActions = {
  claim: { label: '认领事件', status: 'investigating' },
  escalate: { label: '升级为高风险' },
  close: { label: '关闭事件', status: 'closed' },
  dismiss: { label: '标记为误报', status: 'dismissed' },
} as const
export type RiskAction = keyof typeof riskActions

export function availableRiskActions(risk: Risk): RiskAction[] {
  if (risk.status === 'closed' || risk.status === 'dismissed') return []
  const actions: RiskAction[] = risk.status === 'open' ? ['claim'] : []
  if (risk.severity !== 'high') actions.push('escalate')
  if (risk.status === 'investigating') actions.push('close')
  actions.push('dismiss')
  return actions
}

export function updateRisk(risk: Risk, action: RiskAction, reason: string, actor: string, at: string): Risk | null {
  if (!availableRiskActions(risk).includes(action) || (action !== 'claim' && !reason.trim())) return null
  const change = riskActions[action]
  return {
    ...risk,
    status: 'status' in change ? change.status : risk.status,
    severity: action === 'escalate' ? 'high' : risk.severity,
    assignee: action === 'claim' ? actor : risk.assignee,
    history: [{ action: change.label, note: reason.trim() || `${actor} 开始调查`, at }, ...risk.history],
  }
}

export function traceDuration(trace: Trace) {
  return Math.max(0, ...trace.spans.map((span) => span.start + span.duration))
}

export function quotaUsage(quota: Quota) {
  return quota.spent / quota.budget * 100
}

export function quotaStatus(quota: Quota) {
  const usage = quotaUsage(quota)
  if (usage >= quota.limit) return 'limited'
  if (usage >= quota.warning) return 'warning'
  return 'normal'
}

export function quotaForecast(quota: Quota, elapsedDays: number, cycleDays: number) {
  if (!Number.isInteger(elapsedDays) || !Number.isInteger(cycleDays) || elapsedDays < 1 || cycleDays < elapsedDays || cycleDays > 366) return null
  return (quota.spent / elapsedDays) * cycleDays
}

const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', minimumFractionDigits: 0 })
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export const formatNumber = (value: number) => numbers.format(value)
export const formatMoney = (value: number) => currency.format(value)
export const formatWhen = (value: string) => dateFormat.format(new Date(value))
export const formatDuration = (ms: number) => ms >= 1000 ? `${formatNumber(ms / 1000)} s` : `${ms} ms`

export function makeCsv(headers: string[], rows: (string | number)[][]) {
  const escape = (value: string | number) => {
    let text = String(value)
    // 避免用户输入被电子表格识别为公式。
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  return '\uFEFF' + [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n')
}
