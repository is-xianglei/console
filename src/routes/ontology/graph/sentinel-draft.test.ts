import { describe, expect, it } from 'vitest'
import type { LinkType, Sentinel } from '@/interfaces/ontology/model'
import {
  createEmptySentinelDraft,
  directedLinkChoices,
  draftToSentinel,
  nextSentinelAlias,
  sentinelRelationHints,
  sentinelStatus,
  sentinelSubjectLabel,
  sentinelTimingLabel,
  sentinelToDraft,
  syncPatternStages,
  type SentinelDraft,
} from './sentinel-draft'

const ORDER = '11111111-1111-4111-8111-111111111111'
const CUSTOMER = '22222222-2222-4222-8222-222222222222'
const PLACED_BY = '33333333-3333-4333-8333-333333333333'
const ACTION = '44444444-4444-4444-8444-444444444444'

const linkTypes = [
  { id: PLACED_BY, name: 'placed_by', display_name: '下单客户', source_object_type_id: ORDER, target_object_type_id: CUSTOMER },
] as LinkType[]

const names: Record<string, string> = { [ORDER]: '订单', [CUSTOMER]: '客户' }
const objectTypeName = (id: string) => names[id] ?? '未选择'

function draftWith(patch: Partial<SentinelDraft>): SentinelDraft {
  return { ...createEmptySentinelDraft(), ...patch }
}

describe('nextSentinelAlias', () => {
  it('取首个未占用的代号', () => {
    expect(nextSentinelAlias([])).toBe('a')
    expect(nextSentinelAlias([{ alias: 'a' }, { alias: 'c' }])).toBe('b')
  })
})

describe('syncPatternStages', () => {
  it('阶段跟随监听对象，保留限时与阶段自身的事件条件', () => {
    const pattern = {
      ...createEmptySentinelDraft().pattern,
      stages: [{ alias: 'a', object_type_id: ORDER, filter: "a.status == 'submitted'", within: 60 }],
    }
    const synced = syncPatternStages([{ alias: 'a', object_type_id: ORDER }, { alias: 'b', object_type_id: CUSTOMER, filter: 'b.vip' }], pattern)
    expect(synced.stages).toEqual([
      { alias: 'a', object_type_id: ORDER, filter: "a.status == 'submitted'", within: 60 },
      { alias: 'b', object_type_id: CUSTOMER, filter: 'b.vip', within: null },
    ])
    const patched = syncPatternStages([{ alias: 'a', object_type_id: ORDER }], pattern, { alias: 'a', filter: null })
    expect(patched.stages[0]!.filter).toBeNull()
  })
})

describe('draftToSentinel', () => {
  it('句式条件编译成后端表达式，键名为 snake_case', () => {
    const draft = draftWith({
      displayName: '大额订单超信用额度',
      bindings: [
        { alias: 'a', object_type_id: ORDER },
        { alias: 'b', object_type_id: CUSTOMER },
      ],
      links: [{ from: 'a', link_type_id: PLACED_BY, to: 'b' }],
      condRows: [{ left_alias: 'a', left_prop: 'amount', op: '>', right_kind: 'property', right_alias: 'b', right_prop: 'credit_limit' }],
      actionIds: [ACTION],
      actionParameters: { [ACTION]: { order_code: '{{a.code}}', level: 'high' } },
      onSchedule: true,
      scanIntervalSeconds: 600,
    })
    const sentinel = draftToSentinel(draft, { id: 'new-id', ontologyId: 7 })
    expect(sentinel).toMatchObject({
      id: 'new-id',
      ontology_id: 7,
      name: '大额订单超信用额度',
      display_name: '大额订单超信用额度',
      bindings: [
        { alias: 'a', object_type_id: ORDER, filter: null },
        { alias: 'b', object_type_id: CUSTOMER, filter: null },
      ],
      links: [{ from: 'a', link_type_id: PLACED_BY, to: 'b' }],
      condition: 'a["amount"] > b["credit_limit"]',
      condition_rows: draft.condRows,
      condition_logic: 'and',
      pattern: null,
      primary_alias: 'a',
      action_ids: [ACTION],
      action_parameters: { [ACTION]: { order_code: '{{a.code}}', level: 'high' } },
      on_change: true,
      on_schedule: true,
      scan_interval_seconds: 600,
      trigger_mode: 'on_enter',
      muted: false,
      enabled: true,
      status: 'online',
    })
  })

  it('高级模式原样写表达式、清空条件行', () => {
    const sentinel = draftToSentinel(draftWith({ displayName: 'x', advanced: true, conditionRaw: 'a.amount > 1', condRows: [] }), { id: 'id', ontologyId: 1 })
    expect(sentinel.condition).toBe('a.amount > 1')
    expect(sentinel.condition_rows).toEqual([])
  })

  it('事件模式写 pattern、不带判定条件，并强制开启变化与扫描', () => {
    const draft = draftWith({
      displayName: '审批超时',
      bindings: [
        { alias: 'a', object_type_id: ORDER, filter: "a.status == 'submitted'" },
        { alias: 'b', object_type_id: ORDER, filter: "b.status == 'approved'" },
      ],
      triggerMode: 'on_pattern',
      onChange: false,
      onSchedule: false,
      pattern: {
        stages: [{ alias: 'b', object_type_id: ORDER, filter: "b.status == 'approved'", within: 120 }],
        within: 900,
        absenceEnabled: true,
        aggregate: { property: 'amount', function: 'sum', window: 300, threshold: 10, comparison: undefined },
        condition: 'a.amount > 1000',
      },
      condRows: [{ left_alias: 'a', left_prop: 'amount', op: '>', right_kind: 'value', right_value: '1' }],
    })
    const sentinel = draftToSentinel(draft, { id: 'id', ontologyId: 1 })
    expect(sentinel.condition).toBeUndefined()
    expect(JSON.parse(JSON.stringify(sentinel))).not.toHaveProperty('condition')
    expect(sentinel.condition_rows).toEqual([])
    expect(sentinel.on_change).toBe(true)
    expect(sentinel.on_schedule).toBe(true)
    expect(sentinel.pattern).toEqual({
      stages: [
        { alias: 'a', object_type_id: ORDER, filter: "a.status == 'submitted'", within: undefined },
        { alias: 'b', object_type_id: ORDER, filter: "b.status == 'approved'", within: 120 },
      ],
      within: 900,
      absence: { enabled: true },
      aggregate: { property: 'amount', function: 'sum', window: 300, threshold: 10, comparison: 'gte' },
      condition: 'a.amount > 1000',
    })
  })

  it('编辑时保留原有字段与技术名，状态按启停与静默重算', () => {
    const previous = {
      id: 'sid',
      ontology_id: 3,
      name: 'large_order',
      display_name: '大额订单',
      bindings: [{ alias: 'a', object_type_id: ORDER }],
      links: [],
      action_ids: [],
      on_change: true,
      on_schedule: false,
      scan_interval_seconds: 300,
      trigger_mode: 'on_enter',
      muted: false,
      enabled: true,
      status: 'online',
      created_at: '2026-01-01T00:00:00Z',
    } as Sentinel
    const draft = { ...sentinelToDraft(previous), displayName: '大额订单（新）', muted: true }
    const next = draftToSentinel(draft, { id: 'sid', ontologyId: 9, previous })
    expect(next.name).toBe('large_order')
    expect(next.display_name).toBe('大额订单（新）')
    expect(next.ontology_id).toBe(3)
    expect(next.created_at).toBe('2026-01-01T00:00:00Z')
    expect(next.status).toBe('shadow')
  })
})

