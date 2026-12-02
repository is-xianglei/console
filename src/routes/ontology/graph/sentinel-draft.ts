// 哨兵编辑草稿：照 OpenOntology sentinelDefinitionModel.ts / sentinelDefinitionMapper.ts。
// 草稿只在面板里流转，确认后整体转成后端哨兵定义（snake_case，键名见 AgentOS ontology/sentinels.py）。

import type {
  LinkType,
  Sentinel,
  SentinelBinding,
  SentinelConditionRow,
  SentinelLink,
  SentinelParameterBinding,
  SentinelPattern,
  SentinelPatternStage,
  SentinelStatus,
  SentinelTriggerMode,
} from '@/interfaces/ontology/model'
import { compileSentinelCondition } from './sentinel-compiler'

export type SentinelAggregate = NonNullable<SentinelPattern['aggregate']>

export interface SentinelPatternDraft {
  /** 与 bindings 镜像：绑定即阶段，within 为 null 时用模式级缺省限时。 */
  stages: SentinelPatternStage[]
  within: number
  absenceEnabled: boolean
  aggregate: SentinelAggregate | null
  condition: string
}

export interface SentinelDraft {
  id?: string
  displayName: string
  description?: string
  bindings: SentinelBinding[]
  /** 关系会改变命中集合和动作对象，必须由用户明确选择；[] 表示全组合。 */
  links: SentinelLink[]
  primaryAlias: string
  condRows: SentinelConditionRow[]
  condLogic: 'and' | 'or'
  advanced: boolean
  conditionRaw: string
  pattern: SentinelPatternDraft
  actionIds: string[]
  actionParameters: Record<string, Record<string, SentinelParameterBinding>>
  onChange: boolean
  onSchedule: boolean
  scanIntervalSeconds: number
  triggerMode: SentinelTriggerMode
  muted: boolean
  enabled: boolean
}

const aliasOf = (index: number) => String.fromCharCode(97 + index)

/** 首个未占用的代号：删掉中间的对象再添加时不能撞车（后端按代号作键）。 */
export function nextSentinelAlias(bindings: Array<{ alias: string }>): string {
  const used = new Set(bindings.map((binding) => binding.alias))
  for (let index = 0; index < 26; index += 1) {
    const alias = aliasOf(index)
    if (!used.has(alias)) return alias
  }
  return `x${bindings.length}`
}

export function createEmptySentinelConditionRow(alias: string): SentinelConditionRow {
  return { left_alias: alias, left_prop: '', op: '>=', right_kind: 'value', right_value: '' }
}

export function createEmptySentinelDraft(): SentinelDraft {
  return {
    displayName: '',
    description: '',
    bindings: [{ alias: 'a', object_type_id: '' }],
    links: [],
    primaryAlias: 'a',
    condRows: [],
    condLogic: 'and',
    advanced: false,
    conditionRaw: '',
    pattern: {
      stages: [{ alias: 'a', object_type_id: '', filter: null, within: null }],
      within: 3600,
      absenceEnabled: false,
      aggregate: null,
      condition: '',
    },
    actionIds: [],
    actionParameters: {},
    onChange: true,
    onSchedule: false,
    scanIntervalSeconds: 300,
    triggerMode: 'on_enter',
    muted: false,
    enabled: true,
  }
}

/**
 * 把 pattern.stages 与 bindings 重新镜像：代号和对象类型跟随 bindings，within 按代号保留；
 * filter 保留阶段自身的值，只有编辑器显式改了某个代号的事件条件时用 filterPatch 覆写。
 */
export function syncPatternStages(
  bindings: SentinelBinding[],
  pattern: SentinelPatternDraft,
  filterPatch?: { alias: string; filter: string | null },
): SentinelPatternDraft {
  const stageByAlias = new Map(pattern.stages.map((stage) => [stage.alias, stage]))
  return {
    ...pattern,
    stages: bindings.map((binding) => {
      const stage = stageByAlias.get(binding.alias)
      const filter = filterPatch && filterPatch.alias === binding.alias ? filterPatch.filter : (stage?.filter ?? binding.filter ?? null)
      return { alias: binding.alias, object_type_id: binding.object_type_id, filter, within: stage?.within ?? null }
    }),
  }
}

