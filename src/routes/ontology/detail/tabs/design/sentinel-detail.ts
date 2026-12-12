// 哨兵详情面板的展示模型（照 OpenOntology sentinelDetailModel.ts），纯函数。
import type { SentinelPattern } from '@/interfaces/ontology/model'
import type { StructureSentinel, StructureWorkspace } from './structure-graph'

export type SentinelTone = 'success' | 'warning' | 'error' | 'neutral'

export interface SentinelStateView {
  label: string
  tone: SentinelTone
}

/**
 * 运行状态（照参考）：动态哨兵先看兼容性与试跑是否过期，再看启停；
 * 发布内置哨兵只分「已启用 / 已停用」，静默不另算一档。
 */
export function sentinelState(sentinel: Pick<StructureSentinel, 'origin' | 'enabled' | 'validation_report' | 'trial_current'>): SentinelStateView {
  if (sentinel.origin === 'assistant_dynamic') {
    if (sentinel.validation_report?.passed === false) return { label: '版本不兼容', tone: 'error' }
    if (sentinel.trial_current === false) return { label: '待试跑', tone: 'warning' }
  }
  if (sentinel.enabled === false) return { label: '已停用', tone: 'neutral' }
  return { label: '已启用', tone: 'success' }
}

export function sentinelOriginLabel(sentinel: StructureSentinel): string {
  return sentinel.origin === 'assistant_dynamic' ? '动态哨兵' : '公共哨兵'
}

const TRIGGER_MODE_LABELS: Record<string, string> = {
  on_enter: '仅当实例新进入匹配集时触发',
  on_enter_leave: '实例进入或离开匹配集时触发',
  run_on_all: '每轮对全部命中实例执行',
  on_pattern: '按事件模式（CEP）触发',
}

export function sentinelTriggerModeLabel(triggerMode?: string): string {
  return TRIGGER_MODE_LABELS[triggerMode || 'on_enter'] ?? triggerMode ?? '—'
}

export function sentinelTriggerSummary(sentinel: Pick<StructureSentinel, 'pattern' | 'trigger_mode' | 'on_change' | 'on_schedule' | 'scan_interval_seconds'>): string[] {
  const labels: string[] = []
  if (sentinel.pattern || sentinel.trigger_mode === 'on_pattern') labels.push('事件模式')
  if (sentinel.on_change) labels.push('数据变更触发')
  if (sentinel.on_schedule) labels.push(`每 ${sentinel.scan_interval_seconds || 300} 秒定时扫描`)
  return labels.length ? labels : ['仅手动运行']
}

const COMPARISON_LABELS: Record<string, string> = { gte: '≥', gt: '>', lte: '≤', lt: '<' }

/** 事件模式的单行摘要：阶段链 · 窗口 · 缺失分支 · 聚合阈值 · 模式条件。 */
export function sentinelPatternSummary(pattern: SentinelPattern): string {
  const pieces: string[] = [
    pattern.stages.map((stage) => stage.alias).join(' → ') || '—',
    `窗口 ${pattern.within ?? 3600} 秒`,
  ]
  if (pattern.absence?.enabled) pieces.push('含缺失分支')
  if (pattern.aggregate) {
    const { aggregate } = pattern
    const comparison = COMPARISON_LABELS[aggregate.comparison || 'gte'] ?? '≥'
    pieces.push(`${aggregate.function}(${aggregate.property}) ${comparison} ${aggregate.threshold} / ${aggregate.window} 秒`)
  }
  if (pattern.condition) pieces.push(`模式条件 ${pattern.condition}`)
  return pieces.join(' · ')
}

export interface SentinelActionSummary {
  id: string
  label: string
  requiresApproval: boolean
  /** 发布快照里找不到该动作时如实保留引用。 */
  available: boolean
  parameterNames: string[]
}

export function sentinelActionSummaries(
  workspace: Pick<StructureWorkspace, 'actions'>,
  sentinel: Pick<StructureSentinel, 'action_ids' | 'action_parameters'>,
): SentinelActionSummary[] {
  return sentinel.action_ids.map((id) => {
    const action = workspace.actions.find((item) => item.id === id)
    const bindings = sentinel.action_parameters?.[id]
    return {
      id,
      label: action ? action.display_name || action.name : id,
      requiresApproval: Boolean(action?.requires_approval),
      available: Boolean(action),
      parameterNames: bindings && typeof bindings === 'object' ? Object.keys(bindings) : [],
    }
  })
}

/** 有条件行显示条数；只有表达式时以表达式为准；两者都没有返回 null（整行隐藏）。 */
export function conditionRowsLabel(sentinel: Pick<StructureSentinel, 'condition' | 'condition_rows'>): string | null {
  const count = sentinel.condition_rows?.length ?? 0
  if (count > 0) return `${count} 条`
  return sentinel.condition ? '未使用条件行，以上方表达式为准' : null
}
