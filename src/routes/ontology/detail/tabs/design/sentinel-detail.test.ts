import { describe, expect, it } from 'vitest'
import type { OntologyAction } from '@/interfaces/ontology/model'
import {
  conditionRowsLabel,
  sentinelActionSummaries,
  sentinelOriginLabel,
  sentinelPatternSummary,
  sentinelState,
  sentinelTriggerModeLabel,
  sentinelTriggerSummary,
} from './sentinel-detail'
import type { StructureSentinel } from './structure-graph'

const at = '2026-01-01T00:00:00.000Z'

function sentinel(extra: Partial<StructureSentinel> = {}): StructureSentinel {
  return {
    id: 'sen-1',
    ontologyId: 'ont',
    name: 'overheat',
    displayName: '过温告警',
    bindings: [],
    links: [],
    actionIds: [],
    onChange: true,
    onSchedule: false,
    scanIntervalSeconds: 300,
    triggerMode: 'on_enter',
    muted: false,
    enabled: true,
    status: 'online',
    origin: 'release_builtin',
    ...extra,
  }
}

function action(extra: Partial<OntologyAction> = {}): OntologyAction {
  return {
    id: 'act-stop',
    name: 'stop_device',
    displayName: '停机检修',
    objectTypeId: 'device',
    parameters: [],
    rules: [],
    requiresApproval: true,
    createdAt: at,
    updatedAt: at,
    ...extra,
  }
}

describe('sentinelState', () => {
  it('在线 / 影子 / 停用', () => {
    expect(sentinelState(sentinel())).toEqual({ label: '在线', tone: 'success' })
    expect(sentinelState(sentinel({ status: 'shadow' }))).toEqual({ label: '影子运行', tone: 'warning' })
    expect(sentinelState(sentinel({ muted: true }))).toEqual({ label: '影子运行', tone: 'warning' })
    expect(sentinelState(sentinel({ enabled: false }))).toEqual({ label: '已停用', tone: 'neutral' })
  })

  it('动态哨兵先看兼容性与试跑', () => {
    const dynamic = sentinel({ origin: 'assistant_dynamic', validationReport: { passed: false, errors: [] } })
    expect(sentinelState(dynamic)).toEqual({ label: '版本不兼容', tone: 'error' })
    expect(sentinelState(sentinel({ origin: 'assistant_dynamic', validationReport: { passed: true, errors: [] }, trialCurrent: false })))
      .toEqual({ label: '待试跑', tone: 'warning' })
    expect(sentinelState(sentinel({ origin: 'assistant_dynamic', validationReport: { passed: true, errors: [] }, trialCurrent: true })))
      .toEqual({ label: '在线', tone: 'success' })
  })
})

describe('触发时机文案', () => {
  it('触发语义有中文映射，未知值原样返回', () => {
    expect(sentinelTriggerModeLabel('on_enter')).toBe('实例新进入匹配集时触发')
    expect(sentinelTriggerModeLabel('on_pattern')).toBe('按事件模式触发')
    expect(sentinelTriggerModeLabel('custom_mode')).toBe('custom_mode')
    expect(sentinelTriggerModeLabel(undefined)).toBe('实例新进入匹配集时触发')
  })

  it('触发方式列出去重后的来源，全关时说明仅手动运行', () => {
    expect(sentinelTriggerSummary(sentinel({ onChange: true, onSchedule: true }))).toEqual(['数据变更触发', '每 300 秒定时扫描'])
    expect(sentinelTriggerSummary(sentinel({ onChange: false }))).toEqual(['仅手动运行'])
  })

  it('事件模式摘要包含阶段、窗口、缺失分支与聚合阈值', () => {
    const text = sentinelPatternSummary({
      stages: [{ alias: 'a', objectTypeId: 'device' }, { alias: 'b', objectTypeId: 'alarm' }],
      within: 600,
      absence: { enabled: true },
      aggregate: { property: 'count', function: 'count', window: 600, threshold: 3, comparison: 'gt' },
      condition: 'a.code == b.code',
    })
    expect(text).toContain('a → b')
    expect(text).toContain('窗口 600 秒')
    expect(text).toContain('含缺失分支')
    expect(text).toContain('count(count) > 3 / 600 秒')
    expect(text).toContain('模式条件 a.code == b.code')
  })

  it('事件模式缺省窗口回落到 3600 秒', () => {
    expect(sentinelPatternSummary({ stages: [{ alias: 'a', objectTypeId: 'device' }] })).toContain('窗口 3600 秒')
  })
})

describe('处置动作摘要', () => {
  it('补齐动作名与参数绑定键；快照里缺失的动作如实标记不可用', () => {
    const summaries = sentinelActionSummaries(
      { actions: [action()] },
      sentinel({ actionIds: ['act-stop', 'act-gone'], actionParameters: { 'act-stop': { reason: '高温' } } }),
    )
    expect(summaries[0]).toEqual({ id: 'act-stop', label: '停机检修', requiresApproval: true, available: true, parameterNames: ['reason'] })
    expect(summaries[1]).toEqual({ id: 'act-gone', label: 'act-gone', requiresApproval: false, available: false, parameterNames: [] })
  })
})

describe('conditionRowsLabel', () => {
  it('有条件行给条数，只有表达式时指向表达式，两者皆无返回 null', () => {
    expect(conditionRowsLabel({ condition: 'a > 1', conditionRows: [{ leftAlias: 'a', leftProp: 'v', op: '>', rightKind: 'value', rightValue: 1 }] })).toBe('1 条')
    expect(conditionRowsLabel({ condition: 'a > 1' })).toBe('以表达式为准')
    expect(conditionRowsLabel({})).toBeNull()
  })
})

describe('sentinelOriginLabel', () => {
  it('区分公共哨兵与动态哨兵', () => {
    expect(sentinelOriginLabel(sentinel())).toBe('公共哨兵')
    expect(sentinelOriginLabel(sentinel({ origin: 'assistant_dynamic' }))).toBe('动态哨兵')
  })
})
