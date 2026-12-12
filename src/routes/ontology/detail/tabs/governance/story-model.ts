// 治理叙事拼装（参照 OpenOntology storyModel.ts）：把待审批条目、哨兵触发、哨兵定义、动作定义、执行日志
// 组合成「起因 → 判定 → 后果」，以及工作台的行与执行履历。全部是纯函数，可单测。
// 字段名以 console 的 interfaces/ontology/model.ts 为准；入参只声明用到的字段，测试可以只构造最小对象。

import type {
  ActionEffect,
  ActionRule,
  AutonomyActionStat,
  SentinelConditionRow,
} from '@/interfaces/ontology/model'

export interface PendingLogLike {
  id: number
  action_id: string
  action_name?: string | null
  object_type_id?: string | null
  object_instance_id?: string | null
  parameters?: Record<string, unknown> | null
  actor_id?: string | null
  executed_at?: string | null
  object_type_name?: string | null
  object_instance_label?: string | null
  /** sentinel:<sentinelId> | manual | assistant */
  trigger_source?: string | null
  effects?: ActionEffect[] | null
}

export interface FiringLike {
  id: number
  sentinel_id: string
  sentinel_name: string
  status: string
  match_count: number
  matches?: Array<Record<string, string>> | null
  entered?: string[] | null
  action_results?: Array<{ log_id?: number | null } | null> | null
  duration_ms?: number | null
  created_at?: string | null
}

export interface SentinelLike {
  id: string
  name?: string
  display_name?: string
  bindings?: Array<{ alias: string; object_type_id: string }> | null
  links?: Array<{ from: string; link_type_id: string; to: string }> | null
  condition?: string | null
  condition_rows?: SentinelConditionRow[] | null
  condition_logic?: 'and' | 'or' | null
  action_ids?: string[] | null
  muted?: boolean
  enabled?: boolean
}

export interface ActionDefLike {
  id: string
  name?: string
  display_name?: string
  description?: string | null
  rules?: ActionRule[] | null
}

export type SentinelState = 'online' | 'muted' | 'disabled'

export function sentinelState(sentinel: { muted?: boolean; enabled?: boolean }): SentinelState {
  if (sentinel.enabled === false) return 'disabled'
  return sentinel.muted ? 'muted' : 'online'
}

export const SENTINEL_STATE_LABEL: Record<SentinelState, string> = {
  online: '在线',
  muted: '影子',
  disabled: '停用',
}

/** 待审批 ↔ 触发它的哨兵触发记录：经 actionResults[].logId 硬关联。 */
export function findTriggerFiring<F extends FiringLike>(log: Pick<PendingLogLike, 'id'>, firings: F[]): F | null {
  return firings.find((firing) => (firing.action_results ?? []).some((result) => result?.log_id === log.id)) ?? null
}

/** 触发记录命中的实例（去重、保持出现顺序），分为新进入与持续命中。 */
export function firingMatchedInstanceIds(firing: Pick<FiringLike, 'matches' | 'entered'>): { entered: string[]; others: string[] } {
  const seen = new Set<string>()
  const all: string[] = []
  for (const match of firing.matches ?? []) {
    for (const id of Object.values(match ?? {})) {
      if (id && !seen.has(id)) {
        seen.add(id)
        all.push(id)
      }
    }
  }
  const entered = new Set((firing.entered ?? []).filter(Boolean))
  return {
    entered: all.filter((id) => entered.has(id)),
    others: all.filter((id) => !entered.has(id)),
  }
}

/** 待审批的叙事上下文：触发记录（硬关联）→ 哨兵（触发记录优先，triggerSource、动作绑定兜底）→ 动作定义。 */
export function resolvePendingContext<F extends FiringLike, S extends SentinelLike, A extends ActionDefLike>(
  log: PendingLogLike,
  firings: F[],
  sentinels: S[],
  actions: A[],
): { firing: F | null; sentinel: S | null; actionDef: A | null } {
  const firing = findTriggerFiring(log, firings)
  const sourceSentinelId = log.trigger_source?.startsWith('sentinel:') ? log.trigger_source.slice('sentinel:'.length) : null
  const sentinelId = firing?.sentinel_id ?? sourceSentinelId
  const sentinel = (sentinelId ? sentinels.find((item) => item.id === sentinelId) : undefined)
    ?? (log.trigger_source === 'manual' ? undefined : sentinels.find((item) => (item.action_ids ?? []).includes(log.action_id)))
    ?? null
  const actionDef = actions.find((item) => item.id === log.action_id) ?? null
  return { firing, sentinel, actionDef }
}

