import type { GovernanceResource } from '@/constants/governance'
import { compareEvaluation, formatDuration, formatMoney, formatNumber, formatWhen, quotaStatus, quotaUsage, traceDuration } from './model'
import { evaluationCases } from './fixtures'
import { decisionLabels, evaluationSuites, operationLabels, scopeLabels, type GovernanceData, type GovernanceRecord } from './types'

type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral'
export interface Status {
  label: string
  color: Tone
}

export const allScopes = { all: '所有空间', ...scopeLabels } as const
export const dimensions = { workspace: '工作区', department: '部门', model: '模型' } as const
export const riskSeverities = { high: '高风险', medium: '中风险', low: '低风险' } as const
export const auditActions = { publish: '发布', grant: '授权', update: '配置变更', deny: '阻断' } as const

const statusOptions = {
  policies: { active: { label: '已生效', color: 'success' }, draft: { label: '草稿', color: 'neutral' }, paused: { label: '已停用', color: 'warning' } },
  evaluations: { ready: { label: '已评测', color: 'success' }, regression: { label: '有回归', color: 'warning' }, pending: { label: '待评测', color: 'neutral' } },
  risks: { open: { label: '待认领', color: 'warning' }, investigating: { label: '处理中', color: 'info' }, closed: { label: '已关闭', color: 'success' }, dismissed: { label: '误报', color: 'neutral' }, high: { label: '高风险待处置', color: 'error' } },
  traces: { success: { label: '成功', color: 'success' }, partial: { label: '部分完成', color: 'warning' }, failed: { label: '失败', color: 'error' } },
  audits: { publish: { label: auditActions.publish, color: 'info' }, grant: { label: auditActions.grant, color: 'success' }, update: { label: auditActions.update, color: 'neutral' }, deny: { label: auditActions.deny, color: 'warning' } },
  quotas: { normal: { label: '正常', color: 'success' }, warning: { label: '达到告警线', color: 'warning' }, limited: { label: '达到限流线', color: 'error' } },
} satisfies Record<GovernanceResource, Record<string, Status>>

export const pages = {
  policies: { section: '策略与风险', description: '管理 Agent 的行为规则、适用范围与处置方式，在启用前验证策略命中。', listTitle: '策略清单', columns: ['作用域', '处置方式', '优先级'], statusLabel: '状态', action: '新建策略' },
  evaluations: { section: '策略与风险', description: '用同一组基准样本比较 Agent 版本，定位结果退化的场景。', listTitle: '基准评测集', columns: ['样本数', '最新通过率', '最近对比'], statusLabel: '状态', action: '新建评测集' },
  risks: { section: '策略与风险', description: '跟踪风险的调查与处置，查看相关的护栏规则、运行记录和事件时间线。', listTitle: '事件队列', columns: ['风险等级', '负责人', '发现时间'], statusLabel: '状态', action: '登记事件' },
  traces: { section: '可观测性', description: '从 Agent 的端到端调用中定位重试、失败节点与耗时瓶颈。', listTitle: '调用记录', columns: ['来源', '耗时', 'Tokens'], statusLabel: '结果', action: '保存视图' },
  audits: { section: '可观测性', description: '按主体、动作或资源检索审计记录，核对操作来源与字段变更。', listTitle: '审计记录', columns: ['操作者', '关联资源', '发生时间'], statusLabel: '动作', action: '导出 CSV' },
  quotas: { section: '可观测性', description: '检查各维度的预算用量、告警阈值和预计消耗。', listTitle: '配额清单', columns: ['维度', '月度预算', '已用比例'], statusLabel: '状态', action: '新建配额' },
} satisfies Record<GovernanceResource, {
  section: string
  description: string
  listTitle: string
  columns: string[]
  statusLabel: string
  action: string
}>

export function filterOptions(resource: GovernanceResource) {
  return [{ value: 'all', label: resource === 'audits' ? '全部动作' : '全部状态' }, ...Object.entries(statusOptions[resource]).map(([value, status]) => ({ value, label: status.label }))]
}

export function statusKey(record: GovernanceRecord) {
  switch (record.kind) {
    case 'policies':
    case 'risks':
    case 'traces':
      return record.status
    case 'audits':
      return record.action
    case 'quotas':
      return quotaStatus(record)
    case 'evaluations': {
      const latest = record.runs[0]
      if (!latest) return 'pending'
      return compareEvaluation(record.suite, latest).regressions ? 'regression' : 'ready'
    }
  }
}

export function recordStatus(record: GovernanceRecord) {
  const options: Record<string, Status> = statusOptions[record.kind]
  return options[statusKey(record)]!
}

export function recordColumns(record: GovernanceRecord): (string | number)[] {
  switch (record.kind) {
    case 'policies':
      return [allScopes[record.scope], decisionLabels[record.decision], record.priority]
    case 'evaluations': {
      const latest = record.runs[0]
      const comparison = latest && compareEvaluation(record.suite, latest)
      return [evaluationCases[record.suite].length, comparison ? `${formatNumber(comparison.targetPassed / comparison.cases.length * 100)}%` : '—', latest ? formatWhen(latest.at) : '—']
    }
    case 'risks':
      return [riskSeverities[record.severity], record.assignee || '未分配', formatWhen(record.detectedAt)]
    case 'traces':
      return [record.source, formatDuration(traceDuration(record)), formatNumber(record.tokens)]
    case 'audits':
      return [record.actor, record.object, formatWhen(record.at)]
    case 'quotas':
      return [dimensions[record.dimension], formatMoney(record.budget), `${formatNumber(quotaUsage(record))}%`]
  }
}

