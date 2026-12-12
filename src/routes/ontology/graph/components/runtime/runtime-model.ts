// 运行态面板的展示口径，照 OpenOntology palantir-graph/components/panels 下的
// ActionRunner、FunctionTester、InstanceBrowser、InstanceFactsDrawer、RunHistoryPanel、AutonomyPanel。

import type { SettableAutonomyLevel } from '@/interfaces/ontology/api'
import type {
  ActionEffect,
  ActionExecutionLog,
  AutonomyActionStat,
  AutonomyLevel,
  DecideResult,
  FactKind,
  FunctionType,
  InstanceAsOf,
  InstanceFact,
  ObjectRow,
  ObjectType,
  OntologyProperty,
  SentinelFiringStatus,
  SentinelNotification,
  TrialRun,
  WorkspaceMode,
} from '@/interfaces/ontology/model'

/** 与 Nuxt UI 的 color 同名，CSS 里按同名 class 取状态色。 */
export type Tone = 'primary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'

export interface IconMeta {
  icon: string
  tone: Tone
}

// ---------- 可用阶段（参考 workspaceCapabilities.ts） ----------

/** 当前发布既可能是 runtime 投影，也可能是 release 快照，都按 runtime 处理。 */
export function runtimeStage(mode: WorkspaceMode, isRuntime: boolean): WorkspaceMode {
  return isRuntime ? 'runtime' : mode
}

const RUNTIME_DISABLED_REASON: Record<Exclude<WorkspaceMode, 'runtime'>, string> = {
  draft: '草稿可查看完整定义，但不承载实例或执行数据',
  trial: '可查看隔离试跑数据；正式动作、函数和治理操作不可执行',
  release: '可查看完整历史定义，但不读取当前正式运行数据',
  archived: '可查看完整归档定义，但不读取当前正式运行数据',
}

export interface RuntimeCapabilities {
  stage: WorkspaceMode
  /** 实例在当前发布和试跑可读，试跑读版本工作区里的隔离实例。 */
  canBrowseInstances: boolean
  canViewRunHistory: boolean
  canManageAutonomy: boolean
  canRunActions: boolean
  canTestFunctions: boolean
  runtimeDisabledReason?: string
}

/** 功能入口各阶段都在，能力只决定能不能读运行数据、能不能执行。 */
export function runtimeCapabilities(stage: WorkspaceMode): RuntimeCapabilities {
  const runtime = stage === 'runtime'
  const browsable = runtime || stage === 'trial'
  return {
    stage,
    canBrowseInstances: browsable,
    canViewRunHistory: browsable,
    canManageAutonomy: runtime,
    canRunActions: runtime,
    canTestFunctions: runtime,
    runtimeDisabledReason: runtime ? undefined : RUNTIME_DISABLED_REASON[stage as Exclude<WorkspaceMode, 'runtime'>],
  }
}

/** 菜单项标签下的只读提示（参考 FloatingMenu.tsx:188-192）；可用时没有。 */
export function readOnlyHint(available: boolean, reason: string | undefined): string | undefined {
  return available || !reason ? undefined : `仅查看 · ${reason}`
}

/**
 * 面板关闭按钮的读屏名与悬停提示（参考各面板关闭按钮的 aria-label / title，如「关闭动作执行器」）。
 * 颜色、样式与 USlideover 默认一致。
 */
export function closeButton(label: string) {
  return { color: 'neutral' as const, variant: 'ghost' as const, 'aria-label': label, title: label }
}

// ---------- 候选实例 ----------

/** 实例下拉的显示值：主键属性值，取不到时用主键值，再取不到用实例 ID（参考 ActionRunner.tsx:247）。 */
export function instanceLabel(
  row: Pick<ObjectRow, 'id' | 'primary_key_value' | 'properties'>,
  objectType: Pick<ObjectType, 'primary_key' | 'properties'> | undefined,
): string {
  const property = objectType?.properties.find((item) => isPrimaryKey(item, objectType.primary_key))
  const value = property ? row.properties?.[property.name] : undefined
  if (value !== undefined && value !== null && value !== '') return String(value)
  return row.primary_key_value || row.id
}

