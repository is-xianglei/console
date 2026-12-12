import { describe, expect, it } from 'vitest'
import type { ActionRule } from '@/interfaces/ontology/model'
import {
  buildAutonomyTimeline,
  buildBindingSentence,
  buildConditionSentence,
  buildEffectPreview,
  buildLevelSteps,
  buildOperationsRows,
  findTriggerFiring,
  firingMatchedInstanceIds,
  releaseLogs,
  renderMessageTemplate,
  resolvePendingContext,
  sentinelState,
  type AutonomyLike,
  type FiringLike,
  type SentinelLike,
} from './story-model'

const firing = (overrides: Partial<FiringLike> = {}): FiringLike => ({
  id: 1,
  sentinel_id: 'sen-vib',
  sentinel_name: '振动超限',
  status: 'pending',
  match_count: 1,
  matches: [{ d: 'dev-1', s: 'sen-01' }],
  entered: ['dev-1'],
  action_results: [{ log_id: 101 }],
  ...overrides,
})

const stat = (actionId: string, overrides: Partial<AutonomyLike> = {}): AutonomyLike => ({
  action_id: actionId,
  action_name: actionId,
  level: 'L1',
  sentinels: [],
  decisions: { approved: 0, rejected: 0, total: 0, approval_rate: null, recent_count: 0, recent_approval_rate: null },
  auto_runs: { total: 0, failed: 0 },
  recommendation: null,
  recommendation_reason: null,
  thresholds: { promote_min_decisions: 10, promote_rate: 0.9 },
  ...overrides,
})

const rule = (config: ActionRule['config'], overrides: Partial<ActionRule> = {}): ActionRule => ({
  id: `r-${config.type}`,
  type: config.type,
  name: config.type,
  enabled: true,
  order: 0,
  config,
  ...overrides,
})

describe('findTriggerFiring / firingMatchedInstanceIds', () => {
  it('经 action_results.log_id 找到触发记录', () => {
    const hit = firing()
    expect(findTriggerFiring({ id: 101 }, [firing({ id: 2, action_results: [] }), hit])).toBe(hit)
    expect(findTriggerFiring({ id: 999 }, [hit])).toBeNull()
  })

  it('命中实例去重，区分新进入与持续命中', () => {
    const result = firingMatchedInstanceIds({ matches: [{ a: 'x', b: 'y' }, { a: 'x', b: 'z' }], entered: ['y'] })
    expect(result).toEqual({ entered: ['y'], others: ['x', 'z'] })
  })
})

describe('resolvePendingContext', () => {
  const sentinels: SentinelLike[] = [
    { id: 'sen-vib', display_name: '振动超限', action_ids: ['act-stop'] },
    { id: 'sen-stock', display_name: '库存低', action_ids: ['act-replenish'] },
  ]
  const actions = [{ id: 'act-stop', display_name: '停机检修' }]

  it('优先用触发记录定位哨兵', () => {
    const context = resolvePendingContext({ id: 101, action_id: 'act-stop' }, [firing()], sentinels, actions)
    expect(context.firing?.id).toBe(1)
    expect(context.sentinel?.id).toBe('sen-vib')
    expect(context.actionDef?.id).toBe('act-stop')
  })

  it('没有触发记录时按 triggerSource，再按动作绑定兜底；人工发起不找哨兵', () => {
    expect(resolvePendingContext({ id: 1, action_id: 'act-stop', trigger_source: 'sentinel:sen-stock' }, [], sentinels, actions).sentinel?.id).toBe('sen-stock')
    expect(resolvePendingContext({ id: 1, action_id: 'act-replenish' }, [], sentinels, actions).sentinel?.id).toBe('sen-stock')
    expect(resolvePendingContext({ id: 1, action_id: 'act-stop', trigger_source: 'manual' }, [], sentinels, actions).sentinel).toBeNull()
  })
})

