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
  renderMessageTemplate,
  resolvePendingContext,
  sentinelState,
  type AutonomyLike,
  type FiringLike,
  type SentinelLike,
} from './story-model'

const firing = (overrides: Partial<FiringLike> = {}): FiringLike => ({
  id: 'f1',
  sentinelId: 'sen-vib',
  sentinelName: '振动超限',
  status: 'pending',
  matchCount: 1,
  matches: [{ d: 'dev-1', s: 'sen-01' }],
  entered: ['dev-1'],
  actionResults: [{ logId: 'log-1' }],
  ...overrides,
})

const stat = (actionId: string, overrides: Partial<AutonomyLike> = {}): AutonomyLike => ({
  actionId,
  actionName: actionId,
  level: 'L1',
  sentinels: [],
  decisions: { approved: 0, rejected: 0, total: 0, approvalRate: null, recentCount: 0, recentApprovalRate: null },
  autoRuns: { total: 0, failed: 0 },
  recommendation: null,
  recommendationReason: null,
  thresholds: { promoteMinDecisions: 10, promoteRate: 0.9 },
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
  it('经 actionResults.logId 找到触发记录', () => {
    const hit = firing()
    expect(findTriggerFiring({ id: 'log-1' }, [firing({ id: 'f0', actionResults: [] }), hit])).toBe(hit)
    expect(findTriggerFiring({ id: 'log-x' }, [hit])).toBeNull()
  })

  it('命中实例去重，区分新进入与持续命中', () => {
    const result = firingMatchedInstanceIds({ matches: [{ a: 'x', b: 'y' }, { a: 'x', b: 'z' }], entered: ['y'] })
    expect(result).toEqual({ entered: ['y'], others: ['x', 'z'] })
  })
})

describe('resolvePendingContext', () => {
  const sentinels: SentinelLike[] = [
    { id: 'sen-vib', displayName: '振动超限', actionIds: ['act-stop'] },
    { id: 'sen-stock', displayName: '库存低', actionIds: ['act-replenish'] },
  ]
  const actions = [{ id: 'act-stop', displayName: '停机检修' }]

  it('优先用触发记录定位哨兵', () => {
    const context = resolvePendingContext({ id: 'log-1', actionId: 'act-stop' }, [firing()], sentinels, actions)
    expect(context.firing?.id).toBe('f1')
    expect(context.sentinel?.id).toBe('sen-vib')
    expect(context.actionDef?.id).toBe('act-stop')
  })

  it('没有触发记录时按 triggerSource，再按动作绑定兜底；人工发起不找哨兵', () => {
    expect(resolvePendingContext({ id: 'l', actionId: 'act-stop', triggerSource: 'sentinel:sen-stock' }, [], sentinels, actions).sentinel?.id).toBe('sen-stock')
    expect(resolvePendingContext({ id: 'l', actionId: 'act-replenish' }, [], sentinels, actions).sentinel?.id).toBe('sen-stock')
    expect(resolvePendingContext({ id: 'l', actionId: 'act-stop', triggerSource: 'manual' }, [], sentinels, actions).sentinel).toBeNull()
  })
})

describe('buildOperationsRows', () => {
  it('并联待审批与哨兵命中，有待审批的行排前', () => {
    const rows = buildOperationsRows({
      autonomy: [
        stat('act-a', { sentinels: [{ id: 's1', name: '哨兵 1', muted: false, enabled: true }] }),
        stat('act-b', { sentinels: [{ id: 's2', name: '哨兵 2', muted: true, enabled: true }] }),
      ],
      pending: [{ id: 'log-1', actionId: 'act-b' }],
      firings: [{ sentinelId: 's1', matchCount: 2 }, { sentinelId: 's1', matchCount: 3 }, { sentinelId: 's2', matchCount: 1 }],
    })
    expect(rows.map((row) => row.stat.actionId)).toEqual(['act-b', 'act-a'])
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
      conditionLogic: 'or',
      conditionRows: [
        { leftAlias: 's', leftProp: 'latest_value', op: '>=', rightKind: 'property', rightAlias: 's', rightProp: 'upper_limit' },
        { leftAlias: 's', leftProp: 'status', op: '!=', rightKind: 'value', rightValue: '正常' },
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
      bindings: [{ alias: 'd', objectTypeId: 'ot1' }, { alias: 's', objectTypeId: 'ot2' }, { alias: 'd2', objectTypeId: 'ot1' }],
      links: [{ from: 'd', linkTypeId: 'lt', to: 's' }],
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
          rule({ type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '停机' }),
          rule({ type: 'notification', channel: 'sms', recipientSource: 'constant', recipient: '设备主管', messageTemplate: '{{device_name}} 已停机' }),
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
          rule({ type: 'update_property', targetProperty: 'qty', valueSource: 'parameter', value: 'quantity' }),
          rule({ type: 'update_property', targetProperty: 'dispatched_at', valueSource: 'expression', value: 'now()' }),
        ],
      },
      parameters: { quantity: 20 },
      effects: [{ type: 'update_property', description: '', property: 'qty', oldValue: 3 }],
      targetLabel: '备件',
    })
    expect(items[0]!.sentence).toBe('把 备件 的「qty」从 3 改为 20')
    expect(items[1]!.sentence).toBe('把 备件 的「dispatched_at」改为 当前时间')
  })

  it('动作定义缺失或没有规则时给出说明', () => {
    expect(buildEffectPreview({ action: null, targetLabel: 'x' })[0]!.type).toBe('unknown')
    expect(buildEffectPreview({ action: { rules: [] }, targetLabel: 'x' })[0]!.sentence).toContain('没有执行规则')
  })
})

describe('buildAutonomyTimeline', () => {
  it('批准只画执行那条，拒绝取裁决时间，过滤预演与其他动作', () => {
    const dots = buildAutonomyTimeline([
      { id: 'exec', actionId: 'a', status: 'success', executedAt: 't3', relatedLogId: 'dec' },
      { id: 'dec', actionId: 'a', status: 'approved', executedAt: 't1', relatedLogId: 'exec' },
      { id: 'rej', actionId: 'a', status: 'rejected', executedAt: 't0', decidedAt: 't2', decisionReason: '已处理' },
      { id: 'dry', actionId: 'a', status: 'success', dryRun: true },
      { id: 'other', actionId: 'b', status: 'failed' },
      { id: 'wait', actionId: 'a', status: 'approved' },
      { id: 'pend', actionId: 'a', status: 'pending' },
    ], 'a')
    expect(dots.map((dot) => [dot.id, dot.status])).toEqual([
      ['exec', 'success'],
      ['rej', 'rejected'],
      ['wait', 'executing'],
      ['pend', 'pending'],
    ])
    expect(dots[1]).toMatchObject({ at: 't2', reason: '已处理' })
  })

  it('按 limit 截断', () => {
    const logs = Array.from({ length: 20 }, (_, index) => ({ id: `l${index}`, actionId: 'a', status: 'success' }))
    expect(buildAutonomyTimeline(logs, 'a', 5)).toHaveLength(5)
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
