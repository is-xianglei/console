import { describe, expect, it } from 'vitest'
import type { BusinessCanvas } from '@/interfaces/ontology/model'
import {
  BUSINESS_MODEL_SECTIONS,
  businessCatalog,
  businessDetailRows,
  businessElementName,
} from './business-model'

const CANVAS: BusinessCanvas = {
  objects: [{
    id: 'bo-device', name: 'device', display_name: '设备',
    key_attribute: 'code',
    attributes: [{ name: 'code', display_name: '编号', type_hint: 'string' }],
    relations: [{ name: 'line', display_name: '所属产线', target: '产线' }],
  }],
  actors: [{
    id: 'ba-team', name: 'team', display_name: '班组', kind: 'org',
    responsibilities: ['巡检', '抢修'], key_attribute: 'team_id',
  }],
  behaviors: [{
    id: 'bb-stop', name: 'stop', display_name: '停机', trigger: '过温',
    actor: '班组', object: '设备', outcome: '停机完成', constraints: ['需值班长确认'], needs_approval: true,
  }],
  events: [{
    id: 'be-alarm', name: 'alarm', display_name: '告警上报', source: '传感器',
    payload: ['测点', '读数'], consequences: ['生成工单'],
  }],
  rules: [{
    id: 'br-hot', name: 'hot', display_name: '过温规则', kind: 'alert',
    applies_to: '设备', statement: '温度超过上限即告警', error_message: '温度超限',
  }],
  processes: [{
    id: 'bp-repair', name: 'repair', display_name: '维修闭环', goal: '快速恢复',
    trigger: '告警命中', expected_outcome: '设备恢复运行',
    steps: [
      { seq: 2, name: '派工', actor: '班长', behavior: null },
      { seq: 1, name: '告警确认', actor: null, behavior: null },
    ],
    branches: [{ condition: '备件不足' }],
    metrics: [{ name: 'mttr', display_name: '平均修复时长' }],
  }],
  scenarios: [{
    id: 'bs-hot', name: 'hot-scenario', display_name: '高温停机', goal: '避免烧毁',
    process_ref: '维修闭环', expected_outcome: '设备安全停机',
    actors: ['班组'], objects: ['设备'], behaviors: ['停机'], steps: ['确认', '停机'],
    branches: [{ condition: '温度回落' }],
  }],
}

describe('businessCatalog', () => {
  it('按七类固定顺序列有内容的类别', () => {
    const catalog = businessCatalog(CANVAS)
    expect(catalog.map((group) => group.section.label)).toEqual(['对象模型', '主体模型', '行为模型', '事件模型', '规则模型', '流程模型', '场景模型'])
    expect(catalog[0].elements).toHaveLength(1)
  })

  it('空画布与 null 返回空目录', () => {
    expect(businessCatalog(null)).toEqual([])
    const empty = Object.fromEntries(BUSINESS_MODEL_SECTIONS.map((section) => [section.key, []])) as unknown as BusinessCanvas
    expect(businessCatalog(empty)).toEqual([])
  })

  it('每类都有图标名', () => {
    expect(BUSINESS_MODEL_SECTIONS.every((section) => section.icon.startsWith('i-lucide-'))).toBe(true)
  })
})

describe('businessDetailRows', () => {
  it('对象模型列出主键、属性与关系', () => {
    expect(businessDetailRows(CANVAS, 'objects', 'bo-device')).toEqual([
      { label: '主键', value: 'code' },
      { label: '属性', value: '编号' },
      { label: '关系', value: '所属产线' },
    ])
  })

  it('主体模型把 kind 翻成中文', () => {
    expect(businessDetailRows(CANVAS, 'actors', 'ba-team')).toEqual([
      { label: '主体类型', value: '组织' },
      { label: '职责', value: '巡检、抢修' },
      { label: '主键', value: 'team_id' },
    ])
  })

  it('行为模型标注审批要求', () => {
    expect(businessDetailRows(CANVAS, 'behaviors', 'bb-stop')).toContainEqual({ label: '审批要求', value: '执行前需要审批' })
  })

  it('流程步骤按 seq 排序后拼接', () => {
    expect(businessDetailRows(CANVAS, 'processes', 'bp-repair')).toContainEqual({ label: '流程步骤', value: '告警确认 → 派工' })
  })

  it('规则类型翻译成中文', () => {
    expect(businessDetailRows(CANVAS, 'rules', 'br-hot')).toContainEqual({ label: '规则类型', value: '告警' })
  })

  it('未知 id 返回空行，空值字段整行跳过', () => {
    expect(businessDetailRows(CANVAS, 'objects', 'ghost')).toEqual([])
    const blank = { ...CANVAS, events: [{ id: 'be-x', name: 'x', display_name: 'x', source: 's', payload: [], consequences: [] }] }
    expect(businessDetailRows(blank, 'events', 'be-x')).toEqual([{ label: '事件来源', value: 's' }])
  })
})

describe('businessElementName', () => {
  it('显示名优先，缺省回落到技术名', () => {
    expect(businessElementName(CANVAS.objects[0])).toBe('设备')
    expect(businessElementName({ ...CANVAS.objects[0], display_name: '' })).toBe('device')
  })
})