describe('buildOperationsRows', () => {
  it('并联待审批与哨兵命中，有待审批的行排前', () => {
    const rows = buildOperationsRows({
      autonomy: [
        stat('act-a', { sentinels: [{ id: 's1', name: '哨兵 1', muted: false, enabled: true }] }),
        stat('act-b', { sentinels: [{ id: 's2', name: '哨兵 2', muted: true, enabled: true }] }),
      ],
      pending: [{ id: 101, action_id: 'act-b' }],
      firings: [{ sentinel_id: 's1', match_count: 2 }, { sentinel_id: 's1', match_count: 3 }, { sentinel_id: 's2', match_count: 1 }],
    })
    expect(rows.map((row) => row.stat.action_id)).toEqual(['act-b', 'act-a'])
    expect(rows[0]!.pendings).toHaveLength(1)
    expect(rows[0]!.sentinelViews[0]).toMatchObject({ status: 'muted', recentHits: 1 })
    expect(rows[1]!.sentinelViews[0]).toMatchObject({ status: 'online', recentHits: 5 })
  })

  it('sentinelState 停用优先于影子', () => {
    expect(sentinelState({ enabled: false, muted: true })).toBe('disabled')
    expect(sentinelState({ enabled: true, muted: true })).toBe('muted')
    expect(sentinelState({})).toBe('online')
  })
})

describe('条件与绑定可读化', () => {
  it('结构化条件按逻辑连接，属性比较带别名', () => {
    expect(buildConditionSentence({
      condition_logic: 'or',
      condition_rows: [
        { left_alias: 's', left_prop: 'latest_value', op: '>=', right_kind: 'property', right_alias: 's', right_prop: 'upper_limit' },
        { left_alias: 's', left_prop: 'status', op: '!=', right_kind: 'value', right_value: '正常' },
      ],
    })).toBe('s.latest_value ≥ s.upper_limit 或 s.status ≠ 正常')
  })

  it('没有结构化条件时用表达式，都没有给兜底', () => {
    expect(buildConditionSentence({ condition: ' p.stock < p.safety ' })).toBe('p.stock < p.safety')
    expect(buildConditionSentence(null)).toBe('未配置条件')
  })

  it('绑定句去重类型名并带关系数', () => {
    const names: Record<string, string> = { ot1: '设备', ot2: '传感器' }
    expect(buildBindingSentence({
      bindings: [{ alias: 'd', object_type_id: 'ot1' }, { alias: 's', object_type_id: 'ot2' }, { alias: 'd2', object_type_id: 'ot1' }],
      links: [{ from: 'd', link_type_id: 'lt', to: 's' }],
    }, (id) => names[id] ?? id)).toBe('监听 设备、传感器，经由 1 条关系关联')
    expect(buildBindingSentence({ bindings: [] }, (id) => id)).toBe('未配置监听对象')
  })
})

describe('renderMessageTemplate', () => {
  it('支持 {{x}}、{{params.x}}、{{object.x}}，缺值保留占位', () => {
    const ctx = { params: { reason: '振动超限' }, object: { device_name: '冲压机 01', reason: '旧原因' } }
    expect(renderMessageTemplate('{{device_name}} 已停机：{{reason}}', ctx)).toBe('冲压机 01 已停机：振动超限')
    expect(renderMessageTemplate('{{ object.reason }} / {{params.reason}}', ctx)).toBe('旧原因 / 振动超限')
    expect(renderMessageTemplate('缺 {{missing}}', ctx)).toBe('缺 {{missing}}')
  })
})

