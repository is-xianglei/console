import { describe, expect, it } from 'vitest'
import type { ReleaseGateIssue, TrialActionEffect, TrialRunResult, TrialSentinelResult } from '@/interfaces/ontology/model'
import {
  activationLabel,
  concisePromotionError,
  displayTrialId,
  edgeLabel,
  effectCommitBadge,
  effectDescription,
  effectDetail,
  groupReleaseIssues,
  issueMessages,
  redactTrialText,
  runtimeValueText,
  safeJson,
  sampleContext,
  sampleTarget,
  sanitizeTrialValue,
  trialPlanSummary,
} from './trial-plan'

function sentinel(overrides: Partial<TrialSentinelResult> = {}): TrialSentinelResult {
  return {
    id: 's1',
    name: '振动超限',
    activation: 'active',
    matched: 2,
    candidate_count: 10,
    candidate_cap_reached: false,
    parameter_error_count: 0,
    errors: [],
    planned_actions: 2,
    planned_action_samples: [],
    planned_actions_truncated: false,
    side_effects: 'blocked',
    skipped: false,
    ...overrides,
  }
}

function result(overrides: Partial<TrialRunResult> = {}): TrialRunResult {
  return {
    counts: { objects: 10, links: 4, facts: 40, datasets: 2 },
    errors: [],
    warnings: [],
    sentinels: [sentinel()],
    actions_executed: 0,
    side_effects: 'blocked',
    ...overrides,
  }
}

describe('redactTrialText', () => {
  it('打码地址、邮箱、手机号、令牌', () => {
    const text = redactTrialText('见 https://a.example.com/x 联系 13800138000 或 a@b.com，token: abc123，Bearer abcdefghijklmn')
    expect(text).not.toContain('example.com')
    expect(text).not.toContain('13800138000')
    expect(text).not.toContain('a@b.com')
    expect(text).toContain('[凭据已隐藏]')
  })

  it('超长文本截断', () => {
    expect(redactTrialText('x'.repeat(600)).length).toBeLessThan(560)
  })
})

describe('sanitizeTrialValue', () => {
  it('敏感键整值打码，嵌套对象逐层处理', () => {
    expect(sanitizeTrialValue({ password: 'p', nested: { api_key: 'k', ok: 1 } })).toEqual({
      password: '••••••（已隐藏）',
      nested: { api_key: '••••••（已隐藏）', ok: 1 },
    })
  })

  it('请求体、地址、端点整值打码（照参考的敏感键）', () => {
    expect(sanitizeTrialValue({ body: { a: 1 }, url: 'x', endpoint: 'y', webhook_url: 'z', method: 'POST' })).toEqual({
      body: '••••••（已隐藏）',
      url: '••••••（已隐藏）',
      endpoint: '••••••（已隐藏）',
      webhook_url: '••••••（已隐藏）',
      method: 'POST',
    })
  })

  it('超长数组折叠并标注剩余项', () => {
    const value = sanitizeTrialValue(Array.from({ length: 25 }, (_, index) => index)) as unknown[]
    expect(value).toHaveLength(21)
    expect(value.at(-1)).toBe('其余 5 项已折叠')
  })

  it('过深结构折叠', () => {
    expect(sanitizeTrialValue({ a: { b: { c: { d: { e: 1 } } } } })).toEqual({ a: { b: { c: { d: '[内容已折叠]' } } } })
  })
})

describe('safeJson / runtimeValueText', () => {
  it('序列化已脱敏的值', () => {
    expect(safeJson({ token: 'x' })).toContain('已隐藏')
    expect(runtimeValueText({ mobile: '13800138000' })).toContain('已隐藏')
    expect(runtimeValueText('普通文本')).toBe('普通文本')
  })
})

