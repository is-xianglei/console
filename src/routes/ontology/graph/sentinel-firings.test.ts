import { describe, expect, it } from 'vitest'
import type { ActionExecutionLog, SentinelFiring, TrialRun } from '@/interfaces/ontology/model'
import {
  actionResultText,
  attachActionLogs,
  firingFromApi,
  firingKeyPreview,
  firingNoChangeExplanation,
  firingsFromTrial,
  manualRunFiringIds,
  SENTINEL_STATE_REFRESH_CODES,
  sentinelFiringStatusLabel,
  type SentinelFiringView,
} from './sentinel-firings'

describe('sentinel-firings', () => {
  it('触发记录转成卡片模型', () => {
    const firing: SentinelFiring = {
      id: 12,
      sentinel_id: 's1',
      sentinel_name: '大额订单',
      trigger_source: 'on_change',
      status: 'fired',
      match_count: 2,
      matches: [],
      entered: ['k1'],
      left: [],
      action_results: [{ action_id: 'a1', log_id: 5, status: 'success' }],
      duration_ms: 18,
      created_at: '2026-12-01T08:00:00Z',
    }
    expect(firingFromApi(firing)).toEqual({
      id: '12',
      sentinelName: '大额订单',
      triggerSource: 'on_change',
      status: 'fired',
      matchCount: 2,
      entered: ['k1'],
      left: [],
      actionResults: [{ actionId: 'a1', logId: 5, status: 'success' }],
      error: undefined,
      durationMs: 18,
      createdAt: '2026-12-01T08:00:00Z',
    })
  })

  it('触发记录自带效果和错误时直接带上；旧记录没有这些字段时保持为空', () => {
    const base = { id: 3, sentinel_id: 's', sentinel_name: '甲', trigger_source: 'manual', status: 'fired', match_count: 1, matches: [], entered: [], left: [], created_at: '' }
    const effect = { type: 'update_property', description: '状态 → 告警' }
    const enriched = firingFromApi({
      ...base,
      action_results: [{ action_id: 'a', log_id: 7, status: 'failed', edge: 'enter', match_key: 'k', effects: [effect], error_message: '目标不存在', validation_errors: ['缺参数'] }],
    } as SentinelFiring)
    expect(enriched.actionResults[0]!.log).toEqual({ effects: [effect], error_message: '目标不存在', validation_errors: ['缺参数'] })
    expect(actionResultText(enriched.actionResults[0]!, '标记')).toBe('→ failed 状态 → 告警')
    const legacy = firingFromApi({ ...base, action_results: [{ action_id: 'a', log_id: 7, status: 'success' }] } as SentinelFiring)
    expect(legacy.actionResults[0]!.log).toBeUndefined()
    // 关联到动作日志时以日志为准
    const [linked] = attachActionLogs([enriched], [{ id: 7, effects: [], error_message: undefined, validation_errors: [] } as unknown as ActionExecutionLog])
    expect(linked!.actionResults[0]!.log).toEqual({ effects: [], error_message: undefined, validation_errors: [] })
  })

  it('试跑结果：有错误记为执行错误，跳过记为无可执行动作', () => {
    const trialRun = {
      result: {
        sentinels: [
          { id: 's1', name: '甲', matched: 3, errors: [], skipped: false },
          { id: 's2', name: '乙', matched: 0, errors: ['条件无法求值', '缺参数'], skipped: false },
          { id: 's3', name: '', matched: 0, errors: [], skipped: true },
        ],
      },
    } as unknown as TrialRun
    const views = firingsFromTrial(trialRun)
    expect(views.map((item) => [item.id, item.sentinelName, item.status, item.matchCount, item.triggerSource, item.error])).toEqual([
      ['trial-s1', '甲', 'evaluated', 3, 'trial', undefined],
      ['trial-s2', '乙', 'error', 0, 'trial', '条件无法求值；缺参数'],
      ['trial-s3', '未命名哨兵', 'skipped', 0, 'trial', undefined],
    ])
    expect(firingsFromTrial(null)).toEqual([])
  })

  it('状态中文名、键预览与无变化说明', () => {
    expect(sentinelFiringStatusLabel('no_change')).toBe('本轮无动作')
    expect(sentinelFiringStatusLabel('evaluated')).toBe('evaluated')
    expect(firingKeyPreview(['a', 'b'])).toBe('a、b')
    expect(firingKeyPreview(['a', 'b', 'c', 'd'])).toBe('a、b、c…（共 4 项）')
    expect(firingNoChangeExplanation({ status: 'no_change', entered: [], left: [] })).toBe('命中集合未变化，本轮未重复执行动作')
    expect(firingNoChangeExplanation({ status: 'no_change', entered: ['k'], left: [] })).toBe('检测到边沿变化，但按当前触发模式本轮未执行动作')
    expect(firingNoChangeExplanation({ status: 'fired', entered: [], left: [] })).toBeNull()
  })

  it('按日志 ID 补出动作结果的效果和错误，查不到的保持原样', () => {
    const firing: SentinelFiringView = {
      id: '1',
      sentinelName: '大额订单',
      triggerSource: 'on_change',
      status: 'fired',
      matchCount: 1,
      entered: [],
      left: [],
      actionResults: [
        { actionId: 'a1', logId: 5, status: 'success' },
        { actionId: 'a2', logId: 6, status: 'failed' },
        { actionId: 'a3', logId: null, status: 'skipped' },
      ],
      durationMs: 3,
    }
    const logs = [
      { id: 5, effects: [{ type: 'update_property', description: '状态 → 已审核' }, { type: 'notification', description: '通知主管' }] },
      { id: 9, effects: [] },
    ] as unknown as ActionExecutionLog[]
    const [view] = attachActionLogs([firing], logs)
    expect(view!.actionResults[0]!.log?.effects).toHaveLength(2)
    expect(view!.actionResults[1]!.log).toBeUndefined()
    expect(actionResultText(view!.actionResults[0]!, '审核订单')).toBe('→ success 状态 → 已审核; 通知主管')
    expect(actionResultText(view!.actionResults[1]!, '退款')).toBe('→ failed 退款')
    expect(actionResultText({ actionId: 'a', logId: 1, status: 'failed', log: { effects: [] } }, '退款')).toBe('→ failed')
    expect(attachActionLogs([firing], [])).toEqual([firing])
  })
})

describe('手动触发与运行开关', () => {
  it('手动触发的触发记录 ID 转成字符串，和 firingFromApi 一致', () => {
    const firing = { id: 42 } as SentinelFiring
    expect(manualRunFiringIds({ firings: [firing] })).toEqual(new Set(['42']))
    expect(manualRunFiringIds({ firings: [firing] }).has(firingFromApi({ ...firing, entered: [], left: [], action_results: [] } as SentinelFiring).id)).toBe(true)
    expect(manualRunFiringIds({ firings: [] }).size).toBe(0)
  })

  it('发布或代次已变时先刷新列表，其余错误不刷新', () => {
    expect(SENTINEL_STATE_REFRESH_CODES.has('sentinel_state_conflict')).toBe(true)
    expect(SENTINEL_STATE_REFRESH_CODES.has('release_context_changed')).toBe(true)
    expect(SENTINEL_STATE_REFRESH_CODES.has('validation_failed')).toBe(false)
  })
})
