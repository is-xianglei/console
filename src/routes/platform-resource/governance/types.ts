export interface RecordBase {
  id: string
  name: string
  description: string
}

export interface Change {
  action: string
  note: string
  at: string
}

export const scopeLabels = {
  workspace: '当前工作区',
  production: '生产空间',
  quality: '质量域',
} as const
export type PolicyScope = keyof typeof scopeLabels

export const operationLabels = {
  'equipment.write': '写入设备参数',
  'data.export': '导出质量数据',
  'model.invoke': '调用回退模型',
  'app.publish': '发布应用',
} as const
export type PolicyOperation = keyof typeof operationLabels

export const decisionLabels = {
  approval: '需要审批',
  deny: '阻断',
  limit: '限流',
  allow: '允许',
} as const
export type PolicyDecision = keyof typeof decisionLabels

export interface Policy extends RecordBase {
  kind: 'policies'
  owner: string
  status: 'active' | 'draft' | 'paused'
  scope: PolicyScope | 'all'
  operation: PolicyOperation
  decision: PolicyDecision
  priority: number
  matches: number
  version: number
  history: Change[]
}

export const evaluationSuites = {
  equipment: '设备诊断样本',
  quality: '质量根因样本',
  scheduling: '排程约束样本',
} as const
export type EvaluationSuite = keyof typeof evaluationSuites
export type EvaluationVersion = 'v2.3.0' | 'v2.4.1' | 'v2.5.0'

export interface EvaluationCase {
  id: string
  name: string
  passed: Record<EvaluationVersion, boolean>
}

export interface EvaluationRun {
  baseline: EvaluationVersion
  target: EvaluationVersion
  at: string
}

export interface Evaluation extends RecordBase {
  kind: 'evaluations'
  owner: string
  suite: EvaluationSuite
  runs: EvaluationRun[]
}

export interface Risk extends RecordBase {
  kind: 'risks'
  severity: 'high' | 'medium' | 'low'
  status: 'open' | 'investigating' | 'closed' | 'dismissed'
  source: string
  assignee: string
  detectedAt: string
  policyId: string
  traceId: string
  history: Change[]
}

export interface TraceSpan {
  name: string
  kind: 'agent' | 'model' | 'skill' | 'mcp' | 'guard'
  start: number
  duration: number
  status: 'success' | 'retry' | 'failed'
  note: string
}

export interface Trace extends RecordBase {
  kind: 'traces'
  source: string
  status: 'success' | 'partial' | 'failed'
  at: string
  tokens: number
  cost: number
  spans: TraceSpan[]
}

export interface Audit extends RecordBase {
  kind: 'audits'
  action: 'publish' | 'grant' | 'update' | 'deny'
  actor: string
  object: string
  at: string
  source: string
  changes: { field: string; before: string; after: string }[]
  related?: { resource: 'policies' | 'risks'; id: string }
}

export interface Quota extends RecordBase {
  kind: 'quotas'
  dimension: 'workspace' | 'department' | 'model'
  owner: string
  budget: number
  spent: number
  warning: number
  limit: number
  history: Change[]
}

export interface TraceView {
  name: string
  status: string
  search: string
}

export interface GovernanceData {
  policies: Policy[]
  evaluations: Evaluation[]
  risks: Risk[]
  traces: Trace[]
  audits: Audit[]
  quotas: Quota[]
  traceViews: TraceView[]
}

export type GovernanceRecord = Policy | Evaluation | Risk | Trace | Audit | Quota
export type EditableRecord = Policy | Evaluation | Risk | Quota
