import type { ReleaseGateIssue, TrialActionEffect, TrialActionSample, TrialRunResult, TrialSentinelResult } from '@/interfaces/ontology/model'

// 试跑结果与发布前检查的纯逻辑：脱敏、摘要计数、问题归组。展示组件只负责排版。

const SENSITIVE_KEY = /(?:password|passwd|pwd|secret|token|api[\s_-]?key|authorization|credential|cookie|session|private[\s_-]?key|client[\s_-]?secret|signature|recipient|e-?mail|phone|mobile|id[\s_-]?card|headers?|body|url|endpoint)/i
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
  if (Number.isFinite(sentinel.planned_actions)) return Math.max(0, sentinel.planned_actions)
  return Array.isArray(sentinel.planned_action_samples) ? sentinel.planned_action_samples.length : 0
}

function sampleErrors(sentinel: TrialSentinelResult): number {
  const samples = Array.isArray(sentinel.planned_action_samples) ? sentinel.planned_action_samples : []
  return samples.reduce((sum, sample) => sum
    + (Array.isArray(sample.validation_errors) ? sample.validation_errors.length : 0)
    + (sample.error_message ? 1 : 0), 0)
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
  const samples = sentinels.reduce((sum, item) => sum + (Array.isArray(item.planned_action_samples) ? item.planned_action_samples.length : 0), 0)
  const executed = typeof result?.actions_executed === 'number' && Number.isFinite(result.actions_executed) ? Math.max(0, result.actions_executed) : 0
  const policy = result?.side_effects
  const policyMismatch = policy !== undefined && policy !== null && policy !== 'blocked'
  const unsafe = executed > 0 || policyMismatch
  return {
    sentinels: sentinels.length,
    plannedActions: sentinels.reduce((sum, item) => sum + plannedOf(item), 0),
    samples,
    validationErrors: sentinels.reduce((sum, item) => sum + (Array.isArray(item.errors) ? item.errors.length : 0) + sampleErrors(item), 0),
    unsafe,
    unsafeReason: executed > 0
      ? `响应报告已执行 ${executed} 个外部动作，不能把本次结果视为安全试跑，请停止发布并核查。`
      : policyMismatch
        ? '响应没有确认副作用已被阻断，不能把本次结果视为安全试跑，请停止发布并核查。'
        : null,
    sideEffectLabel: policy === 'blocked' ? '已阻断' : policyMismatch ? '异常：响应未确认阻断' : '按隔离试跑策略阻断',
  }
}

/** 样本的目标实例：有直接目标用它，否则取匹配上下文里第一个实例 ID。 */
export function sampleTarget(sample: Pick<TrialActionSample, 'target_instance_id' | 'match'>): string | null {
  if (sample.target_instance_id) return sample.target_instance_id
  return Object.values(sample.match ?? {}).find((value) => typeof value === 'string') ?? null
}

/** 「目标与匹配上下文」块的内容（照参考 TrialActionPlanReview 的 ActionSample）。 */
export function sampleContext(sample: Pick<TrialActionSample, 'target_instance_id' | 'match'>): { target_instance_id: string | null; match: Record<string, string> } {
  return { target_instance_id: sampleTarget(sample), match: sample.match ?? {} }
}

/** 每个效果的提交状态：试跑只预览；响应把效果标成已提交属于异常。 */
export function effectCommitBadge(effect: { committed?: unknown }): { label: string; tone: 'success' | 'error' } {
  return effect.committed === true
    ? { label: '响应异常：标记为已提交', tone: 'error' }
    : { label: '仅预览 · 未提交', tone: 'success' }
}

/** 哨兵激活状态（照参考 activationLabel）。 */
export function activationLabel(value: string | null | undefined): string {
  if (value === 'active') return '已激活'
  if (value === 'muted') return '已静默'
  if (value === 'disabled') return '已停用'
  return value ? redactTrialText(value) : '状态未报告'
}

/** 样本的触发边（照参考 edgeLabel）。 */
export function edgeLabel(value: string | null | undefined): string {
  if (value === 'enter') return '进入条件'
  if (value === 'leave') return '离开条件'
  return value ? redactTrialText(value) : '触发边未报告'
}

export const EFFECT_LABEL: Record<string, string> = {
  create_object: '创建对象',
  update_property: '更新属性',
  create_link: '创建关系',
  delete_link: '删除关系',
  notification: '发送通知',
  webhook: '调用 Webhook',
}

