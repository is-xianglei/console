import { describe, expect, it } from 'vitest'
import type { ActionEffect, InstanceFact, TrialRun } from '@/interfaces/ontology/model'
import {
  actionLogErrors,
  actionResultMeta,
  approvalRateTone,
  approvedExecutionError,
  autonomyChangeTitle,
  autoRunsText,
  booleanOptionOf,
  canPromote,
  causedByTitle,
  datasetVersionLabel,
  datasetVersionTitle,
  collectAllPages,
  countByType,
  decisionText,
  definitionLevel,
  derivedFromTitle,
  effectIcon,
  effectPreview,
  factPropertyNames,
  factSourceMeta,
  factTimelineMark,
  factValueText,
  filterFacts,
  firingCountText,
  firingTone,
  formatAggregateValue,
  localMinuteNow,
  replayRows,
  formatCellValue,
  formatPercent,
  functionNeedsInstance,
  functionReturnText,
  instanceCellValue,
  instanceLabel,
  isPrimaryKey,
  logStatusIcon,
  notificationMeta,
  matchesKeyword,
  objectTypeOptionLabel,
  pageSlice,
  parametersText,
  parseBooleanOption,
  parseNumberInput,
  pendingInitiator,
  promoteConditionText,
  propertyPreview,
  readOnlyHint,
  recommendationTone,
  resolveFactPointer,
  runtimeCapabilities,
  runtimeStage,
  shortPointer,
  trialCounters,
  UNSET_OPTION,
  visibleProperties,
  withParameter,
} from './runtime-model'

const fact = (over: Partial<InstanceFact>): InstanceFact => ({
  id: 1,
  instance_id: 'oi_1',
  property_name: 'status',
  value: 'open',
  present: true,
  kind: 'property',
  source: 'manual',
  recorded_at: '2026-12-01T08:00:00Z',
  ...over,
})

describe('可用阶段', () => {
  it('当前发布不论 runtime 还是 release 快照都按 runtime 处理', () => {
    expect(runtimeStage('release', true)).toBe('runtime')
    expect(runtimeStage('release', false)).toBe('release')
    expect(runtimeStage('trial', false)).toBe('trial')
  })

  it('照参考能力表：实例和运行历史在当前发布与试跑可用，执行类只在当前发布', () => {
    expect(runtimeCapabilities('runtime')).toEqual({
      stage: 'runtime',
      canBrowseInstances: true,
      canViewRunHistory: true,
      canManageAutonomy: true,
      canRunActions: true,
      canTestFunctions: true,
      runtimeDisabledReason: undefined,
    })
    expect(runtimeCapabilities('trial')).toMatchObject({
      canBrowseInstances: true,
      canViewRunHistory: true,
      canManageAutonomy: false,
      canRunActions: false,
      canTestFunctions: false,
      runtimeDisabledReason: '可查看隔离试跑数据；正式动作、函数和治理操作不可执行',
    })
    expect(runtimeCapabilities('draft')).toMatchObject({ canBrowseInstances: false, canViewRunHistory: false, runtimeDisabledReason: '草稿可查看完整定义，但不承载实例或执行数据' })
    expect(runtimeCapabilities('release').runtimeDisabledReason).toBe('可查看完整历史定义，但不读取当前正式运行数据')
    expect(runtimeCapabilities('archived').runtimeDisabledReason).toBe('可查看完整归档定义，但不读取当前正式运行数据')
  })

  it('菜单只读提示：不可用时标「仅查看 · 原因」', () => {
    expect(readOnlyHint(false, '草稿可查看完整定义，但不承载实例或执行数据')).toBe('仅查看 · 草稿可查看完整定义，但不承载实例或执行数据')
    expect(readOnlyHint(true, '原因')).toBeUndefined()
    expect(readOnlyHint(false, undefined)).toBeUndefined()
  })
})

