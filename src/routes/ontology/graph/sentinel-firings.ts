// 哨兵触发日志的展示模型：照 OpenOntology SentinelFiringHistory.tsx / SentinelFiringSummary.tsx，
// 试跑态照 useSentinelPanelController.ts 把隔离试跑的哨兵评估结果映射成同样的卡片。

import type { ActionExecutionLog, SentinelActionResult, SentinelFiring, SentinelRunResult, TrialRun } from '@/interfaces/ontology/model'

export interface SentinelFiringView {
  id: string
  sentinelName: string
  triggerSource: string
  status: string
  matchCount: number
  entered: string[]
  left: string[]
  /** 效果与错误先取触发记录自带的；按日志 ID 查到动作日志时以日志为准（webhook、通知的发送结果只回写日志）。 */
  actionResults: SentinelFiringActionResult[]
  error?: string
  durationMs: number
  createdAt?: string
}

export interface SentinelFiringActionResult {
  actionId: string
  logId: number | null
  status: string
  /** 触发记录自带或关联到动作日志后才有；旧记录查不到日志时为空。 */
  log?: Pick<ActionExecutionLog, 'effects' | 'error_message' | 'validation_errors'>
}

const STATUS_LABELS: Record<string, string> = {
  fired: '已执行',
  pending: '待处理',
  no_change: '本轮无动作',
  no_match: '未命中',
  muted: '静默记录',
  error: '执行错误',
  skipped: '无可执行动作',
}

export const sentinelFiringStatusLabel = (status: string) => STATUS_LABELS[status] || status

/** 触发记录自带效果或错误时放进 log，旧记录只有动作 ID、日志 ID 和状态。 */
function actionResultFromApi(item: SentinelActionResult): SentinelFiringActionResult {
  const result: SentinelFiringActionResult = { actionId: item.action_id, logId: item.log_id, status: item.status }
  if (item.effects === undefined && item.error_message === undefined && item.validation_errors === undefined) return result
  return {
    ...result,
    log: { effects: item.effects ?? [], error_message: item.error_message ?? undefined, validation_errors: item.validation_errors ?? [] },
  }
}

export function firingFromApi(firing: SentinelFiring): SentinelFiringView {
  return {
    id: String(firing.id),
    sentinelName: firing.sentinel_name,
    triggerSource: firing.trigger_source,
    status: firing.status,
    matchCount: firing.match_count,
    entered: firing.entered ?? [],
    left: firing.left ?? [],
    actionResults: (firing.action_results ?? []).map(actionResultFromApi),
    error: firing.error || undefined,
    durationMs: firing.duration_ms ?? 0,
    createdAt: firing.created_at,
  }
}

/** 启停或静默失败时要先刷新列表的错误码：发布、代次已变，或哨兵已不在当前发布。 */
export const SENTINEL_STATE_REFRESH_CODES: ReadonlySet<string> = new Set([
  'release_context_changed',
  'current_release_missing',
  'sentinel_state_conflict',
  'sentinel_not_found',
])

/** 手动触发返回的触发记录 ID，和 firingFromApi 的 id 一样转成字符串。 */
export function manualRunFiringIds(result: Pick<SentinelRunResult, 'firings'>): Set<string> {
  return new Set((result.firings ?? []).map((item) => String(item.id)))
}

/** 试跑态：每个哨兵的隔离评估结果算一条记录，来源记为 trial。 */
export function firingsFromTrial(trialRun: TrialRun | null | undefined): SentinelFiringView[] {
  return (trialRun?.result?.sentinels ?? []).map((item, index) => ({
    id: `trial-${item.id || index}`,
    sentinelName: item.name || '未命名哨兵',
    triggerSource: 'trial',
    status: (item.errors ?? []).length > 0 ? 'error' : item.skipped ? 'skipped' : 'evaluated',
    matchCount: item.matched || 0,
    entered: [],
    left: [],
    actionResults: [],
    error: (item.errors ?? []).join('；') || undefined,
    durationMs: 0,
  }))
}

/**
 * 按日志 ID 把动作日志挂到触发记录的动作结果上（参考 SentinelFiringHistory.tsx:62-72）：日志里有 webhook、通知的
 * 发送结果，比触发记录自带的新。动作日志接口只返回最近的若干条，更早的保留触发记录自带的。
 */
export function attachActionLogs(firings: SentinelFiringView[], logs: ActionExecutionLog[]): SentinelFiringView[] {
  if (logs.length === 0) return firings
  const byId = new Map(logs.map((log) => [log.id, log]))
  return firings.map((firing) => ({
    ...firing,
    actionResults: firing.actionResults.map((result) => {
      const log = result.logId === null ? undefined : byId.get(result.logId)
      return log ? { ...result, log: { effects: log.effects, error_message: log.error_message, validation_errors: log.validation_errors } } : result
    }),
  }))
}

/** 动作结果一行：状态加效果描述；查不到日志时退回动作名（参考 SentinelFiringHistory.tsx:64）。 */
export function actionResultText(result: SentinelFiringActionResult, actionName: string): string {
  const effects = (result.log?.effects ?? []).map((effect) => effect.description).filter(Boolean)
  const detail = result.log ? effects.join('; ') : actionName
  return detail ? `→ ${result.status} ${detail}` : `→ ${result.status}`
}

/** 前 3 个键，超出时注明总数。 */
export function firingKeyPreview(keys: string[]): string {
  const visible = keys.slice(0, 3).join('、')
  return keys.length > 3 ? `${visible}…（共 ${keys.length} 项）` : visible
}

export function firingNoChangeExplanation(firing: Pick<SentinelFiringView, 'status' | 'entered' | 'left'>): string | null {
  if (firing.status !== 'no_change') return null
  return firing.entered.length > 0 || firing.left.length > 0 ? '检测到边沿变化，但按当前触发模式本轮未执行动作' : '命中集合未变化，本轮未重复执行动作'
}

const pad = (value: number) => String(value).padStart(2, '0')

/** YYYY-MM-DD HH:mm:ss；解析不了时原样返回。 */
export function formatFiringTime(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
