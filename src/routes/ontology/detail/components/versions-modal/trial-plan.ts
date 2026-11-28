import type { ReleaseGateIssue, TrialRunResult, TrialSentinelResult } from '@/interfaces/ontology/model'

// 试跑结果与发布前检查的纯逻辑：脱敏、摘要计数、问题归组。展示组件只负责排版。

const SENSITIVE_KEY = /(?:password|passwd|pwd|secret|token|api[\s_-]?key|authorization|credential|cookie|session|private[\s_-]?key|client[\s_-]?secret|signature|recipient|e-?mail|phone|mobile|id[\s_-]?card|headers?)/i
const URL_VALUE = /\bhttps?:\/\/[^\s"'<>]+/gi
const EMAIL_VALUE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
const PHONE_VALUE = /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/g
const JWT_VALUE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g
const ACCESS_TOKEN_VALUE = /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,})\b/gi
const INLINE_SECRET_VALUE = /(\b(?:password|passwd|pwd|secret|token|api[\s_-]?key|authorization|credential)\b\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;，；]+)/gi

const MASKED_VALUE = '••••••（已隐藏）'
const MAX_STRING = 500
const MAX_ARRAY_ITEMS = 20
const MAX_OBJECT_KEYS = 40
const MAX_VALUE_DEPTH = 4

/** 试跑结果里的自由文本可能带地址、手机号、令牌，展示前统一打码。 */
export function redactTrialText(value: unknown): string {
  if (typeof value !== 'string') return String(value ?? '')
  const redacted = value
    .replace(JWT_VALUE, '[令牌已隐藏]')
    .replace(ACCESS_TOKEN_VALUE, '[凭据已隐藏]')
    .replace(INLINE_SECRET_VALUE, '$1[凭据已隐藏]')
    .replace(URL_VALUE, '[地址已隐藏]')
    .replace(EMAIL_VALUE, '[邮箱已隐藏]')
    .replace(PHONE_VALUE, '[手机号已隐藏]')
  return redacted.length > MAX_STRING ? `${redacted.slice(0, MAX_STRING)}…（已截断）` : redacted
}

/** 结构化值脱敏：敏感键整值打码，深嵌套折叠，超长数组/对象只留前若干项。 */
export function sanitizeTrialValue(value: unknown, key = '', depth = 0): unknown {
  if (SENSITIVE_KEY.test(key)) return MASKED_VALUE
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') return value
  if (typeof value === 'string') {
    const redacted = redactTrialText(value)
    return redacted.length > 180 ? `${redacted.slice(0, 180)}…（已截断）` : redacted
  }
  if (depth >= MAX_VALUE_DEPTH) return '[内容已折叠]'
  if (Array.isArray(value)) {
    const visible = value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeTrialValue(item, '', depth + 1))
    if (value.length > MAX_ARRAY_ITEMS) visible.push(`其余 ${value.length - MAX_ARRAY_ITEMS} 项已折叠`)
    return visible
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    const result: Record<string, unknown> = {}
    for (const [childKey, childValue] of entries.slice(0, MAX_OBJECT_KEYS)) result[childKey] = sanitizeTrialValue(childValue, childKey, depth + 1)
    if (entries.length > MAX_OBJECT_KEYS) result['…'] = `其余 ${entries.length - MAX_OBJECT_KEYS} 个字段已折叠`
    return result
  }
  return String(value)
}

export function safeJson(value: unknown, key = ''): string {
  return JSON.stringify(sanitizeTrialValue(value, key), null, 2)
}

/** 运行态冲突 / 效果值的一行文本：脱敏后序列化，过长截断。 */
export function runtimeValueText(value: unknown, fieldName = ''): string {
  const safe = sanitizeTrialValue(value, fieldName)
  if (typeof safe === 'string') return safe
  try {
    const serialized = JSON.stringify(safe)
    return serialized.length > 240 ? `${serialized.slice(0, 240)}…（已截断）` : serialized
  } catch {
    return redactTrialText(value)
  }
}

function plannedOf(sentinel: TrialSentinelResult): number {
  if (Number.isFinite(sentinel.plannedActions)) return Math.max(0, sentinel.plannedActions)
  return Array.isArray(sentinel.plannedActionSamples) ? sentinel.plannedActionSamples.length : 0
}

function sampleErrors(sentinel: TrialSentinelResult): number {
  const samples = Array.isArray(sentinel.plannedActionSamples) ? sentinel.plannedActionSamples : []
  return samples.reduce((sum, sample) => sum
    + (Array.isArray(sample.validationErrors) ? sample.validationErrors.length : 0)
    + (sample.errorMessage ? 1 : 0), 0)
}