describe('候选实例', () => {
  const objectType = { primary_key: 'p1', properties: [{ id: 'p1', name: 'code' }, { id: 'p2', name: 'qty' }] } as never

  it('实例下拉显示主键属性值，取不到时退回主键值和实例 ID', () => {
    expect(instanceLabel({ id: 'oi_1', properties: { code: 'A-01' } }, objectType)).toBe('A-01')
    expect(instanceLabel({ id: 'oi_1', primary_key_value: 'pk', properties: {} }, objectType)).toBe('pk')
    expect(instanceLabel({ id: 'oi_1', properties: { code: '' } }, objectType)).toBe('oi_1')
    expect(instanceLabel({ id: 'oi_1', properties: { code: 'A' } }, undefined)).toBe('oi_1')
  })

  it('逐页拉全量直到够数', async () => {
    const all = Array.from({ length: 5 }, (_, index) => index)
    const calls: number[] = []
    const result = await collectAllPages(async (page, pageSize) => {
      calls.push(page)
      return { items: all.slice((page - 1) * pageSize, page * pageSize), total: all.length }
    }, 2)
    expect(result).toEqual(all)
    expect(calls).toEqual([1, 2, 3])
    expect(await collectAllPages(async () => ({ items: [], total: 3 }), 2)).toEqual([])
  })

  it('版本工作区实例：按类型计数、关键词匹配、前端分页', () => {
    const rows = [
      { id: 'oi_1', object_type_id: 't1', properties: { name: 'Alpha' } },
      { id: 'oi_2', object_type_id: 't1', properties: { name: 'beta' } },
      { id: 'oi_3', object_type_id: 't2', primary_key_value: 'PK-9', properties: {} },
    ]
    expect(countByType(rows)).toEqual({ t1: 2, t2: 1 })
    expect(rows.filter((row) => matchesKeyword(row, 'ALPHA')).map((row) => row.id)).toEqual(['oi_1'])
    expect(rows.filter((row) => matchesKeyword(row, 'pk-9')).map((row) => row.id)).toEqual(['oi_3'])
    expect(rows.filter((row) => matchesKeyword(row, '  '))).toHaveLength(3)
    expect(pageSlice([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4])
    expect(pageSlice([1, 2, 3], 0, 2)).toEqual([1, 2])
  })
})

describe('执行动作', () => {
  it('布尔参数三态：「--」不传', () => {
    expect(booleanOptionOf(undefined)).toBe(UNSET_OPTION)
    expect(booleanOptionOf(true)).toBe('true')
    expect(booleanOptionOf(false)).toBe('false')
    expect(parseBooleanOption('true')).toBe(true)
    expect(parseBooleanOption('false')).toBe(false)
    expect(parseBooleanOption(UNSET_OPTION)).toBeUndefined()
  })

  it('数字参数清空不传；写入 undefined 时去掉该键', () => {
    expect(parseNumberInput('')).toBeUndefined()
    expect(parseNumberInput('3.5')).toBe(3.5)
    expect(parseNumberInput(0)).toBe(0)
    expect(parseNumberInput('abc')).toBeUndefined()
    expect(withParameter({ a: 1 }, 'b', 2)).toEqual({ a: 1, b: 2 })
    expect(withParameter({ a: 1, b: 2 }, 'b', undefined)).toEqual({ a: 1 })
  })

  it('效果与规则类型图标：全名和参考短名都认，其余落到默认', () => {
    expect(effectIcon('create_object')).toEqual({ icon: 'i-lucide-circle-plus', tone: 'success' })
    expect(effectIcon('create')).toEqual(effectIcon('create_object'))
    expect(effectIcon('update_property').icon).toBe('i-lucide-square-pen')
    expect(effectIcon('delete_link').icon).toBe('i-lucide-arrow-right')
    expect(effectIcon('create_link').icon).toBe('i-lucide-arrow-right')
    expect(effectIcon('notification').icon).toBe('i-lucide-bell')
    expect(effectIcon('validation').icon).toBe('i-lucide-file-text')
    expect(effectIcon('webhook').tone).toBe('neutral')
  })

  it('结果文案照参考', () => {
    expect(actionResultMeta('validated').label).toBe('模拟执行成功')
    expect(actionResultMeta('success').label).toBe('执行成功')
    expect(actionResultMeta('pending')).toMatchObject({ label: '已提交，等待人工审批', tone: 'info' })
    expect(actionResultMeta('failed')).toMatchObject({ label: '校验未通过', tone: 'warning' })
    expect(actionResultMeta('rolled_back')).toMatchObject({ label: '执行失败', tone: 'error' })
  })

  it('错误列表：执行错误在前，去重去空', () => {
    expect(actionLogErrors({ error_message: '目标不存在', validation_errors: ['数量必须大于 0', '目标不存在', ' '] })).toEqual(['目标不存在', '数量必须大于 0'])
    expect(actionLogErrors({})).toEqual([])
  })
})

describe('运行历史', () => {
  it('效果只列前 4 条并给总数', () => {
    const effects = Array.from({ length: 6 }, (_, index): ActionEffect => ({ type: 'update_property', description: `改 ${index}` }))
    const preview = effectPreview(effects)
    expect(preview.items).toHaveLength(4)
    expect(preview).toMatchObject({ total: 6, more: true })
    expect(effectPreview(undefined)).toEqual({ items: [], total: 0, more: false })
    expect(effectPreview(effects.slice(0, 4)).more).toBe(false)
  })

  it('批准/拒绝的人与原因', () => {
    expect(decisionText({ status: 'approved', decided_by: '张三', decision_reason: null })).toBe('已由 用户 张三 批准执行')
    expect(decisionText({ status: 'rejected', decided_by: '李四', decision_reason: '读数抖动' })).toBe('已被 用户 李四 拒绝（读数抖动）')
    expect(decisionText({ status: 'approved', decided_by: null, decision_reason: null })).toBe('已批准执行')
    expect(decisionText({ status: 'success', decided_by: '张三', decision_reason: null })).toBeNull()
  })

  it('待审批卡片的参数与发起人', () => {
    expect(parametersText({ qty: 3, note: 'a' })).toBe('qty=3，note="a"')
    expect(parametersText({})).toBe('')
    expect(pendingInitiator({ actor_id: '张三' })).toBe('用户 张三')
    expect(pendingInitiator({ actor_id: null })).toBe('哨兵自动触发')
  })

  it('Action 日志状态图标', () => {
    expect(logStatusIcon('success')).toEqual({ icon: 'i-lucide-circle-check', tone: 'success' })
    expect(logStatusIcon('pending')).toEqual({ icon: 'i-lucide-hand', tone: 'info' })
    expect(logStatusIcon('executing')).toEqual({ icon: 'i-lucide-refresh-cw', tone: 'warning' })
    expect(logStatusIcon('rejected')).toEqual({ icon: 'i-lucide-circle-x', tone: 'warning' })
    expect(logStatusIcon('failed')).toEqual({ icon: 'i-lucide-circle-x', tone: 'error' })
  })

  it('批准后技术执行失败要报错', () => {
    expect(approvedExecutionError({ execution_log: { status: 'success' } as never })).toBeNull()
    expect(approvedExecutionError({ execution_log: { status: 'failed', error_message: '库存不足' } as never })).toBe('库存不足')
    expect(approvedExecutionError({})).toBe('审批决策已记录，但动作技术执行失败；平台未将其标记为已执行。')
  })

  it('哨兵触发行', () => {
    expect(firingTone('fired')).toBe('success')
    expect(firingTone('error')).toBe('error')
    expect(firingTone('no_match')).toBe('neutral')
    expect(firingTone('no_change')).toBe('warning')
    expect(firingCountText(3, 0)).toBe('命中 3 项')
    expect(firingCountText(3, 2)).toBe('命中 3 项 · 执行 2 个动作')
  })

  it('隔离试跑计数网格', () => {
    const trial = { result: { counts: { objects: 12, links: 4, facts: 30, datasets: 2 } } } as unknown as TrialRun
    expect(trialCounters(trial)).toEqual([
      { key: 'objects', label: '对象实例', value: 12 },
      { key: 'links', label: '关系实例', value: 4 },
      { key: 'facts', label: '事实', value: 30 },
      { key: 'datasets', label: '数据集版本', value: 2 },
    ])
    expect(trialCounters(null)).toEqual([])
  })
})

describe('自治等级', () => {
  it('批准率进度条：达标绿、过半黄、其余红', () => {
    expect(approvalRateTone(0.95, 0.9)).toBe('success')
    expect(approvalRateTone(0.6, 0.9)).toBe('warning')
    expect(approvalRateTone(0.2, 0.9)).toBe('error')
    expect(approvalRateTone(null, 0.9)).toBe('error')
    expect(formatPercent(null)).toBe('—')
    expect(formatPercent(0.876)).toBe('88%')
  })

  it('建议着色与自动执行文案', () => {
    expect(recommendationTone('promote')).toBe('success')
    expect(recommendationTone('demote')).toBe('error')
    expect(recommendationTone('observe')).toBe('neutral')
    expect(recommendationTone(null)).toBe('neutral')
    expect(autoRunsText({ total: 5, failed: 0 })).toBe('自动执行 5 次')
    expect(autoRunsText({ total: 5, failed: 2 })).toBe('自动执行 5 次（失败 2）')
  })

  it('只有后端建议晋升时才能升 L2，否则给出门槛', () => {
    expect(canPromote({ level: 'L1', recommendation: 'promote' })).toBe(true)
    expect(canPromote({ level: 'L1', recommendation: 'observe' })).toBe(false)
    expect(canPromote({ level: 'L2', recommendation: 'promote' })).toBe(false)
    const stat = {
      decisions: { approved: 3, rejected: 1, total: 4, approval_rate: 0.75, recent_count: 4, recent_approval_rate: 0.75 },
      thresholds: { promote_min_decisions: 10, promote_rate: 0.9 },
    }
    expect(promoteConditionText(stat)).toBe('晋升条件：近 10 次决策批准率 ≥ 90%（当前 4 次 / 75%）')
  })

  it('切换确认文案与只读定义等级', () => {
    expect(autonomyChangeTitle('派单', 'L2')).toBe('确定把「派单」晋升到 L2（关闭人工审批，命中即自动执行）？')
    expect(autonomyChangeTitle('派单', 'L1')).toBe('确定把「派单」降级到 L1（加回人工审批闸门）？')
    expect(definitionLevel(true)).toBe('L1')
    expect(definitionLevel(false)).toBe('L2')
    expect(definitionLevel(undefined)).toBe('L2')
  })
})

describe('实例浏览与函数测试', () => {
  const properties = [
    { id: 'p1', name: 'code', source: 'stored' as const },
    { id: 'p2', name: 'risk', source: 'computed' as const },
    { id: 'p3', name: 'qty' },
  ]

  it('主键按 id 或 name 匹配', () => {
    expect(isPrimaryKey(properties[0]!, 'code')).toBe(true)
    expect(isPrimaryKey(properties[0]!, 'p1')).toBe(true)
    expect(isPrimaryKey(properties[2]!, 'code')).toBe(false)
    expect(isPrimaryKey(properties[0]!, undefined)).toBe(false)
  })

  it('关掉派生属性时去掉计算列', () => {
    expect(visibleProperties(properties, true)).toHaveLength(3)
    expect(visibleProperties(properties, false).map((item) => item.name)).toEqual(['code', 'qty'])
  })

  it('派生列取 computed，对象值用 JSON', () => {
    const row = { properties: { code: 'A1', qty: { a: 1 } }, computed: { risk: 0.4 } }
    expect(instanceCellValue(row, properties[1]!)).toBe(0.4)
    expect(instanceCellValue(row, properties[0]!)).toBe('A1')
    expect(formatCellValue(instanceCellValue(row, properties[2]!))).toBe('{"a":1}')
    expect(formatCellValue(null)).toBe('-')
  })

  it('类型下拉带实例数', () => {
    expect(objectTypeOptionLabel('设备', 12)).toBe('设备 (12)')
    expect(objectTypeOptionLabel('设备', undefined)).toBe('设备')
  })

  it('属性预览只取前 8 项', () => {
    const props = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`k${index}`, index]))
    const preview = propertyPreview(props)
    expect(preview).toHaveLength(8)
    expect(preview[0]).toEqual({ key: 'k0', value: '0' })
    expect(propertyPreview({ name: 'x' })[0]).toEqual({ key: 'name', value: '"x"' })
  })

  it('对象函数和校验函数要选实例', () => {
    expect(functionNeedsInstance('object')).toBe(true)
    expect(functionNeedsInstance('action_validation')).toBe(true)
    expect(functionNeedsInstance('object_set')).toBe(false)
    expect(functionNeedsInstance(undefined)).toBe(false)
  })

  it('返回值：字符串原样，其余格式化 JSON', () => {
    expect(functionReturnText('ok')).toBe('ok')
    expect(functionReturnText({ a: 1 })).toBe('{\n  "a": 1\n}')
  })
})