/** 动作计划的展示上限（照参考 TrialActionPlanReview）：超出的折叠并提示条数。 */
export const TRIAL_PLAN_LIMITS = { sentinels: 20, samplesPerSentinel: 25, effectsPerSample: 12 } as const

/** 目标实例 ID：打码后过长的掐头去尾（照参考 displayId）。 */
export function displayTrialId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '无直接目标'
  const clean = redactTrialText(value.trim())
  return clean.length > 34 ? `${clean.slice(0, 18)}…${clean.slice(-8)}` : clean
}

/** 效果明细按类型分别展示（照参考 TrialActionPlanReview 的 EffectDetail）。 */
export type EffectDetail =
  | { kind: 'lines'; lines: string[]; safe: string }
  | { kind: 'property'; property: string; oldValue: string; newValue: string }
  | { kind: 'object'; line: string; json: string }
  | { kind: 'raw'; json: string }

/** 后端效果里还有渠道、请求方式等字段，类型里没声明，这里按宽松结构读。 */
type LooseEffect = TrialActionEffect & { channel?: unknown; method?: unknown; target_validation?: unknown }

export function effectDetail(effect: TrialActionEffect): EffectDetail {
  const loose = effect as LooseEffect
  const text = (value: unknown) => redactTrialText(typeof value === 'string' && value ? value : '未报告')
  switch (effect.type) {
    case 'notification':
      return {
        kind: 'lines',
        lines: [`通知渠道：${text(loose.channel)}`, '收件人与消息正文：已隐藏'],
        safe: '安全结果：未投递通知',
      }
    case 'webhook':
      return {
        kind: 'lines',
        lines: [
          `请求方式：${text(loose.method)}`,
          '目标地址、请求体与请求头：已隐藏',
          `校验范围：${loose.target_validation === 'syntax_only_dns_deferred' ? '仅语法；DNS 已延后' : '预览校验'}`,
        ],
        safe: '安全结果：未建立网络连接',
      }
    case 'update_property': {
      const property = effect.property ?? ''
      return {
        kind: 'property',
        property: text(property),
        oldValue: safeJson(effect.old_value, property),
        newValue: safeJson(effect.new_value, property),
      }
    }
    case 'create_object':
      return {
        kind: 'object',
        line: `对象类型：${text(effect.target_object_type_id)}；计划实例：${displayTrialId(effect.target_instance_id)}`,
        json: safeJson(effect.new_value),
      }
    case 'create_link':
    case 'delete_link':
      return {
        kind: 'lines',
        lines: [
          `关系类型：${text(effect.link_type_id)}`,
          ...(effect.new_value !== undefined ? [`计划目标：${displayTrialId(effect.new_value)}`] : []),
          ...(effect.old_value !== undefined ? [`预计影响：${redactTrialText(effect.old_value)} 条`] : []),
        ],
        safe: '安全结果：未写入关系',
      }
    default:
      return { kind: 'raw', json: safeJson(effect) }
  }
}

/**
 * 效果的描述：通知的描述里带收件人与正文，和「已隐藏」矛盾，不展示；其余打码后展示。
 */
export function effectDescription(effect: TrialActionEffect): string | null {
  if (effect.type === 'notification' || !effect.description) return null
  return redactTrialText(effect.description)
}

export const PROPERTY_MAPPING_CODES = new Set(['mapping_property_missing', 'link_mapping_property_missing'])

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
    const key = issue.target_id || `${issue.kind}:${issue.id || issue.name || issue.code}:${index}`
    const title = issue.target_name || issue.name || (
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

/** 发布失败的一句话（照参考 concisePromotionError）：确认时门禁变了（details.errors），归纳成「仍有 N 项未满足」。 */
export function concisePromotionError(error: unknown): string {
  const details = error && typeof error === 'object' ? (error as { details?: unknown }).details : undefined
  const errors = details && typeof details === 'object' ? (details as { errors?: unknown }).errors : undefined
  if (Array.isArray(errors)) return `发布条件在确认过程中发生变化，当前仍有 ${errors.length} 项未满足，请关闭后重新检查。`
  return error instanceof Error && error.message ? error.message : '发布失败，请重新检查后再试。'
}

/** 试跑门禁失败时的问题清单：有的接口把问题放在 errors 的 details 里。 */
export function issueMessages(errors: unknown): Array<{ message: string; code?: string }> {
  if (!Array.isArray(errors)) return []
  return errors
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({ message: redactTrialText(item.message ?? ''), code: typeof item.code === 'string' ? item.code : undefined }))
    .filter((item) => item.message)
}