/** 逐页拉全量（参考取该类型的全部实例），每页取接口允许的上限。 */
export async function collectAllPages<T>(
  fetchPage: (page: number, pageSize: number) => Promise<{ items: T[]; total: number }>,
  pageSize = 200,
): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; ; page += 1) {
    const result = await fetchPage(page, pageSize)
    all.push(...result.items)
    if (result.items.length === 0 || result.items.length < pageSize || all.length >= result.total) return all
  }
}

/** 版本工作区里的实例按类型计数，给类型下拉用。 */
export function countByType(rows: Pick<ObjectRow, 'object_type_id'>[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const row of rows) counts[row.object_type_id] = (counts[row.object_type_id] ?? 0) + 1
  return counts
}

/** 前端关键词匹配：和后端一样看实例 ID、主键值和属性 JSON，不区分大小写。 */
export function matchesKeyword(row: Pick<ObjectRow, 'id' | 'primary_key_value' | 'properties'>, keyword: string): boolean {
  const needle = keyword.trim().toLowerCase()
  if (!needle) return true
  return [row.id, row.primary_key_value ?? '', JSON.stringify(row.properties ?? {})].some((text) => text.toLowerCase().includes(needle))
}

export function pageSlice<T>(items: T[], page: number, pageSize: number): T[] {
  const start = (Math.max(1, page) - 1) * pageSize
  return items.slice(start, start + pageSize)
}

// ---------- 执行动作 ----------

/** 布尔参数三态下拉里「--」的取值（下拉项不能用空串）。 */
export const UNSET_OPTION = '__unset__'

export const BOOLEAN_PARAMETER_ITEMS = [
  { label: '--', value: UNSET_OPTION },
  { label: 'true', value: 'true' },
  { label: 'false', value: 'false' },
]

export function booleanOptionOf(value: unknown): string {
  return value === true ? 'true' : value === false ? 'false' : UNSET_OPTION
}

/** 「--」表示不传；参考这里会把「--」写成 false，按不传处理。 */
export function parseBooleanOption(option: string): boolean | undefined {
  return option === 'true' ? true : option === 'false' ? false : undefined
}

/** 数字输入：清空即不传。 */
export function parseNumberInput(raw: string | number): number | undefined {
  if (raw === '' || raw === null || raw === undefined) return undefined
  const value = Number(raw)
  return Number.isNaN(value) ? undefined : value
}

/** 写入一个参数值；undefined 表示不传，直接去掉这个键。 */
export function withParameter(values: Record<string, unknown>, name: string, value: unknown): Record<string, unknown> {
  const next = { ...values }
  if (value === undefined) delete next[name]
  else next[name] = value
  return next
}

/**
 * 效果与规则共用的类型图标（参考 ActionRunner.tsx effectIcon）。
 * 参考按 create/update 等短名匹配，后端效果类型是 create_object 等全名，两种都认。
 */
export function effectIcon(type: string): IconMeta {
  switch (type) {
    case 'create':
    case 'create_object':
      return { icon: 'i-lucide-circle-plus', tone: 'success' }
    case 'update':
    case 'update_property':
      return { icon: 'i-lucide-square-pen', tone: 'info' }
    case 'delete':
      return { icon: 'i-lucide-trash-2', tone: 'error' }
    case 'link_create':
    case 'link_delete':
    case 'create_link':
    case 'delete_link':
      return { icon: 'i-lucide-arrow-right', tone: 'primary' }
    case 'notification':
      return { icon: 'i-lucide-bell', tone: 'warning' }
    default:
      return { icon: 'i-lucide-file-text', tone: 'neutral' }
  }
}

export interface ActionResultMeta {
  label: string
  tone: Tone
  icon: string
}

/** 结果标题（参考 ActionRunner.tsx:135-146）。 */
export function actionResultMeta(status: string): ActionResultMeta {
  if (status === 'validated') return { label: '模拟执行成功', tone: 'success', icon: 'i-lucide-circle-check' }
  if (status === 'success') return { label: '执行成功', tone: 'success', icon: 'i-lucide-circle-check' }
  if (status === 'pending') return { label: '已提交，等待人工审批', tone: 'info', icon: 'i-lucide-triangle-alert' }
  if (status === 'failed') return { label: '校验未通过', tone: 'warning', icon: 'i-lucide-triangle-alert' }
  return { label: '执行失败', tone: 'error', icon: 'i-lucide-circle-x' }
}