describe('属性溯源', () => {
  const facts = [
    fact({ id: 3, property_name: 'status', supersedes_id: 1, caused_by: 'log:9' }),
    fact({ id: 2, property_name: 'qty', kind: 'derived', derived_from: [1] }),
    fact({ id: 1, property_name: 'status' }),
  ]

  it('属性筛选', () => {
    expect(factPropertyNames(facts)).toEqual(['status', 'qty'])
    expect(filterFacts(facts, 'status').map((item) => item.id)).toEqual([3, 1])
    expect(filterFacts(facts, '')).toHaveLength(3)
  })

  it('指针只跳本实例已加载的事实', () => {
    expect(resolveFactPointer(facts, 1)).toBe(1)
    expect(resolveFactPointer(facts, '2')).toBe(2)
    expect(resolveFactPointer(facts, 'log:9')).toBeNull()
    expect(resolveFactPointer(facts, null)).toBeNull()
  })

  it('时间线节点区分替代旧值和首个事实', () => {
    expect(factTimelineMark(facts[0]!)).toEqual({ label: '替代旧值', tone: 'primary' })
    expect(factTimelineMark(facts[2]!)).toEqual({ label: '首个事实', tone: 'success' })
  })

  it('来源文案照参考', () => {
    expect(factSourceMeta('manual').label).toBe('手工录入')
    expect(factSourceMeta('collector').label).toBe('数据采集')
    expect(factSourceMeta('import').label).toBe('批量导入')
    expect(factSourceMeta('editor-save').label).toBe('编辑器保存')
    expect(factSourceMeta('editor-save:cascade').label).toBe('编辑器级联清理')
    expect(factSourceMeta('action://a1')).toMatchObject({ icon: 'i-lucide-zap', label: 'action://a1' })
    expect(factSourceMeta('mapping:m1')).toMatchObject({ icon: 'i-lucide-database', tone: 'neutral', label: 'mapping:m1' })
  })

  it('值与指针提示', () => {
    expect(factValueText(null)).toBe('∅')
    expect(factValueText([1, 2])).toBe('[1,2]')
    expect(factValueText(5)).toBe('5')
    expect(causedByTitle('log:9', false)).toBe('因果指针 → log:9（指向动作执行/决策记录）')
    expect(causedByTitle('7', true)).toBe('因果指针 → 7（点击跳转）')
    expect(derivedFromTitle([1, 2])).toBe('推导自 2 条输入事实（点击跳到第一条）：\n1\n2')
    expect(shortPointer('log:123456789')).toBe('log:1234…')
    expect(shortPointer('log:9')).toBe('log:9')
  })
})