export function riskNeedsAction(risk: GovernanceData['risks'][number]) {
  return risk.status === 'open' || risk.status === 'investigating'
}

export function filterRecords(records: GovernanceRecord[], query: string, filter: string) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  return records.filter((record) => {
    const statusMatch = filter === 'all' || (filter === 'high'
      ? record.kind === 'risks' && riskNeedsAction(record) && record.severity === 'high'
      : statusKey(record) === filter)
    if (!statusMatch) return false
    const fields: string[] = []
    if ('owner' in record) fields.push(record.owner)
    if ('source' in record) fields.push(record.source)
    if (record.kind === 'policies') fields.push(operationLabels[record.operation])
    if (record.kind === 'evaluations') fields.push(evaluationSuites[record.suite])
    if (record.kind === 'risks') fields.push(record.policyId, record.traceId)
    const haystack = [record.id, record.name, record.description, recordStatus(record).label, ...recordColumns(record), ...fields].join(' ').toLocaleLowerCase()
    return terms.every((term) => haystack.includes(term))
  })
}

export interface Metric {
  label: string
  value: number | string
  icon: string
  filter?: string
  color?: Tone
}

export function metricsFor(data: GovernanceData, key: GovernanceResource): Metric[] {
  switch (key) {
    case 'policies':
      return [
        { label: '已生效', value: data.policies.filter((item) => item.status === 'active').length, filter: 'active', icon: 'shield-check', color: 'success' },
        { label: '草稿', value: data.policies.filter((item) => item.status === 'draft').length, filter: 'draft', icon: 'file-pen-line' },
        { label: '已停用', value: data.policies.filter((item) => item.status === 'paused').length, filter: 'paused', icon: 'pause', color: 'warning' },
        { label: '示例命中次数', value: data.policies.reduce((sum, item) => sum + item.matches, 0), icon: 'target' },
      ]
    case 'evaluations':
      return [
        { label: '评测集总数', value: data.evaluations.length, filter: 'all', icon: 'flask-conical' },
        { label: '可用样本', value: new Set(data.evaluations.flatMap((item) => evaluationCases[item.suite].map((sample) => sample.id))).size, icon: 'layers' },
        { label: '待评测', value: data.evaluations.filter((item) => !item.runs.length).length, filter: 'pending', icon: 'hourglass' },
        { label: '有回归', value: data.evaluations.filter((item) => statusKey(item) === 'regression').length, filter: 'regression', icon: 'trending-down', color: 'warning' },
      ]
    case 'risks':
      return [
        { label: '待认领', value: data.risks.filter((item) => item.status === 'open').length, filter: 'open', icon: 'inbox', color: 'warning' },
        { label: '处理中', value: data.risks.filter((item) => item.status === 'investigating').length, filter: 'investigating', icon: 'activity', color: 'info' },
        { label: '高风险待处置', value: data.risks.filter((item) => item.severity === 'high' && riskNeedsAction(item)).length, filter: 'high', icon: 'triangle-alert', color: 'error' },
        { label: '已关闭', value: data.risks.filter((item) => item.status === 'closed').length, filter: 'closed', icon: 'circle-check', color: 'success' },
      ]
    case 'traces': {
      const count = data.traces.length
      return [
        { label: '追踪记录', value: count, filter: 'all', icon: 'route' },
        { label: '成功率', value: count ? `${formatNumber(data.traces.filter((item) => item.status === 'success').length / count * 100)}%` : '—', filter: 'success', icon: 'circle-check', color: 'success' },
        { label: '平均耗时', value: count ? formatDuration(Math.round(data.traces.reduce((sum, item) => sum + traceDuration(item), 0) / count)) : '—', icon: 'timer' },
        { label: '调用成本', value: formatMoney(data.traces.reduce((sum, item) => sum + item.cost, 0)), icon: 'wallet' },
      ]
    }
    case 'audits':
      return [
        { label: '事件总量', value: data.audits.length, filter: 'all', icon: 'scroll-text' },
        { label: '配置变更', value: data.audits.filter((item) => item.action === 'update').length, filter: 'update', icon: 'file-diff' },
        { label: '发布事件', value: data.audits.filter((item) => item.action === 'publish').length, filter: 'publish', icon: 'upload', color: 'info' },
        { label: '阻断事件', value: data.audits.filter((item) => item.action === 'deny').length, filter: 'deny', icon: 'shield-alert', color: 'warning' },
      ]
    case 'quotas': {
      const workspace = data.quotas.filter((item) => item.dimension === 'workspace')
      return [
        { label: '工作区预算合计', value: formatMoney(workspace.reduce((sum, item) => sum + item.budget, 0)), icon: 'wallet' },
        { label: '工作区已用合计', value: formatMoney(workspace.reduce((sum, item) => sum + item.spent, 0)), icon: 'chart-no-axes-column' },
        { label: '达到告警线', value: data.quotas.filter((item) => quotaStatus(item) === 'warning').length, filter: 'warning', icon: 'bell', color: 'warning' },
        { label: '达到限流线', value: data.quotas.filter((item) => quotaStatus(item) === 'limited').length, filter: 'limited', icon: 'gauge', color: 'error' },
      ]
    }
  }
}