/** 错误列表：执行错误在前，参数/校验错误在后，去重去空。 */
export function actionLogErrors(log: Pick<ActionExecutionLog, 'error_message' | 'validation_errors'>): string[] {
  const all = [log.error_message, ...(log.validation_errors ?? [])].filter((item): item is string => Boolean(item && item.trim()))
  return Array.from(new Set(all))
}

// ---------- 运行历史 ----------

export const EFFECT_PREVIEW_LIMIT = 4

/** Action 日志每行只列前 4 条效果，其余给总数（参考 RunHistoryPanel.tsx:339-348）。 */
export function effectPreview(effects: ActionEffect[] | undefined): { items: ActionEffect[]; total: number; more: boolean } {
  const list = effects ?? []
  return { items: list.slice(0, EFFECT_PREVIEW_LIMIT), total: list.length, more: list.length > EFFECT_PREVIEW_LIMIT }
}

/** 批准/拒绝的人与原因（参考 RunHistoryPanel.tsx:349-356）；不是裁决记录时返回 null。 */
export function decisionText(log: Pick<ActionExecutionLog, 'status' | 'decided_by' | 'decision_reason'>): string | null {
  if (log.status !== 'approved' && log.status !== 'rejected') return null
  const approved = log.status === 'approved'
  const who = log.decided_by ? ` 用户 ${log.decided_by} ` : ''
  const head = who ? `${approved ? '已由' : '已被'}${who}${approved ? '批准执行' : '拒绝'}` : approved ? '已批准执行' : '已被拒绝'
  return log.decision_reason ? `${head}（${log.decision_reason}）` : head
}

/** 待审批卡片的参数行：k=JSON 值，中文逗号分隔。 */
export function parametersText(parameters: Record<string, unknown> | undefined): string {
  return Object.entries(parameters ?? {})
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join('，')
}

/** 发起人：有操作者显示「用户 操作者」，否则是哨兵自动触发（参考 RunHistoryPanel.tsx:292）。 */
export function pendingInitiator(log: Pick<ActionExecutionLog, 'actor_id'>): string {
  return log.actor_id ? `用户 ${log.actor_id}` : '哨兵自动触发'
}

/**
 * Action 日志行的状态图标（参考 RunHistoryPanel.tsx:158-167）。
 * 参考把其余状态一律画成红色叉；模拟执行的 validated 是成功结果，这里按成功画。
 */
export function logStatusIcon(status: string): IconMeta {
  switch (status) {
    case 'success':
    case 'approved':
    case 'validated':
      return { icon: 'i-lucide-circle-check', tone: 'success' }
    case 'pending':
      return { icon: 'i-lucide-hand', tone: 'info' }
    case 'executing':
    case 'validating':
      return { icon: 'i-lucide-refresh-cw', tone: 'warning' }
    case 'rejected':
    case 'rolled_back':
      return { icon: 'i-lucide-circle-x', tone: 'warning' }
    default:
      return { icon: 'i-lucide-circle-x', tone: 'error' }
  }
}

export type Decision = 'approved' | 'rejected'

export function decidingMessage(decision: Decision): string {
  return decision === 'approved' ? '正在批准并执行动作…' : '正在记录拒绝决策…'
}

export function decidedMessage(decision: Decision): string {
  return decision === 'approved' ? '已批准，动作已执行，实例数据与运行历史已刷新。' : '已拒绝，决策事实已记录到运行历史。'
}

/** 批准后执行日志不是 success 时的报错；正常时返回 null（参考 RunHistoryPanel.tsx:126-138）。 */
export function approvedExecutionError(result: Pick<DecideResult, 'execution_log'>): string | null {
  const execution = result.execution_log
  if (execution && execution.status === 'success') return null
  return execution?.error_message || '审批决策已记录，但动作技术执行失败；平台未将其标记为已执行。'
}

