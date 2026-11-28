import { describe, expect, it } from 'vitest'
import {
  buildGovernanceKpis,
  buildPromoteReason,
  factKindLabel,
  formatClock,
  formatCount,
  formatDayLabel,
  formatDecisionValue,
  formatFactSource,
  formatFactValue,
  formatPercent,
  readableTargetSummary,
} from './format'

describe('readableTargetSummary', () => {
  it('拼接类型名与实例标签', () => {
    expect(readableTargetSummary({ objectTypeName: '设备', objectInstanceLabel: '冲压机 01' })).toBe('设备 · 冲压机 01')
  })

  it('实例标签已带类型前缀或与类型同名时不重复', () => {
    expect(readableTargetSummary({ objectTypeName: '设备', objectInstanceLabel: '设备 · 冲压机 01' })).toBe('设备 · 冲压机 01')
    expect(readableTargetSummary({ objectTypeName: '设备', objectInstanceLabel: '设备' })).toBe('设备')
  })

  it('缺一项时取另一项，都缺时用兜底文案', () => {
    expect(readableTargetSummary({ objectInstanceLabel: '冲压机 01' })).toBe('冲压机 01')
    expect(readableTargetSummary({ objectTypeName: ' 设备 ' })).toBe('设备')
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
    expect(buildPromoteReason({ ...base, recommendation: 'promote' })).toContain('已达标')
    expect(buildPromoteReason({ ...base, recommendation: 'observe' })).toBe('晋升条件：近 10 次批准率 ≥ 90%（当前 6 次 · 50%）')
  })
})

describe('时间与标签', () => {
  it('formatClock 输出本地 HH:mm', () => {
    expect(formatClock(new Date(2026, 10, 27, 9, 5))).toBe('09:05')
  })

  it('formatDayLabel 把 UTC 日期键转成 M/D', () => {
    expect(formatDayLabel('2026-11-07')).toBe('11/7')
    expect(formatDayLabel('bad')).toBe('bad')
  })

  it('factKindLabel 翻译事实类型', () => {
    expect(factKindLabel('object')).toBe('存在')
    expect(factKindLabel('custom')).toBe('custom')
  })
})