describe('trialPlanSummary', () => {
  it('汇总哨兵、计划动作、样本与校验错误', () => {
    const summary = trialPlanSummary(result({
      sentinels: [
        sentinel({ errors: ['e1'], planned_action_samples: [] }),
        sentinel({ id: 's2', planned_actions: 1, planned_action_samples: [] }),
      ],
    }))
    expect(summary.sentinels).toBe(2)
    expect(summary.plannedActions).toBe(3)
    expect(summary.validationErrors).toBe(1)
    expect(summary.unsafe).toBe(false)
    expect(summary.sideEffectLabel).toBe('已阻断')
  })

  it('执行了外部动作或未确认阻断时判为不安全', () => {
    expect(trialPlanSummary(result({ actions_executed: 2 })).unsafe).toBe(true)
    expect(trialPlanSummary(result({ actions_executed: 2 })).unsafeReason).toContain('已执行 2 个外部动作')
    const mismatch = trialPlanSummary(result({ side_effects: 'committed' as unknown as 'blocked' }))
    expect(mismatch.unsafe).toBe(true)
    expect(mismatch.sideEffectLabel).toBe('异常：响应未确认阻断')
  })

  it('缺少 sentinels 字段时计数为零', () => {
    const summary = trialPlanSummary({ ...result(), sentinels: undefined } as unknown as TrialRunResult)
    expect(summary.sentinels).toBe(0)
    expect(summary.unsafe).toBe(false)
  })
})

describe('groupReleaseIssues', () => {
  it('同一 target 的问题合并，字段去重', () => {
    const issues: ReleaseGateIssue[] = [
      { code: 'mapping_property_missing', kind: 'objectType', id: 'ot1', name: '设备', target_id: 'ot1', target_name: '设备', field: 'type', message: '缺 type' },
      { code: 'mapping_property_missing', kind: 'objectType', id: 'ot1', name: '设备', target_id: 'ot1', target_name: '设备', field: 'type', message: '缺 type' },
      { code: 'mapping_property_missing', kind: 'objectType', id: 'ot1', name: '设备', target_id: 'ot1', target_name: '设备', field: 'model', message: '缺 model' },
    ]
    const groups = groupReleaseIssues(issues)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.title).toBe('设备')
    expect(groups[0]!.issues).toHaveLength(3)
    expect(groups[0]!.fields).toEqual(['type', 'model'])
  })

  it('无 target 的问题各自成组并给出兜底标题', () => {
    const groups = groupReleaseIssues([
      { code: 'trial_ready_required', kind: 'trialRun', message: '需要试跑' },
      { code: 'draft_base_outdated', kind: 'version', message: '基线过期' },
    ])
    expect(groups.map((group) => group.title)).toEqual(['隔离试跑', '版本基线'])
  })
})

describe('issueMessages', () => {
  it('过滤空消息并保留 code', () => {
    expect(issueMessages([{ message: 'a', code: 'c' }, { message: '' }, null, 'x'])).toEqual([{ message: 'a', code: 'c' }])
    expect(issueMessages(undefined)).toEqual([])
  })
})

describe('sampleTarget / sampleContext', () => {
  it('优先直接目标，没有时取匹配上下文里第一个实例 ID', () => {
    expect(sampleTarget({ target_instance_id: 'obj-1', match: { m: 'obj-2' } })).toBe('obj-1')
    expect(sampleTarget({ target_instance_id: null, match: { m: 'obj-2', n: 'obj-3' } })).toBe('obj-2')
    expect(sampleTarget({ target_instance_id: null, match: {} })).toBeNull()
  })

  it('上下文块带出目标与完整匹配', () => {
    expect(sampleContext({ target_instance_id: null, match: { m: 'obj-2' } })).toEqual({ target_instance_id: 'obj-2', match: { m: 'obj-2' } })
    expect(sampleContext({ target_instance_id: 'obj-1', match: undefined as unknown as Record<string, string> }))
      .toEqual({ target_instance_id: 'obj-1', match: {} })
  })
})

describe('effectCommitBadge', () => {
  it('未提交是仅预览，响应标成已提交是异常', () => {
    expect(effectCommitBadge({ committed: false })).toEqual({ label: '仅预览 · 未提交', tone: 'success' })
    expect(effectCommitBadge({})).toEqual({ label: '仅预览 · 未提交', tone: 'success' })
    expect(effectCommitBadge({ committed: true })).toEqual({ label: '响应异常：标记为已提交', tone: 'error' })
  })
})

function effect(overrides: Partial<TrialActionEffect> & Record<string, unknown>): TrialActionEffect {
  return { type: 'update_property', description: '', status: 'blocked', committed: false, ...overrides } as TrialActionEffect
}

describe('displayTrialId', () => {
  it('空值是无直接目标，过长的掐头去尾', () => {
    expect(displayTrialId(null)).toBe('无直接目标')
    expect(displayTrialId('  ')).toBe('无直接目标')
    expect(displayTrialId('pump-01')).toBe('pump-01')
    const long = `${'a'.repeat(20)}${'b'.repeat(20)}`
    expect(displayTrialId(long)).toBe(`${'a'.repeat(18)}…${'b'.repeat(8)}`)
  })
})

