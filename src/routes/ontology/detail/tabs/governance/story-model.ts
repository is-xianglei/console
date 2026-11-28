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
  id: string
  actionId: string
  actionName?: string | null
  objectTypeId?: string | null
  objectInstanceId?: string | null
  parameters?: Record<string, unknown> | null
  actorId?: string | null
  executedAt?: string | null
  objectTypeName?: string | null
  objectInstanceLabel?: string | null
  /** sentinel:<sentinelId> | manual | assistant */
  triggerSource?: string | null
  effects?: ActionEffect[] | null
}

export interface FiringLike {
  id: string
  sentinelId: string
  sentinelName: string
  status: string
  matchCount: number
  matches?: Array<Record<string, string>> | null
  entered?: string[] | null
  actionResults?: Array<{ logId?: string | null } | null> | null
  durationMs?: number | null
  createdAt?: string | null
}

export interface SentinelLike {
  id: string
  name?: string
  displayName?: string
  bindings?: Array<{ alias: string; objectTypeId: string }> | null
  links?: Array<{ from: string; linkTypeId: string; to: string }> | null
  condition?: string | null
  conditionRows?: SentinelConditionRow[] | null
  conditionLogic?: 'and' | 'or' | null
  actionIds?: string[] | null
  muted?: boolean
  enabled?: boolean
}

export interface ActionDefLike {
  id: string
  name?: string
  displayName?: string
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
  return firings.find((firing) => (firing.actionResults ?? []).some((result) => result?.logId === log.id)) ?? null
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
  const sourceSentinelId = log.triggerSource?.startsWith('sentinel:') ? log.triggerSource.slice('sentinel:'.length) : null
  const sentinelId = firing?.sentinelId ?? sourceSentinelId
  const sentinel = (sentinelId ? sentinels.find((item) => item.id === sentinelId) : undefined)
    ?? (log.triggerSource === 'manual' ? undefined : sentinels.find((item) => (item.actionIds ?? []).includes(log.actionId)))
    ?? null
  const actionDef = actions.find((item) => item.id === log.actionId) ?? null
  return { firing, sentinel, actionDef }
}

/* ═══ 治理工作台：以动作为行，并联待审批与绑定哨兵 ═══ */

export type AutonomyLike = Pick<
  AutonomyActionStat,
  'actionId' | 'actionName' | 'level' | 'sentinels' | 'decisions' | 'autoRuns' | 'recommendation' | 'recommendationReason' | 'thresholds'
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
  firings: Array<Pick<FiringLike, 'sentinelId' | 'matchCount'>>
}): Array<OperationsRow<S, P>> {
  const rows = input.autonomy.map((stat) => ({
    stat,
    pendings: input.pending.filter((log) => log.actionId === stat.actionId),
    sentinelViews: stat.sentinels.map((item) => ({
      id: item.id,
      name: item.name,
      status: sentinelState(item),
      recentHits: input.firings
        .filter((firing) => firing.sentinelId === item.id)
        .reduce((sum, firing) => sum + (firing.matchCount || 0), 0),
    })),
  }))
  // sort 是稳定排序，同组内保持后端顺序
  return rows.sort((a, b) => Number(b.pendings.length > 0) - Number(a.pendings.length > 0))
}

const OP_LABEL: Record<string, string> = {
  '>=': '≥', '<=': '≤', '>': '>', '<': '<', '==': '=', '=': '=', '!=': '≠', '<>': '≠', contains: '包含',
}

