import { describe, expect, it } from 'vitest'
import type { LinkType, ObjectType, OntologyAction, OntologyFunction, OntologyProperty } from '@/interfaces/ontology/model'
import { EMPTY_STRUCTURE, type GraphStructure } from '../../model'
import { buildCards, CARD_PARAMETER_LIMIT, CARD_PROPERTY_LIMIT, type ActionCard, type FunctionCard, type LinkCard, type ObjectCard } from './cards'

const at = '2026-01-01T00:00:00.000Z'

function property(index: number, extra: Partial<OntologyProperty> = {}): OntologyProperty {
  return { id: `p${index}`, name: `field_${index}`, display_name: `字段 ${index}`, type: 'string', required: false, ...extra }
}

const order: ObjectType = {
  id: 'order',
  name: 'order',
  display_name: '订单',
  description: '销售订单',
  icon: 'i-lucide-receipt',
  color: '#2563eb',
  primary_key: 'field_0',
  properties: Array.from({ length: 10 }, (_, index) => property(index, index === 0 ? { required: true, type: 'number' } : {})),
  created_at: at,
  updated_at: at,
}

const customer: ObjectType = {
  id: 'customer',
  name: 'customer',
  display_name: '客户',
  primary_key: 'code',
  properties: [],
  created_at: at,
  updated_at: at,
}

const placed: LinkType = {
  id: 'placed',
  name: 'placed',
  display_name: '下单',
  source_object_type_id: 'customer',
  target_object_type_id: 'order',
  cardinality: 'one-to-many',
  source_role: '买方',
  properties: [property(1, { display_name: '', required: true })],
  created_at: at,
  updated_at: at,
}

const dangling: LinkType = { ...placed, id: 'dangling', target_object_type_id: 'missing', cardinality: 'many-to-many', source_role: undefined, properties: undefined }

const approve: OntologyAction = {
  id: 'approve',
  name: 'approve',
  display_name: '审批',
  object_type_id: 'order',
  parameters: [{ id: 'reason', name: 'reason', display_name: '原因', type: 'string', required: true }],
  rules: [
    { id: 'r1', type: 'update_property', name: '改状态', enabled: true, order: 0, config: { type: 'update_property', target_property: 'status', value_source: 'constant', value: 'ok' } },
    { id: 'r2', type: 'webhook', name: '通知', enabled: false, order: 1, config: { type: 'webhook', url: '', method: 'POST' } },
  ],
  requires_approval: false,
  created_at: at,
  updated_at: at,
}

function fn(id: string, extra: Partial<OntologyFunction>): OntologyFunction {
  return { id, name: id, display_name: id, function_type: 'object', language: 'expression', parameters: [], return_type: 'number', body: '1', enabled: true, created_at: at, updated_at: at, ...extra }
}

const structure: GraphStructure = {
  ...EMPTY_STRUCTURE,
  objectTypes: [order, customer],
  linkTypes: [placed, dangling],
  actions: [approve],
  functions: [
    fn('total', {
      target_object_type_id: 'order',
      parameters: Array.from({ length: 5 }, (_, index) => ({ id: `fp${index}`, name: `arg_${index}`, type: 'number' as const, required: index === 0 })),
    }),
    fn('check', { function_type: 'action_validation', target_action_id: 'approve', return_type: 'validation_result' }),
    fn('orphan', { function_type: 'object_set' }),
  ],
}

describe('buildCards', () => {
  it('对象：描述、主键、属性总数与前 8 个属性', () => {
    const [card] = buildCards(structure, 'object') as ObjectCard[]
    expect(card).toMatchObject({ title: '订单', name: 'order', description: '销售订单', icon: 'i-lucide-receipt', primaryKey: 'field_0', propertyCount: 10, moreProperties: 2 })
    expect(card.properties).toHaveLength(CARD_PROPERTY_LIMIT)
    expect(card.properties[0]).toEqual({ id: 'p0', label: '字段 0', type: 'number', required: true })
  })

  it('对象：没有图标时用默认图标，没有属性时不留余数', () => {
    const card = (buildCards(structure, 'object') as ObjectCard[])[1]
    expect(card.icon).toBe('i-lucide-box')
    expect(card.description).toBe('')
    expect(card.properties).toEqual([])
    expect(card.moreProperties).toBe(0)
  })

  it('关系：两端名称、基数、角色与关系属性；找不到的对象显示「未知对象」', () => {
    const [first, second] = buildCards(structure, 'link') as LinkCard[]
    expect(first).toMatchObject({ source: '客户', target: '订单', cardinality: '1:N', sourceRole: '买方', targetRole: '' })
    // 显示名为空时退回技术名
    expect(first.properties).toEqual([{ id: 'p1', label: 'field_1', type: 'string', required: true }])
    expect(second).toMatchObject({ target: '未知对象', cardinality: 'N:N', sourceRole: '', properties: [] })
  })

  it('动作：关联对象、参数必填、规则启停与原始类型名', () => {
    const [card] = buildCards(structure, 'action') as ActionCard[]
    expect(card.objectLabel).toBe('订单')
    expect(card.parameters).toEqual([{ id: 'reason', label: 'reason', type: 'string', required: true }])
    expect(card.rules).toEqual([
      { id: 'r1', name: '改状态', type: 'update_property', enabled: true },
      { id: 'r2', name: '通知', type: 'webhook', enabled: false },
    ])
  })

  it('函数：绑定对象或动作、返回类型、前 3 个参数', () => {
    const [total, check, orphan] = buildCards(structure, 'function') as FunctionCard[]
    expect(total).toMatchObject({ name: 'total()', functionType: 'object', target: '订单', returnType: 'number', moreParameters: 2 })
    expect(total.parameters).toHaveLength(CARD_PARAMETER_LIMIT)
    expect(total.parameters[0]).toEqual({ id: 'fp0', label: 'arg_0', type: 'number', required: true })
    expect(check).toMatchObject({ functionType: 'action_validation', target: '审批', returnType: 'validation_result', moreParameters: 0 })
    expect(orphan.target).toBe('未绑定')
  })
})