/* ═══ 治理工作台：以动作为行，并联待审批与绑定哨兵 ═══ */

export type AutonomyLike = Pick<
  AutonomyActionStat,
  'action_id' | 'action_name' | 'level' | 'sentinels' | 'decisions' | 'auto_runs' | 'recommendation' | 'recommendation_reason' | 'thresholds'
>

export interface OperationsSentinelView {
  id: string
  name: string
  status: SentinelState
  recentHits: number
}

export interface OperationsRow<S extends AutonomyLike = AutonomyLike, P extends PendingLogLike = PendingLogLike> {
  stat: S
  pendings: P[]
  sentinelViews: OperationsSentinelView[]
}

/** 工作台行：有待审批的动作排前（先处理要裁决的），其余保持原顺序；哨兵命中数为近期触发 matchCount 之和。 */
export function buildOperationsRows<S extends AutonomyLike, P extends PendingLogLike>(input: {
  autonomy: S[]
  pending: P[]
  firings: Array<Pick<FiringLike, 'sentinel_id' | 'match_count'>>
}): Array<OperationsRow<S, P>> {
  const rows = input.autonomy.map((stat) => ({
    stat,
    pendings: input.pending.filter((log) => log.action_id === stat.action_id),
    sentinelViews: stat.sentinels.map((item) => ({
      id: item.id,
      name: item.name,
      status: sentinelState(item),
      recentHits: input.firings
        .filter((firing) => firing.sentinel_id === item.id)
        .reduce((sum, firing) => sum + (firing.match_count || 0), 0),
    })),
  }))
  // sort 是稳定排序，同组内保持后端顺序
  return rows.sort((a, b) => Number(b.pendings.length > 0) - Number(a.pendings.length > 0))
}

const OP_LABEL: Record<string, string> = {
  '>=': '≥', '<=': '≤', '>': '>', '<': '<', '==': '=', '=': '=', '!=': '≠', '<>': '≠', contains: '包含',
}

/** 条件可读化：优先结构化 conditionRows，兜底原始表达式。 */
export function buildConditionSentence(sentinel: Pick<SentinelLike, 'condition' | 'condition_rows' | 'condition_logic'> | null | undefined): string {
  const rows = sentinel?.condition_rows ?? []
  if (rows.length) {
    const joiner = sentinel?.condition_logic === 'or' ? ' 或 ' : ' 且 '
    return rows.map((row) => {
      const left = row.left_prop ? (row.left_alias ? `${row.left_alias}.${row.left_prop}` : row.left_prop) : ''
      const op = OP_LABEL[row.op] ?? row.op ?? '?'
      const right = row.right_kind === 'property' && row.right_prop
        ? `${row.right_alias ? `${row.right_alias}.` : ''}${row.right_prop}`
        : String(row.right_value ?? '')
      return `${left} ${op} ${right}`.trim()
    }).filter(Boolean).join(joiner)
  }
  return sentinel?.condition?.trim() || '未配置条件'
}

