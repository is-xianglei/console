import { describe, expect, it } from 'vitest'
import type { ReleaseGateIssue, TrialRunResult, TrialSentinelResult } from '@/interfaces/ontology/model'
import {
  groupReleaseIssues,
  issueMessages,
  redactTrialText,
  runtimeValueText,
  safeJson,
  sanitizeTrialValue,
  trialPlanSummary,
} from './trial-plan'

function sentinel(overrides: Partial<TrialSentinelResult> = {}): TrialSentinelResult {
  return {
    id: 's1',
    name: '振动超限',
    activation: 'active',
    matched: 2,
    candidateCount: 10,
    candidateCapReached: false,
    parameterErrorCount: 0,
    errors: [],
    plannedActions: 2,
    plannedActionSamples: [],
    plannedActionsTruncated: false,
    sideEffects: 'blocked',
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
    actionsExecuted: 0,
    sideEffects: 'blocked',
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
        sentinel({ errors: ['e1'], plannedActionSamples: [] }),
        sentinel({ id: 's2', plannedActions: 1, plannedActionSamples: [] }),
      ],
    }))
    expect(summary.sentinels).toBe(2)
    expect(summary.plannedActions).toBe(3)
    expect(summary.validationErrors).toBe(1)
    expect(summary.unsafe).toBe(false)
    expect(summary.sideEffectLabel).toBe('已阻断')
  })

  it('执行了外部动作或未确认阻断时判为不安全', () => {
    expect(trialPlanSummary(result({ actionsExecuted: 2 })).unsafe).toBe(true)
    expect(trialPlanSummary(result({ actionsExecuted: 2 })).unsafeReason).toContain('已执行 2 个外部动作')
    const mismatch = trialPlanSummary(result({ sideEffects: 'committed' as unknown as 'blocked' }))
    expect(mismatch.unsafe).toBe(true)
    expect(mismatch.sideEffectLabel).toBe('异常：未确认阻断')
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
      { code: 'mapping_property_missing', kind: 'objectType', id: 'ot1', name: '设备', targetId: 'ot1', targetName: '设备', field: 'type', message: '缺 type' },
      { code: 'mapping_property_missing', kind: 'objectType', id: 'ot1', name: '设备', targetId: 'ot1', targetName: '设备', field: 'type', message: '缺 type' },
      { code: 'mapping_property_missing', kind: 'objectType', id: 'ot1', name: '设备', targetId: 'ot1', targetName: '设备', field: 'model', message: '缺 model' },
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