describe('buildEffectPreview', () => {
  it('把规则翻成批准后的效果，带旧值与渲染后的通知', () => {
    const items = buildEffectPreview({
      action: {
        description: '紧急停机并通知主管',
        rules: [
          rule({ type: 'update_property', target_property: 'status', value_source: 'constant', value: '停机' }),
          rule({ type: 'notification', channel: 'sms', recipient_source: 'constant', recipient: '设备主管', message_template: '{{device_name}} 已停机' }),
          rule({ type: 'webhook', url: 'https://x', method: 'POST' }, { enabled: false }),
        ],
      },
      targetLabel: '设备 · 冲压机 01',
      objectValues: { status: '运行', device_name: '冲压机 01' },
      propertyLabel: (name) => (name === 'status' ? '运行状态' : name),
    })
    expect(items.map((item) => item.type)).toEqual(['description', 'update_property', 'notification'])
    expect(items[1]!.sentence).toBe('把 设备 · 冲压机 01 的「运行状态」从 运行 改为 停机')
    expect(items[2]).toMatchObject({ sentence: '向 设备主管 发送短信通知', detail: '冲压机 01 已停机' })
  })

  it('参数取值、日志效果补旧值、表达式', () => {
    const items = buildEffectPreview({
      action: {
        rules: [
          rule({ type: 'update_property', target_property: 'qty', value_source: 'parameter', value: 'quantity' }),
          rule({ type: 'update_property', target_property: 'dispatched_at', value_source: 'expression', value: 'now()' }),
        ],
      },
      parameters: { quantity: 20 },
      effects: [{ type: 'update_property', description: '', property: 'qty', old_value: 3 }],
      targetLabel: '备件',
    })
    expect(items[0]!.sentence).toBe('把 备件 的「qty」从 3 改为 20')
    expect(items[1]!.sentence).toBe('把 备件 的「dispatched_at」改为 当前时间')
  })

  it('webhook 不展示请求方法与地址', () => {
    const items = buildEffectPreview({
      action: { rules: [rule({ type: 'webhook', url: 'https://hooks.example.com/x', method: 'POST' }, { name: '通知 MES' })] },
      targetLabel: 'x',
    })
    expect(items).toEqual([{ type: 'webhook', sentence: '调用外部 Webhook 通知下游系统', detail: '通知 MES' }])
  })

  it('动作定义缺失或没有规则时给出说明', () => {
    expect(buildEffectPreview({ action: null, targetLabel: 'x' })[0]!.type).toBe('unknown')
    expect(buildEffectPreview({ action: { rules: [] }, targetLabel: 'x' })[0]!.sentence).toContain('没有执行规则')
  })
})

describe('buildAutonomyTimeline', () => {
  it('批准只画执行那条，拒绝取裁决时间，过滤预演与其他动作', () => {
    const [EXEC, DEC, REJ, WAIT, PEND, RUN] = [1, 2, 3, 6, 7, 8]
    const dots = buildAutonomyTimeline([
      { id: EXEC, action_id: 'a', status: 'success', executed_at: 't3', related_log_id: DEC },
      { id: DEC, action_id: 'a', status: 'approved', executed_at: 't1', related_log_id: EXEC },
      { id: REJ, action_id: 'a', status: 'rejected', executed_at: 't0', decided_at: 't2', decision_reason: '已处理' },
      { id: 4, action_id: 'a', status: 'success', dry_run: true },
      { id: 5, action_id: 'b', status: 'failed' },
      { id: WAIT, action_id: 'a', status: 'approved' },
      { id: PEND, action_id: 'a', status: 'pending' },
      { id: RUN, action_id: 'a', status: 'executing' },
    ], 'a')
    // 未知状态（这里是没有执行日志的 approved）算待审批
    expect(dots.map((dot) => [dot.id, dot.status])).toEqual([
      [EXEC, 'success'],
      [REJ, 'rejected'],
      [WAIT, 'pending'],
      [PEND, 'pending'],
      [RUN, 'executing'],
    ])
    expect(dots[1]).toMatchObject({ at: 't2', reason: '已处理' })
  })

  it('默认取最近 14 次，可按 limit 截断', () => {
    const logs = Array.from({ length: 20 }, (_, index) => ({ id: index + 1, action_id: 'a', status: 'success' }))
    expect(buildAutonomyTimeline(logs, 'a')).toHaveLength(14)
    expect(buildAutonomyTimeline(logs, 'a', 5)).toHaveLength(5)
  })
})

describe('releaseLogs', () => {
  const logs = [
    { id: 1, ontology_release_id: 7 },
    { id: 2, ontology_release_id: 5 },
    { id: 3, ontology_release_id: null },
    { id: 4 },
  ]

  it('只留当前发布和没标发布的日志', () => {
    expect(releaseLogs(logs, 7).map((log) => log.id)).toEqual([1, 3, 4])
  })

  it('还没有发布时不过滤', () => {
    expect(releaseLogs(logs, null)).toHaveLength(4)
  })
})

describe('buildLevelSteps', () => {
  it('当前级及之前为已达到', () => {
    expect(buildLevelSteps('L1')).toEqual([
      { key: 'L0', reached: true, current: false },
      { key: 'L1', reached: true, current: true },
      { key: 'L2', reached: false, current: false },
    ])
  })
})