/** 绑定可读化：监听哪些对象、经由几条关系。 */
export function buildBindingSentence(
  sentinel: Pick<SentinelLike, 'bindings' | 'links'> | null | undefined,
  typeName: (objectTypeId: string) => string,
): string {
  const bindings = sentinel?.bindings ?? []
  if (!bindings.length) return '未配置监听对象'
  const names = [...new Set(bindings.map((binding) => typeName(binding.object_type_id)))]
  const linkCount = (sentinel?.links ?? []).length
  return `监听 ${names.join('、')}${linkCount ? `，经由 ${linkCount} 条关系关联` : ''}`
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/**
 * 消息模板预渲染：{{object.x}} 取实例属性、{{params.x}} 取动作参数，
 * console 的模板多为 {{x}}，按「参数优先、实例属性兜底」取值；缺值保留占位。
 */
export function renderMessageTemplate(
  template: string,
  ctx: { object?: Record<string, unknown> | null; params?: Record<string, unknown> | null },
): string {
  const empty = (value: unknown) => value === null || value === undefined || value === ''
  return template.replace(/\{\{\s*(?:(object|params)\.)?([\w-]+)\s*\}\}/g, (raw, scope: string | undefined, key: string) => {
    let value: unknown
    if (scope === 'object') value = ctx.object?.[key]
    else if (scope === 'params') value = ctx.params?.[key]
    else value = empty(ctx.params?.[key]) ? ctx.object?.[key] : ctx.params?.[key]
    return empty(value) ? raw : stringify(value)
  })
}

export interface EffectPreviewItem {
  type: string
  sentence: string
  detail?: string
}

const CHANNEL_LABEL: Record<string, string> = {
  email: '邮件',
  sms: '短信',
  push: '推送',
  internal: '站内',
  in_app: '站内',
}

/** 动作效果预演：把动作规则 + 本次参数翻译成「批准后会发生什么」。日志里预演过的效果用来补旧值。 */
export function buildEffectPreview(input: {
  action: Pick<ActionDefLike, 'description' | 'rules'> | null | undefined
  parameters?: Record<string, unknown> | null
  targetLabel: string
  objectValues?: Record<string, unknown> | null
  effects?: ActionEffect[] | null
  typeName?: (objectTypeId: string) => string
  linkName?: (linkTypeId: string) => string
  propertyLabel?: (name: string) => string
}): EffectPreviewItem[] {
  const { action, targetLabel, objectValues } = input
  const parameters = input.parameters ?? {}
  if (!action) return [{ type: 'unknown', sentence: '该动作的定义不在当前发布快照中' }]
  const items: EffectPreviewItem[] = []
  if (action.description?.trim()) items.push({ type: 'description', sentence: action.description.trim() })
  const label = (name: string) => input.propertyLabel?.(name) ?? name
  const rules = (action.rules ?? []).filter((rule) => rule.enabled !== false)
  for (const rule of rules) {
    const config = rule.config
    const detail = rule.description || undefined
    switch (config.type) {
      case 'update_property': {
        let next: string
        if (config.value_source === 'parameter') {
          const value = parameters[config.value]
          next = value === undefined || value === null ? `参数 ${config.value}` : stringify(value)
        } else if (config.value_source === 'expression') {
          next = config.value === 'now()' ? '当前时间' : '按表达式计算的结果'
        } else if (config.value_source === 'function') {
          next = '函数计算的结果'
        } else {
          next = stringify(config.value)
        }
        const previous = objectValues?.[config.target_property]
          ?? input.effects?.find((effect) => effect.type === 'update_property' && effect.property === config.target_property)?.old_value
        const from = previous === undefined || previous === null || previous === '' ? '' : `从 ${stringify(previous)} `
        items.push({ type: 'update_property', sentence: `把 ${targetLabel} 的「${label(config.target_property)}」${from}改为 ${next}`, detail: detail ?? rule.name })
        break
      }
      case 'notification': {
        let recipient = config.recipient || '管理员'
        if (config.recipient_source === 'parameter') recipient = stringify(parameters[config.recipient]) || config.recipient
        else if (config.recipient_source === 'property') recipient = stringify(objectValues?.[config.recipient]) || config.recipient
        items.push({
          type: 'notification',
          sentence: `向 ${recipient} 发送${CHANNEL_LABEL[config.channel] ?? ''}通知`,
          detail: config.message_template ? renderMessageTemplate(config.message_template, { object: objectValues, params: parameters }) : detail,
        })
        break
      }
      case 'create_object':
        items.push({ type: 'create_object', sentence: `新建「${input.typeName?.(config.target_object_type_id) ?? '目标类型'}」实例`, detail: detail ?? rule.name })
        break
      case 'create_link':
        items.push({ type: 'create_link', sentence: `建立「${input.linkName?.(config.link_type_id) ?? rule.name ?? '关联'}」关系`, detail })
        break
      case 'delete_link':
        items.push({ type: 'delete_link', sentence: `解除「${input.linkName?.(config.link_type_id) ?? rule.name ?? '关联'}」关系`, detail })
        break
      case 'webhook':
        // 照参考：不展示请求方法与地址
        items.push({ type: 'webhook', sentence: '调用外部 Webhook 通知下游系统', detail: detail ?? rule.name })
        break
      case 'validation':
        items.push({
          type: 'validation',
          sentence: `先通过「${rule.name || '校验'}」校验`,
          detail: detail ?? (config.error_message ? `不通过时提示：${config.error_message}` : undefined),
        })
        break
      default:
        items.push({ type: rule.type, sentence: rule.name || `执行 ${rule.type} 规则`, detail })
    }
  }
  if (!rules.length && !action.description?.trim()) {
    items.push({ type: 'unknown', sentence: '该动作没有执行规则，批准后不会改动数据' })
  }
  return items
}

/* ═══ 执行履历 ═══ */

export type TimelineDotStatus = 'success' | 'failed' | 'rejected' | 'pending' | 'executing'

export interface TimelineDot {
  id: number
  status: TimelineDotStatus
  at: string | null
  durationMs?: number | null
  reason?: string | null
  error?: string | null
}

export interface TimelineLogLike {
  id: number
  action_id: string
  status?: string | null
  executed_at?: string | null
  decided_at?: string | null
  duration_ms?: number | null
  decision_reason?: string | null
  error_message?: string | null
  dry_run?: boolean | null
  related_log_id?: number | null
}

export const TIMELINE_LABEL: Record<TimelineDotStatus, string> = {
  success: '执行成功',
  failed: '执行失败',
  rejected: '被拒绝',
  pending: '待审批',
  executing: '执行中',
}

/**
 * 只留当前发布的执行日志：没标发布的旧日志照常算，标了别的发布的剔除（照参考 GovernanceTab 的 releaseLogs）。
 * 还没有发布时不过滤。
 */
export function releaseLogs<L extends { ontology_release_id?: number | null }>(logs: L[], releaseId: number | null | undefined): L[] {
  if (!releaseId) return logs
  return logs.filter((log) => !log.ontology_release_id || log.ontology_release_id === releaseId)
}

/**
 * 某动作的执行履历（新 → 旧），最多 14 次；成功、失败、拒绝、执行中之外的状态都算待审批（照参考 storyModel）。
 * console 的批准会留下两条日志：approved 决策记录 + 真正执行的 success/failed 日志（relatedLogId 互指），
 * 这里只保留执行那条，避免同一次批准画两个点。
 */
export function buildAutonomyTimeline(logs: TimelineLogLike[], actionId: string, limit = 14): TimelineDot[] {
  const normalize = (status?: string | null): TimelineDotStatus => {
    if (status === 'success') return 'success'
    if (status === 'failed') return 'failed'
    if (status === 'rejected') return 'rejected'
    if (status === 'executing') return 'executing'
    return 'pending'
  }
  return logs
    .filter((log) => log.action_id === actionId && !log.dry_run)
    .filter((log) => !(log.status === 'approved' && log.related_log_id))
    .slice(0, limit)
    .map((log) => ({
      id: log.id,
      status: normalize(log.status),
      at: log.status === 'rejected' ? log.decided_at ?? log.executed_at ?? null : log.executed_at ?? null,
      durationMs: log.duration_ms ?? null,
      reason: log.decision_reason ?? null,
      error: log.error_message ?? null,
    }))
}

export type AutonomyLevelKey = 'L0' | 'L1' | 'L2'

export const LEVEL_LABEL: Record<AutonomyLevelKey, string> = {
  L0: '影子',
  L1: '人审',
  L2: '自动',
}

export interface LevelStep {
  key: AutonomyLevelKey
  reached: boolean
  current: boolean
}

/** 放权等级路径 L0 → L1 → L2，当前级及之前视为已达到。 */
export function buildLevelSteps(level: AutonomyLevelKey): LevelStep[] {
  const order: AutonomyLevelKey[] = ['L0', 'L1', 'L2']
  const currentIndex = order.indexOf(level)
  return order.map((key, index) => ({ key, reached: index <= currentIndex, current: index === currentIndex }))
}
