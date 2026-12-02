import { describe, expect, it } from 'vitest'
import {
  buildGovernanceKpis,
  buildPromoteReason,
  decideFailureReason,
  factKindLabel,
  factMarkers,
  formatClock,
  formatCount,
  formatDayLabel,
  formatDecideFailureMessage,
  formatDecideSuccessMessage,
  formatDecisionValue,
  formatFactSource,
  formatFactValue,
  formatPercent,
  promoteGuide,
  readableTargetSummary,
  recommendationNote,
  type AutonomyGuideLike,
} from './format'

describe('readableTargetSummary', () => {
  it('拼接类型名与实例标签', () => {
    expect(readableTargetSummary({ object_type_name: '设备', object_instance_label: '冲压机 01' })).toBe('设备 · 冲压机 01')
  })

  it('实例标签已带类型前缀或与类型同名时不重复', () => {
    expect(readableTargetSummary({ object_type_name: '设备', object_instance_label: '设备 · 冲压机 01' })).toBe('设备 · 冲压机 01')
    expect(readableTargetSummary({ object_type_name: '设备', object_instance_label: '设备' })).toBe('设备')
  })

  it('缺一项时取另一项，都缺时用兜底文案', () => {
    expect(readableTargetSummary({ object_instance_label: '冲压机 01' })).toBe('冲压机 01')
    expect(readableTargetSummary({ object_type_name: ' 设备 ' })).toBe('设备')
    expect(readableTargetSummary({}, '—')).toBe('—')
  })
})

describe('formatDecisionValue', () => {
  it('兼容字符串与对象两种决策值', () => {
    expect(formatDecisionValue('approved')).toEqual({ decision: 'approved' })
    expect(formatDecisionValue({ decision: 'REJECTED', reason: ' 读数抖动 ' })).toEqual({ decision: 'rejected', reason: '读数抖动' })
    expect(formatDecisionValue({ decision: 'APPROVED', reason: '' })).toEqual({ decision: 'approved' })
  })

  it('无法识别时返回 null', () => {
    expect(formatDecisionValue('maybe')).toBeNull()
    expect(formatDecisionValue(['APPROVED'])).toBeNull()
    expect(formatDecisionValue(null)).toBeNull()
  })
})

describe('formatFactSource', () => {
  it('翻译协议式来源，并按名字表替换 ID', () => {
    const names = { action: (id: string) => (id === 'act-1' ? '停机检修' : undefined) }
    expect(formatFactSource('user://admin')).toBe('admin · 人工')
    expect(formatFactSource('action://act-1', names)).toBe('动作 · 停机检修')
    expect(formatFactSource('action://act-2', names)).toBe('动作 · act-2')
    expect(formatFactSource('fn:fn-health')).toBe('函数 · fn-health')
    expect(formatFactSource('sentinel://sen-1', { sentinel: () => '振动超限' })).toBe('哨兵 · 振动超限')
    expect(formatFactSource('ontology-release://ver-1')).toBe('发布快照')
  })

  it('普通来源翻成中文，未知来源原样返回', () => {
    expect(formatFactSource('pipeline')).toBe('数据管道')
    expect(formatFactSource('import')).toBe('人工导入')
    expect(formatFactSource('mes')).toBe('mes')
    expect(formatFactSource(null)).toBe('—')
  })
})

describe('formatFactValue / formatCount / formatPercent', () => {
  it('空值显示 ∅，对象转 JSON，超长截断', () => {
    expect(formatFactValue(null)).toBe('∅')
    expect(formatFactValue({ a: 1 })).toBe('{"a":1}')
    expect(formatFactValue('x'.repeat(50), 10)).toBe(`${'x'.repeat(10)}…`)
  })

  it('计数按千分位，过万用「万」', () => {
    expect(formatCount(1234)).toBe('1,234')
    expect(formatCount(12345)).toBe('1.2万')
  })

  it('比例四舍五入成百分数，空值为 —', () => {
    expect(formatPercent(0.926)).toBe('93%')
    expect(formatPercent(null)).toBe('—')
  })
})

describe('buildGovernanceKpis', () => {
  it('从待审批、自治、哨兵派生四个 KPI', () => {
    const kpis = buildGovernanceKpis({
      pending: [{}, {}],
      autonomy: [
        { level: 'L1', decisions: { approved: 9, rejected: 1 } },
        { level: 'L2', decisions: { approved: 0, rejected: 0 } },
        { level: 'L0', decisions: null },
      ],
      sentinels: [{ enabled: true, muted: false }, { enabled: true, muted: true }, { enabled: false, muted: false }],
    })
    expect(kpis.pendingCount).toBe(2)
    expect(kpis.sentinelsOnline).toBe(1)
    expect(kpis.sentinelsMuted).toBe(1)
    expect(kpis.sentinelsDisabled).toBe(1)
    expect(kpis.levelCounts).toEqual({ L0: 1, L1: 1, L2: 1 })
    expect(kpis.decisionsTotal).toBe(10)
    expect(kpis.approvalRate).toBeCloseTo(0.9)
  })

  it('没有决策时批准率为 null', () => {
    expect(buildGovernanceKpis({ pending: [], autonomy: [], sentinels: [] }).approvalRate).toBeNull()
  })
})

