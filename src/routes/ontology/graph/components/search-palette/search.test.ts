import { describe, expect, it } from 'vitest'
import type { ObjectType } from '@/interfaces/ontology/model'
import { EMPTY_STRUCTURE, type GraphStructure } from '../../model'
import { SEARCH_LIMIT, searchDefinitions } from './search'

const at = '2026-01-01T00:00:00.000Z'

function object(id: string, name: string, displayName: string, properties: Array<[string, string]> = []): ObjectType {
  return {
    id,
    name,
    display_name: displayName,
    primary_key: '',
    properties: properties.map(([propertyName, label], index) => ({ id: `${id}-${index}`, name: propertyName, display_name: label, type: 'string', required: false })),
    created_at: at,
    updated_at: at,
  }
}

const structure: GraphStructure = {
  ...EMPTY_STRUCTURE,
  objectTypes: [
    object('order', 'sales_order', '订单', [['amount', '金额'], ['customer_code', '客户编码']]),
    object('customer', 'customer', '客户', [['name', '名称']]),
  ],
  linkTypes: [
    { id: 'placed', name: 'placed_by', display_name: '下单客户', source_object_type_id: 'order', target_object_type_id: 'customer', cardinality: 'many-to-one', created_at: at, updated_at: at },
  ],
  actions: [
    { id: 'approve', name: 'approve_order', display_name: '审批订单', object_type_id: 'order', parameters: [], rules: [], requires_approval: false, created_at: at, updated_at: at },
  ],
  functions: [
    { id: 'total', name: 'order_total', display_name: '订单总额', function_type: 'object', language: 'expression', parameters: [], return_type: 'number', body: '1', enabled: true, created_at: at, updated_at: at },
  ],
}

describe('searchDefinitions', () => {
  it('空关键字列出全部，副标题是技术名', () => {
    const hits = searchDefinitions(structure, '  ')
    expect(hits.map((hit) => `${hit.kind}:${hit.id}`)).toEqual(['object:order', 'object:customer', 'link:placed', 'action:approve', 'function:total'])
    expect(hits[0].sub).toBe('sales_order')
  })

  it('名称和显示名不区分大小写包含匹配', () => {
    expect(searchDefinitions(structure, 'ORDER').map((hit) => hit.id)).toEqual(['order', 'approve', 'total'])
    expect(searchDefinitions(structure, '订单').map((hit) => hit.id)).toEqual(['order', 'approve', 'total'])
  })

  it('对象按属性名或属性显示名命中时显示「属性命中: 属性名」', () => {
    expect(searchDefinitions(structure, 'amount')).toEqual([{ kind: 'object', id: 'order', label: '订单', sub: '属性命中: amount', icon: undefined }])
    const [byLabel] = searchDefinitions(structure, '金额')
    expect(byLabel.sub).toBe('属性命中: amount')
    // 对象名和属性都命中时，副标题优先显示属性命中（同参考）
    const customerHits = searchDefinitions(structure, 'customer')
    expect(customerHits.find((hit) => hit.id === 'order')?.sub).toBe('属性命中: customer_code')
    expect(customerHits.find((hit) => hit.id === 'customer')?.sub).toBe('customer')
  })

  it('关系、动作、函数不匹配属性名', () => {
    expect(searchDefinitions(structure, '名称').map((hit) => hit.kind)).toEqual(['object'])
  })

  it(`最多返回 ${SEARCH_LIMIT} 条`, () => {
    const many: GraphStructure = {
      ...EMPTY_STRUCTURE,
      objectTypes: Array.from({ length: 40 }, (_, index) => object(`o${index}`, `item_${index}`, `物品 ${index}`)),
    }
    expect(searchDefinitions(many, 'item')).toHaveLength(SEARCH_LIMIT)
  })
})