describe('effectDetail', () => {
  it('通知只给渠道，收件人与正文隐藏，描述也不展示', () => {
    const item = effect({ type: 'notification', description: '通知 a@b.com：停机', channel: 'internal', recipient: 'a@b.com', message: '停机' })
    expect(effectDetail(item)).toEqual({
      kind: 'lines',
      lines: ['通知渠道：internal', '收件人与消息正文：已隐藏'],
      safe: '安全结果：未投递通知',
    })
    expect(effectDescription(item)).toBeNull()
  })

  it('webhook 只给请求方式与校验范围，地址、请求体、请求头不出现', () => {
    const item = effect({ type: 'webhook', description: '调用 POST https://hook.example.com/x', method: 'POST', url: 'https://hook.example.com/x', body: 'secret' })
    const detail = effectDetail(item)
    expect(detail).toEqual({
      kind: 'lines',
      lines: ['请求方式：POST', '目标地址、请求体与请求头：已隐藏', '校验范围：预览校验'],
      safe: '安全结果：未建立网络连接',
    })
    expect(JSON.stringify(detail)).not.toContain('example.com')
    expect(effectDescription(item)).not.toContain('example.com')
    expect(effectDetail(effect({ type: 'webhook', target_validation: 'syntax_only_dns_deferred' }))).toMatchObject({
      lines: ['请求方式：未报告', '目标地址、请求体与请求头：已隐藏', '校验范围：仅语法；DNS 已延后'],
    })
  })

  it('属性更新并列原值与计划值，按属性名脱敏', () => {
    expect(effectDetail(effect({ property: 'status', old_value: 'running', new_value: 'stopped' }))).toEqual({
      kind: 'property',
      property: 'status',
      oldValue: '"running"',
      newValue: '"stopped"',
    })
    expect(effectDetail(effect({ property: 'phone', old_value: '1', new_value: '2' }))).toMatchObject({
      oldValue: '"••••••（已隐藏）"',
      newValue: '"••••••（已隐藏）"',
    })
  })

  it('创建对象给出对象类型和计划实例，关系给出类型、目标与影响条数', () => {
    expect(effectDetail(effect({ type: 'create_object', target_object_type_id: 'ticket', new_value: { title: 'x' } }))).toEqual({
      kind: 'object',
      line: '对象类型：ticket；计划实例：无直接目标',
      json: JSON.stringify({ title: 'x' }, null, 2),
    })
    expect(effectDetail(effect({ type: 'create_link', link_type_id: 'owns', new_value: 'pump-01' }))).toEqual({
      kind: 'lines',
      lines: ['关系类型：owns', '计划目标：pump-01'],
      safe: '安全结果：未写入关系',
    })
    expect(effectDetail(effect({ type: 'delete_link', link_type_id: 'owns', old_value: 3 }))).toMatchObject({
      lines: ['关系类型：owns', '预计影响：3 条'],
    })
  })

  it('未知类型整条脱敏后给 JSON', () => {
    const detail = effectDetail(effect({ type: 'function' as TrialActionEffect['type'], token: 'abc' }))
    expect(detail.kind).toBe('raw')
    expect(detail.kind === 'raw' && detail.json).toContain('••••••（已隐藏）')
  })
})

describe('concisePromotionError', () => {
  it('确认时门禁变了归纳成仍有 N 项未满足，其余用原消息', () => {
    const gate = Object.assign(new Error('发布校验未通过'), { details: { errors: [{}, {}] } })
    expect(concisePromotionError(gate)).toBe('发布条件在确认过程中发生变化，当前仍有 2 项未满足，请关闭后重新检查。')
    expect(concisePromotionError(Object.assign(new Error('试跑已过期'), { details: {} }))).toBe('试跑已过期')
    expect(concisePromotionError('x')).toBe('发布失败，请重新检查后再试。')
  })
})

describe('activationLabel / edgeLabel', () => {
  it('已知值翻成中文，空值给「未报告」，其余原样', () => {
    expect(activationLabel('active')).toBe('已激活')
    expect(activationLabel('muted')).toBe('已静默')
    expect(activationLabel('')).toBe('状态未报告')
    expect(activationLabel('paused')).toBe('paused')
    expect(edgeLabel('enter')).toBe('进入条件')
    expect(edgeLabel('leave')).toBe('离开条件')
    expect(edgeLabel(undefined)).toBe('触发边未报告')
  })
})