/** 条件可读化：优先结构化 conditionRows，兜底原始表达式。 */
export function buildConditionSentence(sentinel: Pick<SentinelLike, 'condition' | 'conditionRows' | 'conditionLogic'> | null | undefined): string {
  const rows = sentinel?.conditionRows ?? []
  if (rows.length) {
    const joiner = sentinel?.conditionLogic === 'or' ? ' 或 ' : ' 且 '
    return rows.map((row) => {
      const left = row.leftProp ? (row.leftAlias ? `${row.leftAlias}.${row.leftProp}` : row.leftProp) : ''
      const op = OP_LABEL[row.op] ?? row.op ?? '?'
      const right = row.rightKind === 'property' && row.rightProp
        ? `${row.rightAlias ? `${row.rightAlias}.` : ''}${row.rightProp}`
        : String(row.rightValue ?? '')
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
  const names = [...new Set(bindings.map((binding) => typeName(binding.objectTypeId)))]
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
        if (config.valueSource === 'parameter') {
          const value = parameters[config.value]
          next = value === undefined || value === null ? `参数 ${config.value}` : stringify(value)
        } else if (config.valueSource === 'expression') {
          next = config.value === 'now()' ? '当前时间' : '按表达式计算的结果'
        } else if (config.valueSource === 'function') {
          next = '函数计算的结果'
        } else {
          next = stringify(config.value)
        }
        const previous = objectValues?.[config.targetProperty]
          ?? input.effects?.find((effect) => effect.type === 'update_property' && effect.property === config.targetProperty)?.oldValue
        const from = previous === undefined || previous === null || previous === '' ? '' : `从 ${stringify(previous)} `
        items.push({ type: 'update_property', sentence: `把 ${targetLabel} 的「${label(config.targetProperty)}」${from}改为 ${next}`, detail: detail ?? rule.name })
        break
      }
      case 'notification': {
        let recipient = config.recipient || '管理员'
        if (config.recipientSource === 'parameter') recipient = stringify(parameters[config.recipient]) || config.recipient
        else if (config.recipientSource === 'property') recipient = stringify(objectValues?.[config.recipient]) || config.recipient
        items.push({
          type: 'notification',
          sentence: `向 ${recipient} 发送${CHANNEL_LABEL[config.channel] ?? ''}通知`,
          detail: config.messageTemplate ? renderMessageTemplate(config.messageTemplate, { object: objectValues, params: parameters }) : detail,
        })
        break
      }
      case 'create_object':
        items.push({ type: 'create_object', sentence: `新建「${input.typeName?.(config.targetObjectTypeId) ?? '目标类型'}」实例`, detail: detail ?? rule.name })
        break
      case 'create_link':
        items.push({ type: 'create_link', sentence: `建立「${input.linkName?.(config.linkTypeId) ?? rule.name ?? '关联'}」关系`, detail })
        break
      case 'delete_link':
        items.push({ type: 'delete_link', sentence: `解除「${input.linkName?.(config.linkTypeId) ?? rule.name ?? '关联'}」关系`, detail })
        break
      case 'webhook':
        items.push({ type: 'webhook', sentence: `调用外部接口 ${config.method} ${config.url}`, detail })
        break
      case 'validation':
        items.push({
          type: 'validation',
          sentence: `先通过「${rule.name || '校验'}」校验`,
          detail: detail ?? (config.errorMessage ? `不通过时提示：${config.errorMessage}` : undefined),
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
  id: string
  status: TimelineDotStatus
  at: string | null
  durationMs?: number | null
  reason?: string | null
  error?: string | null
}

export interface TimelineLogLike {
  id: string
  actionId: string
  status?: string | null
  executedAt?: string | null
  decidedAt?: string | null
  durationMs?: number | null
  decisionReason?: string | null
  errorMessage?: string | null
  dryRun?: boolean | null
  relatedLogId?: string | null
}

export const TIMELINE_LABEL: Record<TimelineDotStatus, string> = {
  success: '执行成功',
  failed: '执行失败',
  rejected: '被拒绝',
  pending: '待审批',
  executing: '执行中',
}

/**
 * 某动作的执行履历（新 → 旧）。
 * console 的批准会留下两条日志：approved 决策记录 + 真正执行的 success/failed 日志（relatedLogId 互指），
 * 这里只保留执行那条，避免同一次批准画两个点；没有执行日志的 approved 视为执行中。
 */
export function buildAutonomyTimeline(logs: TimelineLogLike[], actionId: string, limit = 10): TimelineDot[] {
  const normalize = (status?: string | null): TimelineDotStatus => {
    if (status === 'success') return 'success'
    if (status === 'failed' || status === 'rolled_back') return 'failed'
    if (status === 'rejected') return 'rejected'
    if (status === 'pending') return 'pending'
    return 'executing'
  }
  return logs
    .filter((log) => log.actionId === actionId && !log.dryRun)
    .filter((log) => !(log.status === 'approved' && log.relatedLogId))
    .slice(0, limit)
    .map((log) => ({
      id: log.id,
      status: normalize(log.status),
      at: log.status === 'rejected' ? log.decidedAt ?? log.executedAt ?? null : log.executedAt ?? null,
      durationMs: log.durationMs ?? null,
      reason: log.decisionReason ?? null,
      error: log.errorMessage ?? null,
    }))
}

export type AutonomyLevelKey = 'L0' | 'L1' | 'L2'

export const LEVEL_LABEL: Record<AutonomyLevelKey, string> = {
  L0: '影子',
  L1: '人审',
  L2: '自动',
}

export const LEVEL_DESCRIPTION: Record<AutonomyLevelKey, string> = {
  L0: '绑定的哨兵全部静默，只观察不执行',
  L1: '每次执行都等人工批准',
  L2: '哨兵命中即自动执行',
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