export interface TrialPlanSummary {
  sentinels: number
  plannedActions: number
  samples: number
  validationErrors: number
  /** 响应声称执行了外部动作，或没有确认副作用已阻断 —— 不能当作安全试跑。 */
  unsafe: boolean
  unsafeReason: string | null
  sideEffectLabel: string
}

/** 动作计划摘要：安全结论、四个计数。 */
export function trialPlanSummary(result: TrialRunResult | undefined): TrialPlanSummary {
  const sentinels = Array.isArray(result?.sentinels) ? result!.sentinels : []
  const samples = sentinels.reduce((sum, item) => sum + (Array.isArray(item.plannedActionSamples) ? item.plannedActionSamples.length : 0), 0)
  const executed = typeof result?.actionsExecuted === 'number' && Number.isFinite(result.actionsExecuted) ? Math.max(0, result.actionsExecuted) : 0
  const policy = result?.sideEffects
  const policyMismatch = policy !== undefined && policy !== null && policy !== 'blocked'
  const unsafe = executed > 0 || policyMismatch
  return {
    sentinels: sentinels.length,
    plannedActions: sentinels.reduce((sum, item) => sum + plannedOf(item), 0),
    samples,
    validationErrors: sentinels.reduce((sum, item) => sum + (Array.isArray(item.errors) ? item.errors.length : 0) + sampleErrors(item), 0),
    unsafe,
    unsafeReason: executed > 0
      ? `响应报告已执行 ${executed} 个外部动作，不能视为安全试跑，请停止发布并核查。`
      : policyMismatch
        ? '响应没有确认副作用已被阻断，不能视为安全试跑，请停止发布并核查。'
        : null,
    sideEffectLabel: policy === 'blocked' ? '已阻断' : policyMismatch ? '异常：未确认阻断' : '按隔离试跑策略阻断',
  }
}

export const EFFECT_LABEL: Record<string, string> = {
  create_object: '创建对象',
  update_property: '更新属性',
  create_link: '创建关系',
  delete_link: '删除关系',
  notification: '发送通知',
  webhook: '调用 Webhook',
}

const PROPERTY_MAPPING_CODES = new Set(['mapping_property_missing', 'link_mapping_property_missing'])

export const MAPPING_CODES = new Set([
  ...PROPERTY_MAPPING_CODES,
  'trial_object_mapping_required',
  'object_type_mapping_required',
  'link_type_mapping_required',
  'mapping_dataset_missing',
  'mapping_field_mapping_invalid',
  'mapping_object_type_not_found',
  'link_mapping_endpoint_missing',
  'link_mapping_field_mapping_invalid',
  'link_mapping_type_not_found',
  'link_mapping_source_object_mapping_missing',
  'link_mapping_target_object_mapping_missing',
])

export interface ReleaseIssueGroup {
  key: string
  title: string
  subtitle: string
  issues: ReleaseGateIssue[]
  fields: string[]
}

/** 发布门禁问题按本体元素归组：同一个 targetId 的问题折叠成一条。 */
export function groupReleaseIssues(issues: readonly ReleaseGateIssue[]): ReleaseIssueGroup[] {
  const groups = new Map<string, ReleaseIssueGroup>()
  issues.forEach((issue, index) => {
    const key = issue.targetId || `${issue.kind}:${issue.id || issue.name || issue.code}:${index}`
    const title = issue.targetName || issue.name || (
      issue.kind === 'trialRun' ? '隔离试跑' : issue.kind === 'version' ? '版本基线' : '发布条件'
    )
    const kindLabel = issue.kind === 'linkMapping' || issue.kind === 'linkType'
      ? '实体关系'
      : issue.kind === 'mapping' || issue.kind === 'objectType' ? '对象实体' : '发布门禁'
    const subtitle = issue.name && issue.name !== title && MAPPING_CODES.has(issue.code)
      ? `${kindLabel} · 映射 ${issue.name}`
      : kindLabel
    const existing = groups.get(key)
    if (existing) {
      existing.issues.push(issue)
      if (issue.field && PROPERTY_MAPPING_CODES.has(issue.code) && !existing.fields.includes(issue.field)) existing.fields.push(issue.field)
      return
    }
    groups.set(key, {
      key,
      title,
      subtitle,
      issues: [issue],
      fields: issue.field && PROPERTY_MAPPING_CODES.has(issue.code) ? [issue.field] : [],
    })
  })
  return [...groups.values()]
}

/** 试跑门禁失败时的问题清单：有的接口把问题放在 errors 的 details 里。 */
export function issueMessages(errors: unknown): Array<{ message: string; code?: string }> {
  if (!Array.isArray(errors)) return []
  return errors
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({ message: redactTrialText(item.message ?? ''), code: typeof item.code === 'string' ? item.code : undefined }))
    .filter((item) => item.message)
}