/** 通知卡片的底行（参考 RunHistoryPanel.tsx:410-418）：收件人 · 状态 · 发布 · 动作日志。 */
export function notificationMeta(
  notice: Pick<SentinelNotification, 'recipient' | 'status' | 'ontology_version' | 'ontology_release_id' | 'action_log_id'>,
): string {
  const release = notice.ontology_version || (notice.ontology_release_id ? `#${notice.ontology_release_id}` : '')
  return [
    `→ ${notice.recipient}`,
    notice.status,
    release ? `发布 ${release}` : '',
    notice.action_log_id ? `动作日志 #${notice.action_log_id}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export const MISSING_RELEASE_MESSAGE = '该待审批动作缺少发布节点标识，已阻止跨版本审批。'
export const NO_DECIDE_PERMISSION = '你的账号无审批权限（需要管理员）'

/** 哨兵触发行的状态点：命中执行、未命中、其余（参考 RunHistoryPanel.tsx:374-378）。 */
export function firingTone(status: SentinelFiringStatus | string): Tone {
  if (status === 'error') return 'error'
  if (status === 'fired') return 'success'
  if (status === 'no_match') return 'neutral'
  return 'warning'
}

export function firingCountText(matchCount: number, actionCount: number): string {
  return `命中 ${matchCount} 项${actionCount > 0 ? ` · 执行 ${actionCount} 个动作` : ''}`
}

const TRIAL_COUNT_LABEL: Record<string, string> = {
  objects: '对象实例',
  links: '关系实例',
  facts: '事实',
  datasets: '数据集版本',
}

/** 隔离试跑摘要的计数网格（参考 RunHistoryPanel.tsx:255-259），名称沿用版本弹窗里试跑结果的叫法。 */
export function trialCounters(trial: TrialRun | null | undefined): Array<{ key: string; label: string; value: number }> {
  return Object.entries(trial?.result?.counts ?? {}).map(([key, value]) => ({ key, label: TRIAL_COUNT_LABEL[key] ?? key, value: Number(value ?? 0) }))
}

// ---------- 自治等级 ----------

export const LEVEL_META: Record<AutonomyLevel, { label: string; desc: string; icon: string; tone: Tone }> = {
  L0: { label: 'L0 影子', desc: '哨兵全部静默——只观察记录，不产生副作用', icon: 'i-lucide-eye', tone: 'neutral' },
  L1: { label: 'L1 人审', desc: '每次真实执行等人批准，决策写入事实流', icon: 'i-lucide-hand', tone: 'info' },
  L2: { label: 'L2 自动', desc: '命中即执行，无需人工确认', icon: 'i-lucide-zap', tone: 'success' },
}

export function formatPercent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`
}

/** 近期批准率进度条颜色：达标绿、过半黄、其余红（参考 AutonomyPanel.tsx:187-190）。 */
export function approvalRateTone(rate: number | null, promoteRate: number): Tone {
  if (rate !== null && rate >= promoteRate) return 'success'
  if (rate !== null && rate >= 0.5) return 'warning'
  return 'error'
}

/** 卡片边框与理由框按建议着色。 */
export function recommendationTone(recommendation: AutonomyActionStat['recommendation']): Tone {
  if (recommendation === 'promote') return 'success'
  if (recommendation === 'demote') return 'error'
  return 'neutral'
}

export function autoRunsText(autoRuns: AutonomyActionStat['auto_runs']): string {
  return `自动执行 ${autoRuns.total} 次${autoRuns.failed ? `（失败 ${autoRuns.failed}）` : ''}`
}

/** 只有后端建议晋升时才能从 L1 升到 L2（参考 AutonomyPanel.tsx:159）。 */
export function canPromote(stat: Pick<AutonomyActionStat, 'level' | 'recommendation'>): boolean {
  return stat.level === 'L1' && stat.recommendation === 'promote'
}

/** 晋升按钮不可用时的门槛说明（参考 AutonomyPanel.tsx:160-162）。 */
export function promoteConditionText(stat: Pick<AutonomyActionStat, 'decisions' | 'thresholds'>): string {
  const { promote_min_decisions: need, promote_rate: rate } = stat.thresholds
  return `晋升条件：近 ${need} 次决策批准率 ≥ ${Math.round(rate * 100)}%（当前 ${stat.decisions.recent_count} 次 / ${formatPercent(stat.decisions.recent_approval_rate)}）`
}

/** 切换前的确认（参考 AutonomyPanel.tsx:63-64）。 */
export function autonomyChangeTitle(actionName: string, level: SettableAutonomyLevel): string {
  const verb = level === 'L1' ? '降级到 L1（加回人工审批闸门）' : '晋升到 L2（关闭人工审批，命中即自动执行）'
  return `确定把「${actionName}」${verb}？`
}

/** 非当前发布只读看定义：审批开关开着是 L1 人审，关着是 L2 自动（参考 AutonomyPanel.tsx:119-130）。 */
export function definitionLevel(requiresApproval: boolean | undefined): SettableAutonomyLevel {
  return requiresApproval ? 'L1' : 'L2'
}

// ---------- 实例浏览 ----------

export function isPrimaryKey(property: Pick<OntologyProperty, 'id' | 'name'>, primaryKey: string | undefined): boolean {
  return Boolean(primaryKey) && (property.id === primaryKey || property.name === primaryKey)
}

export function isComputed(property: Pick<OntologyProperty, 'source'>): boolean {
  return property.source === 'computed'
}

/** 「显示派生属性」关掉时去掉计算属性列。 */
export function visibleProperties<T extends Pick<OntologyProperty, 'source'>>(properties: T[], showComputed: boolean): T[] {
  return properties.filter((property) => showComputed || !isComputed(property))
}

/** 派生属性取 computed，其余取 properties。 */
export function instanceCellValue(row: Pick<ObjectRow, 'properties' | 'computed'>, property: Pick<OntologyProperty, 'name' | 'source'>): unknown {
  return isComputed(property) ? row.computed?.[property.name] : row.properties?.[property.name]
}

/** 空值显示「-」（参考 InstanceBrowser.tsx:90-94）。 */
export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** datetime-local 输入框的「现在」：本地时间到分钟（参考 InstanceFactsDrawer.tsx:108-112）。 */
export function localMinuteNow(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

/** 回放结果的属性行：先存储属性，后派生属性（参考 InstanceFactsDrawer.tsx:305-320）。 */
export function replayRows(replay: Pick<InstanceAsOf, 'properties' | 'computed'>): Array<{ name: string; value: string; derived: boolean }> {
  return [
    ...Object.entries(replay.properties).map(([name, value]) => ({ name, value: factValueText(value), derived: false })),
    ...Object.entries(replay.computed).map(([name, value]) => ({ name, value: factValueText(value), derived: true })),
  ]
}

/** 集合指标的值（参考 InstanceBrowser.tsx:303-313）：小数保留两位，数组显示项数，对象截到 40 字。 */
export function formatAggregateValue(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return `${value.length} 项`
  if (typeof value === 'object') {
    const text = JSON.stringify(value)
    return text.length > 40 ? `${text.slice(0, 40)}…` : text
  }
  return String(value)
}

/** 类型下拉：显示名 (实例数)；实例数拿不到时只显示名称。 */
export function objectTypeOptionLabel(name: string, count: number | undefined): string {
  return count === undefined ? name : `${name} (${count})`
}

/** 函数测试里所选实例的属性预览：前 8 项，值用 JSON 表示（参考 FunctionTester.tsx:260-270）。 */
export function propertyPreview(properties: Record<string, unknown> | undefined, limit = 8): Array<{ key: string; value: string }> {
  return Object.entries(properties ?? {})
    .slice(0, limit)
    .map(([key, value]) => ({ key, value: value === undefined ? 'undefined' : JSON.stringify(value) }))
}

/** 对象函数和校验函数都要先选实例（参考 FunctionTester.tsx:58,240）。 */
export function functionNeedsInstance(type: FunctionType | undefined): boolean {
  return type === 'object' || type === 'action_validation'
}

export function functionReturnText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

// ---------- 属性溯源 ----------

export const FACT_KIND_BADGE: Partial<Record<FactKind, { label: string; title: string; tone: Tone }>> = {
  derived: { label: '派生', title: '由函数从其他属性推算而来，不是数据源写入', tone: 'primary' },
  link: { label: '链接', title: '链接事实：关系的建立/解除与边属性变化都是事实', tone: 'info' },
  object: { label: '存在性', title: '实例存在性（墓碑）事实：删除也留痕', tone: 'error' },
  decision: { label: '决策', title: '人的审批决策：批准/拒绝都是事实', tone: 'warning' },
  absence: { label: '缺席', title: '缺席事实：查询结果为空/非空的翻转快照——"没有"也有出处，可回放当时确实是空的', tone: 'neutral' },
}

/** 来源图标与文案（参考 InstanceFactsDrawer.tsx sourceMeta）。 */
export function factSourceMeta(source: string): IconMeta & { label: string } {
  if (source.startsWith('action://')) return { icon: 'i-lucide-zap', tone: 'warning', label: source }
  if (source.startsWith('user://')) return { icon: 'i-lucide-user', tone: 'warning', label: source }
  if (source.startsWith('fn:')) return { icon: 'i-lucide-zap', tone: 'primary', label: source }
  if (source.startsWith('editor-save')) return { icon: 'i-lucide-square-pen', tone: 'primary', label: source === 'editor-save' ? '编辑器保存' : '编辑器级联清理' }
  if (source === 'manual') return { icon: 'i-lucide-user', tone: 'warning', label: '手工录入' }
  if (source === 'collector' || source === 'import') return { icon: 'i-lucide-database', tone: 'info', label: source === 'collector' ? '数据采集' : '批量导入' }
  return { icon: 'i-lucide-database', tone: 'neutral', label: source }
}

export function factValueText(value: unknown): string {
  if (value === null || value === undefined) return '∅'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** 出现过的属性名，按首次出现顺序。 */
export function factPropertyNames(facts: Pick<InstanceFact, 'property_name'>[]): string[] {
  return Array.from(new Set(facts.map((fact) => fact.property_name)))
}

export function filterFacts<T extends Pick<InstanceFact, 'property_name'>>(facts: T[], propertyName: string): T[] {
  return propertyName ? facts.filter((fact) => fact.property_name === propertyName) : facts
}

/** 指针（因果、推导、覆盖）指向本实例已加载的事实时返回该事实 ID，否则 null。 */
export function resolveFactPointer(facts: Pick<InstanceFact, 'id'>[], pointer: string | number | null | undefined): number | null {
  if (pointer === null || pointer === undefined || pointer === '') return null
  const hit = facts.find((fact) => String(fact.id) === String(pointer))
  return hit ? hit.id : null
}

/** 时间线节点：替代旧值 / 首个事实。 */
export function factTimelineMark(fact: Pick<InstanceFact, 'supersedes_id'>): { label: string; tone: Tone } {
  return fact.supersedes_id ? { label: '替代旧值', tone: 'primary' } : { label: '首个事实', tone: 'success' }
}

export function causedByTitle(causedBy: string, jumpable: boolean): string {
  return `因果指针 → ${causedBy}${jumpable ? '（点击跳转）' : '（指向动作执行/决策记录）'}`
}

export function derivedFromTitle(derivedFrom: Array<string | number>): string {
  return `推导自 ${derivedFrom.length} 条输入事实（点击跳到第一条）：\n${derivedFrom.join('\n')}`
}

/** 来源数据版本标签（参考 InstanceFactsDrawer.tsx:219-225）：有「数据集名 vN」就用它，数据集已删时退回版本 ID。 */
export function datasetVersionLabel(fact: Pick<InstanceFact, 'source_dataset_version' | 'source_dataset_version_id'>): string {
  return fact.source_dataset_version || `#${fact.source_dataset_version_id ?? ''}`
}

export function datasetVersionTitle(fact: Pick<InstanceFact, 'source_dataset_version' | 'source_dataset_version_id'>): string {
  return `来源数据版本：${datasetVersionLabel(fact)}（版本 ID ${fact.source_dataset_version_id ?? ''}）`
}

export function shortPointer(pointer: string): string {
  return pointer.length > 8 ? `${pointer.slice(0, 8)}…` : pointer
}