function patternToDraft(sentinel: Sentinel, bindings: SentinelBinding[]): SentinelPatternDraft {
  const raw = sentinel.pattern
  if (!raw || !Array.isArray(raw.stages) || raw.stages.length === 0) {
    return {
      stages: bindings.map((binding) => ({ alias: binding.alias, object_type_id: binding.object_type_id, filter: binding.filter ?? null, within: null })),
      within: 3600,
      absenceEnabled: false,
      aggregate: null,
      condition: '',
    }
  }
  return syncPatternStages(bindings, {
    stages: raw.stages.map((stage) => ({
      alias: String(stage.alias || ''),
      object_type_id: String(stage.object_type_id || ''),
      filter: stage.filter ?? null,
      within: stage.within ?? null,
    })),
    within: Number(raw.within) || 3600,
    absenceEnabled: Boolean(raw.absence?.enabled),
    aggregate: raw.aggregate ? { ...raw.aggregate } : null,
    condition: raw.condition || '',
  })
}

export function sentinelToDraft(sentinel: Sentinel): SentinelDraft {
  const bindings = (sentinel.bindings ?? []).map((binding) => ({ alias: binding.alias, object_type_id: binding.object_type_id, filter: binding.filter }))
  return {
    id: sentinel.id,
    displayName: sentinel.display_name || sentinel.name,
    description: sentinel.description,
    bindings,
    links: (sentinel.links ?? []).map((link) => ({ ...link })),
    primaryAlias: sentinel.primary_alias || sentinel.bindings?.[0]?.alias || 'a',
    condRows: (sentinel.condition_rows ?? []).map((row) => ({ ...row })),
    condLogic: sentinel.condition_logic || 'and',
    advanced: !sentinel.condition_rows?.length && Boolean(sentinel.condition),
    conditionRaw: sentinel.condition || '',
    pattern: patternToDraft(sentinel, bindings),
    actionIds: [...(sentinel.action_ids ?? [])],
    actionParameters: Object.fromEntries(Object.entries(sentinel.action_parameters ?? {}).map(([actionId, params]) => [actionId, { ...(params ?? {}) }])),
    onChange: sentinel.on_change,
    onSchedule: sentinel.on_schedule,
    scanIntervalSeconds: sentinel.scan_interval_seconds,
    triggerMode: sentinel.trigger_mode || 'on_enter',
    muted: Boolean(sentinel.muted),
    enabled: sentinel.enabled,
  }
}

/** 与 AgentOS sentinel_status 一致：停用优先，其次静默为影子。 */
export function sentinelStatus(enabled: boolean, muted: boolean): SentinelStatus {
  if (!enabled) return 'disabled'
  return muted ? 'shadow' : 'online'
}

/**
 * 草稿 → 哨兵定义。previous 是编辑前的定义，未覆盖的字段原样保留；
 * ontology_id、status 只是界面叠加字段，后端保存时会剥掉。
 */
export function draftToSentinel(draft: SentinelDraft, options: { id: string; ontologyId: number; previous?: Sentinel }): Sentinel {
  const { previous } = options
  const patternMode = draft.triggerMode === 'on_pattern'
  const stages = syncPatternStages(draft.bindings, draft.pattern).stages
  const pattern: SentinelPattern | null = patternMode
    ? {
        stages: stages.map((stage) => ({
          alias: stage.alias,
          object_type_id: stage.object_type_id,
          filter: stage.filter ?? null,
          within: stage.within ?? undefined,
        })),
        within: draft.pattern.within,
        absence: { enabled: draft.pattern.absenceEnabled },
        ...(draft.pattern.aggregate ? { aggregate: { ...draft.pattern.aggregate, comparison: draft.pattern.aggregate.comparison || 'gte' } } : {}),
        ...(draft.pattern.condition ? { condition: draft.pattern.condition } : {}),
      }
    : null
  return {
    ...previous,
    id: options.id,
    ontology_id: previous?.ontology_id ?? options.ontologyId,
    name: previous?.name || draft.displayName,
    display_name: draft.displayName,
    description: draft.description,
    bindings: draft.bindings.map((binding) => ({ alias: binding.alias, object_type_id: binding.object_type_id, filter: binding.filter ?? null })),
    links: draft.links,
    // 事件模式不用判定条件；不带这个键，等价于参考里的 null
    condition: patternMode ? undefined : draft.advanced ? draft.conditionRaw : compileSentinelCondition(draft.condRows, draft.condLogic),
    pattern,
    condition_rows: patternMode || draft.advanced ? [] : draft.condRows,
    condition_logic: draft.condLogic,
    primary_alias: draft.primaryAlias || draft.bindings[0]?.alias,
    action_ids: draft.actionIds,
    action_parameters: draft.actionParameters,
    // 事件模式必须同时开启变化触发与定时扫描（超时判定靠扫描兜底）
    on_change: patternMode ? true : draft.onChange,
    on_schedule: patternMode ? true : draft.onSchedule,
    scan_interval_seconds: draft.scanIntervalSeconds,
    trigger_mode: draft.triggerMode,
    muted: draft.muted,
    enabled: draft.enabled,
    status: sentinelStatus(draft.enabled, draft.muted),
  }
}