describe('buildPromoteReason', () => {
  it('已达标与未达标给出不同说明', () => {
    const base = { recentCount: 6, recentApprovalRate: 0.5, promoteMinDecisions: 10, promoteRate: 0.9 }
    expect(buildPromoteReason({ ...base, recommendation: 'promote' })).toBe('批准率已达标。请在草稿中提高自治等级并重新发布后生效。')
    expect(buildPromoteReason({ ...base, recommendation: 'observe' })).toBe('晋升条件：近 10 次批准率 ≥ 90%（当前 6 次 / 50%）')
    expect(buildPromoteReason({ ...base, recentApprovalRate: null, recommendation: null })).toBe('晋升条件：近 10 次批准率 ≥ 90%（当前 6 次 / —）')
  })
})

function stat(overrides: Partial<AutonomyGuideLike> = {}): AutonomyGuideLike {
  return {
    level: 'L1',
    recommendation: 'observe',
    recommendation_reason: '近期决策次数不足',
    decisions: { recent_count: 4, recent_approval_rate: 0.75 },
    thresholds: { promote_min_decisions: 10, promote_rate: 0.9 },
    ...overrides,
  }
}

describe('promoteGuide', () => {
  it('后端建议晋升时才可点，未达标时给出晋升条件', () => {
    expect(promoteGuide(stat({ recommendation: 'promote' }))).toEqual({
      enabled: true,
      hint: '批准率已达标。请在草稿中提高自治等级并重新发布后生效。',
    })
    expect(promoteGuide(stat())).toEqual({
      enabled: false,
      hint: '晋升条件：近 10 次批准率 ≥ 90%（当前 4 次 / 75%）',
    })
  })
})

describe('recommendationNote', () => {
  it('L1 行不显示建议原因（改看晋升条件）', () => {
    expect(recommendationNote(stat())).toBeNull()
  })

  it('降级建议标红，其余用弱色', () => {
    expect(recommendationNote(stat({ level: 'L2', recommendation: 'demote', recommendation_reason: '近期拒绝率过高' })))
      .toEqual({ text: '近期拒绝率过高', tone: 'error' })
    expect(recommendationNote(stat({ level: 'L0', recommendation: 'observe', recommendation_reason: '哨兵全部静默' })))
      .toEqual({ text: '哨兵全部静默', tone: 'muted' })
  })

  it('没有原因时不显示', () => {
    expect(recommendationNote(stat({ level: 'L2', recommendation_reason: null }))).toBeNull()
    expect(recommendationNote(stat({ level: 'L2', recommendation_reason: '  ' }))).toBeNull()
  })
})

describe('factMarkers', () => {
  it('按 caused_by / supersedes_id 给出因果、覆盖标记', () => {
    expect(factMarkers({ caused_by: 'log:12', supersedes_id: 7 })).toEqual([
      { key: 'caused', label: '因果', tip: '指针 log:12' },
      { key: 'supersedes', label: '覆盖' },
    ])
  })

  it('两个字段都为空时没有标记', () => {
    expect(factMarkers({})).toEqual([])
    expect(factMarkers({ caused_by: null, supersedes_id: null })).toEqual([])
  })
})

describe('时间与标签', () => {
  it('formatClock 输出本地 HH:mm:ss', () => {
    expect(formatClock(new Date(2026, 10, 27, 9, 5, 7))).toBe('09:05:07')
  })

  it('formatDayLabel 把 UTC 日期键转成 MM-DD', () => {
    expect(formatDayLabel('2026-11-07')).toBe('11-07')
    expect(formatDayLabel('bad')).toBe('bad')
  })

  it('factKindLabel 翻译事实类型', () => {
    expect(factKindLabel('object')).toBe('存在')
    expect(factKindLabel('custom')).toBe('custom')
  })
})

describe('裁决反馈', () => {
  it('失败整句带上服务端原因，句末标点不重复', () => {
    expect(formatDecideFailureMessage(new Error('该动作已停用。'))).toBe('裁决提交失败：该动作已停用。请刷新待办后重试')
    expect(formatDecideFailureMessage(null)).toBe('裁决提交失败：未知原因。请刷新待办后重试')
    expect(decideFailureReason(new Error('目标实例不存在'))).toBe('目标实例不存在')
    expect(decideFailureReason({})).toBe('未知原因')
  })

  it('成功提示按批准、拒绝区分', () => {
    expect(formatDecideSuccessMessage('approved')).toBe('已批准并执行。可在事实流查看记录。')
    expect(formatDecideSuccessMessage('rejected')).toBe('已拒绝。可在事实流查看记录。')
  })
})
