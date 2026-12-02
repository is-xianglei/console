import { describe, expect, it } from 'vitest'
import { mappingTargetId } from './mapping-target'

const types = [{ id: 'device' }, { id: 'site' }]

describe('映射目标（照参考 target_object_type_id || resolved_object_type.id）', () => {
  it('现存的本地绑定优先，没保存的改绑立刻生效', () => {
    expect(mappingTargetId({ target_object_type_id: 'site', resolved_object_type: { id: 'device', name: 'device', display_name: '设备' } }, types)).toBe('site')
  })

  it('没绑定或绑定失效时用后端解析结果，不在前端按名称匹配', () => {
    expect(mappingTargetId({ target_object_type_id: null, resolved_object_type: { id: 'device', name: 'device', display_name: '设备' } }, types)).toBe('device')
    expect(mappingTargetId({ target_object_type_id: 'gone', resolved_object_type: { id: 'site', name: 'site', display_name: '站点' } }, types)).toBe('site')
    expect(mappingTargetId({ target_object_type_id: null, resolved_object_type: null }, types)).toBeNull()
    expect(mappingTargetId({ target_object_type_id: null }, types)).toBeNull()
  })

  it('解析结果指向的类型已被删掉时为 null', () => {
    expect(mappingTargetId({ target_object_type_id: null, resolved_object_type: { id: 'gone', name: 'x', display_name: 'x' } }, types)).toBeNull()
  })
})