describe('事实的来源数据版本（参考 InstanceFactsDrawer.tsx:219-225）', () => {
  it('有数据集名时显示「数据集名 vN」，数据集已删时退回版本 ID', () => {
    expect(datasetVersionLabel({ source_dataset_version: 'devices v2', source_dataset_version_id: 57 })).toBe('devices v2')
    expect(datasetVersionLabel({ source_dataset_version: null, source_dataset_version_id: 57 })).toBe('#57')
    expect(datasetVersionTitle({ source_dataset_version: 'devices v2', source_dataset_version_id: 57 })).toBe('来源数据版本：devices v2（版本 ID 57）')
  })
})

describe('通知卡片（参考 RunHistoryPanel.tsx:400-423）', () => {
  it('底行依次是收件人、状态、发布、动作日志，缺的不列', () => {
    expect(notificationMeta({ recipient: '值班', status: 'delivered', ontology_version: 'v2', ontology_release_id: 9, action_log_id: 31 })).toBe(
      '→ 值班 · delivered · 发布 v2 · 动作日志 #31',
    )
    expect(notificationMeta({ recipient: '值班', status: 'delivered', ontology_version: null, ontology_release_id: null, action_log_id: null })).toBe('→ 值班 · delivered')
  })
})

describe('集合指标的值（参考 InstanceBrowser.tsx:303-313）', () => {
  it('整数原样、小数两位、布尔是否、数组项数、长对象截断', () => {
    expect(formatAggregateValue(3)).toBe('3')
    expect(formatAggregateValue(73.3333)).toBe('73.33')
    expect(formatAggregateValue(true)).toBe('是')
    expect(formatAggregateValue([1, 2])).toBe('2 项')
    expect(formatAggregateValue(null)).toBe('-')
    expect(formatAggregateValue({ text: 'x'.repeat(60) })).toMatch(/…$/)
  })
})

describe('时态回放（参考 InstanceFactsDrawer.tsx:96-113,264-327）', () => {
  it('「现在」填本地时间到分钟', () => {
    expect(localMinuteNow(new Date(2026, 11, 2, 9, 5, 37))).toBe('2026-12-02T09:05')
  })

  it('属性行先存储属性后派生属性，值按事实格式显示', () => {
    expect(replayRows({ properties: { status: 'ok', note: null }, computed: { temp_f: 194 } })).toEqual([
      { name: 'status', value: 'ok', derived: false },
      { name: 'note', value: '∅', derived: false },
      { name: 'temp_f', value: '194', derived: true },
    ])
  })
})