describe('sentinelToDraft', () => {
  it('只有表达式没有条件行时进入高级模式', () => {
    const draft = sentinelToDraft({
      id: 's',
      ontology_id: 1,
      name: 'n',
      display_name: '',
      bindings: [{ alias: 's', object_type_id: ORDER }],
      links: [],
      condition: 's.latest_value > s.upper_limit',
      action_ids: [],
      on_change: true,
      on_schedule: false,
      scan_interval_seconds: 300,
      trigger_mode: 'on_enter',
      muted: true,
      enabled: true,
      status: 'shadow',
    })
    expect(draft.advanced).toBe(true)
    expect(draft.conditionRaw).toBe('s.latest_value > s.upper_limit')
    expect(draft.primaryAlias).toBe('s')
    expect(draft.displayName).toBe('n')
    expect(draft.pattern.stages).toEqual([{ alias: 's', object_type_id: ORDER, filter: null, within: null }])
  })
})

describe('对象关联', () => {
  it('两个方向的可用关系都列出来', () => {
    expect(directedLinkChoices({ alias: 'a', object_type_id: CUSTOMER }, { alias: 'b', object_type_id: ORDER }, linkTypes)).toEqual([
      { link: { from: 'b', link_type_id: PLACED_BY, to: 'a' }, displayName: '下单客户' },
    ])
  })

  it('未选关系时给歧义提示，选了显示当前约束', () => {
    const bindings = [
      { alias: 'a', object_type_id: ORDER },
      { alias: 'b', object_type_id: CUSTOMER },
    ]
    expect(sentinelRelationHints(bindings.slice(0, 1), [], linkTypes, objectTypeName)).toBeNull()
    expect(sentinelRelationHints(bindings, [], linkTypes, objectTypeName)).toEqual([
      { text: '订单 与 客户 当前不使用关系（按全组合匹配，可在下方明确选择）', ambiguous: true },
    ])
    expect(sentinelRelationHints(bindings, [{ from: 'a', link_type_id: PLACED_BY, to: 'b' }], linkTypes, objectTypeName)).toEqual([
      { text: '当前约束：a —下单客户→ b', ambiguous: false },
    ])
    expect(sentinelRelationHints([bindings[0]!, { alias: 'c', object_type_id: ORDER }], [], linkTypes, objectTypeName)).toEqual([
      { text: '订单 与 订单 之间没有可用关系（按全组合匹配）', ambiguous: false },
    ])
  })
})

describe('展示文案', () => {
  it('同类型多个对象时附代号，未选类型时用代号', () => {
    const bindings = [
      { alias: 'a', object_type_id: ORDER },
      { alias: 'b', object_type_id: ORDER },
      { alias: 'c', object_type_id: '' },
    ]
    expect(sentinelSubjectLabel('a', bindings, objectTypeName)).toBe('订单(a)')
    expect(sentinelSubjectLabel('c', bindings, objectTypeName)).toBe('对象 c')
    expect(sentinelSubjectLabel('a', bindings.slice(0, 1), objectTypeName)).toBe('订单')
  })

  it('触发时机与运行状态', () => {
    expect(sentinelTimingLabel({ on_change: true, on_schedule: true, scan_interval_seconds: 60 })).toBe('变化 / 扫描60s')
    expect(sentinelTimingLabel({ on_change: false, on_schedule: false, scan_interval_seconds: 60 })).toBe('仅手动')
    expect(sentinelStatus(false, false)).toBe('disabled')
    expect(sentinelStatus(true, true)).toBe('shadow')
    expect(sentinelStatus(true, false)).toBe('online')
  })
})