// ---------- 对象关联 ----------

export interface SentinelLinkChoice {
  link: SentinelLink
  displayName: string
}

const linkLabel = (linkType: Pick<LinkType, 'display_name' | 'name'>) => linkType.display_name || linkType.name

/** 两个监听对象之间可用的有向关系（两个方向都列）。 */
export function directedLinkChoices(left: SentinelBinding, right: SentinelBinding, linkTypes: LinkType[]): SentinelLinkChoice[] {
  return linkTypes.flatMap((linkType) => {
    const choices: SentinelLinkChoice[] = []
    if (linkType.source_object_type_id === left.object_type_id && linkType.target_object_type_id === right.object_type_id) {
      choices.push({ link: { from: left.alias, link_type_id: linkType.id, to: right.alias }, displayName: linkLabel(linkType) })
    }
    if (linkType.source_object_type_id === right.object_type_id && linkType.target_object_type_id === left.object_type_id) {
      choices.push({ link: { from: right.alias, link_type_id: linkType.id, to: left.alias }, displayName: linkLabel(linkType) })
    }
    return choices
  })
}

export function linksBetween(links: SentinelLink[], leftAlias: string, rightAlias: string): SentinelLink[] {
  return links.filter((link) => (link.from === leftAlias && link.to === rightAlias) || (link.from === rightAlias && link.to === leftAlias))
}

export interface SentinelRelationHint {
  text: string
  ambiguous: boolean
}

/** 两两列出对象之间的关系约束；没选关系但存在可用关系时给歧义提示。 */
export function sentinelRelationHints(
  bindings: SentinelBinding[],
  links: SentinelLink[],
  linkTypes: LinkType[],
  objectTypeName: (id: string) => string,
): SentinelRelationHint[] | null {
  if (bindings.length < 2) return null
  const results: SentinelRelationHint[] = []
  for (let leftIndex = 0; leftIndex < bindings.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < bindings.length; rightIndex += 1) {
      const left = bindings[leftIndex]!
      const right = bindings[rightIndex]!
      if (!left.object_type_id || !right.object_type_id) continue
      const configured = linksBetween(links, left.alias, right.alias)
      if (configured.length === 0) {
        const pair = `${objectTypeName(left.object_type_id)} 与 ${objectTypeName(right.object_type_id)}`
        if (directedLinkChoices(left, right, linkTypes).length > 0) {
          results.push({ text: `${pair} 当前不使用关系（按全组合匹配，可在下方明确选择）`, ambiguous: true })
        } else {
          results.push({ text: `${pair} 之间没有可用关系（按全组合匹配）`, ambiguous: false })
        }
      } else {
        for (const link of configured) {
          const linkType = linkTypes.find((item) => item.id === link.link_type_id)
          results.push({ text: `当前约束：${link.from} —${linkType ? linkLabel(linkType) : link.link_type_id}→ ${link.to}`, ambiguous: false })
        }
      }
    }
  }
  return results
}

/** 条件里对象的可读称谓：用对象类型名；同类型多个时附代号区分。 */
export function sentinelSubjectLabel(alias: string, bindings: SentinelBinding[], objectTypeName: (id: string) => string): string {
  const binding = bindings.find((item) => item.alias === alias)
  if (!binding) return alias
  const name = objectTypeName(binding.object_type_id)
  if (name === '未选择') return `对象 ${alias}`
  const duplicateCount = bindings.filter((item) => item.object_type_id === binding.object_type_id).length
  return duplicateCount > 1 ? `${name}(${alias})` : name
}

/** 列表卡片的触发时机：变化 / 扫描 Ns，都没有时为「仅手动」。 */
export function sentinelTimingLabel(sentinel: Pick<Sentinel, 'on_change' | 'on_schedule' | 'scan_interval_seconds'>): string {
  const parts = [sentinel.on_change && '变化', sentinel.on_schedule && `扫描${sentinel.scan_interval_seconds}s`].filter(Boolean)
  return parts.join(' / ') || '仅手动'
}
