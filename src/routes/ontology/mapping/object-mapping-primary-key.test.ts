import { describe, expect, it } from 'vitest'
import type { ObjectType, OntologyProperty } from '@/interfaces/ontology/model'
import { resolveObjectMappingPrimaryKey } from './object-mapping-primary-key'

function property(name: string, type: OntologyProperty['type'] = 'string'): OntologyProperty {
  return { id: `prop-${name}`, name, display_name: name, type, required: false }
}

function object(primaryKey: string, properties: OntologyProperty[]): Pick<ObjectType, 'primary_key' | 'properties'> {
  return { primary_key: primaryKey, properties }
}

describe('resolveObjectMappingPrimaryKey', () => {
  it('主键属性有线时取连线上的列', () => {
    const result = resolveObjectMappingPrimaryKey(object('code', [property('code')]), { code: 'device_code' })
    expect(result).toEqual({ ok: true, column: 'device_code', property: expect.objectContaining({ name: 'code' }), source: 'edge' })
  })

  it('已有映射显式写了 __primary_key__ 时优先用它', () => {
    const result = resolveObjectMappingPrimaryKey(object('code', [property('code')]), { code: 'device_code' }, { __primary_key__: 'legacy_code' })
    expect(result).toMatchObject({ ok: true, column: 'legacy_code', source: 'explicit' })
  })

  it('空字符串的 __primary_key__ 不算显式指定', () => {
    const result = resolveObjectMappingPrimaryKey(object('code', [property('code')]), { code: 'device_code' }, { __primary_key__: '  ' })
    expect(result).toMatchObject({ ok: true, column: 'device_code', source: 'edge' })
  })

  it('对象没设主键', () => {
    expect(resolveObjectMappingPrimaryKey(object('', [property('code')]), {})).toEqual({ ok: false, issue: 'object_primary_key_missing' })
  })

  it('主键定义指向不存在的属性', () => {
    expect(resolveObjectMappingPrimaryKey(object('missing', [property('code')]), { code: 'device_code' }))
      .toEqual({ ok: false, issue: 'primary_key_property_missing' })
  })

  it('主键属性没有连线时带上属性供提示文案使用', () => {
    const result = resolveObjectMappingPrimaryKey(object('code', [property('code'), property('name')]), { name: 'device_name' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issue).toBe('primary_key_edge_missing')
      expect(result.property?.name).toBe('code')
    }
  })

  it('主键用属性 id 定义时同样能识别', () => {
    const result = resolveObjectMappingPrimaryKey(object('prop-code', [property('code')]), { code: 'device_code' })
    expect(result).toMatchObject({ ok: true, column: 'device_code' })
  })
})
