import { describe, expect, it } from 'vitest'
import type { LinkType, ObjectType, OntologyAction, OntologyFunction, Sentinel } from '@/interfaces/ontology/model'
import { lintStructure } from './lint'
import {
  addElement,
  applyDelete,
  buildExportPackage,
  createAction,
  createObjectType,
  deleteImpact,
  EMPTY_STRUCTURE,
  layoutFromPositions,
  parseStructurePackage,
  patchProperty,
  positionsFromLayout,
  removeProperty,
  sanitizeIdentifier,
  suggestLinkNames,
  uniqueName,
  type GraphStructure,
} from './model'

const at = '2026-01-01T00:00:00.000Z'

function object(id: string, name: string, extra: Partial<ObjectType> = {}): ObjectType {
  return {
    id,
    name,
    displayName: name,
    primaryKey: 'code',
    properties: [{ id: `${id}-code`, name: 'code', displayName: '编码', type: 'string', required: true }],
    createdAt: at,
    updatedAt: at,
    ...extra,
  }
}

function link(id: string, source: string, target: string): LinkType {
  return { id, name: id, displayName: id, sourceObjectTypeId: source, targetObjectTypeId: target, cardinality: 'one-to-many', createdAt: at, updatedAt: at }
}

function action(id: string, objectTypeId: string, extra: Partial<OntologyAction> = {}): OntologyAction {
  return { id, name: id, displayName: id, objectTypeId, parameters: [], rules: [], requiresApproval: false, createdAt: at, updatedAt: at, ...extra }
}

function fn(id: string, extra: Partial<OntologyFunction> = {}): OntologyFunction {
  return {
    id, name: id, displayName: id, functionType: 'object', language: 'expression', parameters: [], returnType: 'number', body: '1', enabled: true, createdAt: at, updatedAt: at, ...extra,
  }
}

function sentinel(id: string, objectTypeId: string, actionIds: string[], linkTypeId?: string): Sentinel {
  return {
    id, ontologyId: 'o', name: id, displayName: id, bindings: [{ alias: 's', objectTypeId }], links: linkTypeId ? [{ from: 's', linkTypeId, to: 's' }] : [],
    actionIds, onChange: true, onSchedule: false, scanIntervalSeconds: 60, triggerMode: 'on_enter', muted: false, enabled: true, status: 'online',
  }
}

function fixture(): GraphStructure {
  return {
    objectTypes: [
      object('device', 'device', { properties: [
        { id: 'device-code', name: 'code', displayName: '编码', type: 'string', required: true },
        { id: 'device-health', name: 'health', displayName: '健康度', type: 'number', required: false, source: 'computed', functionId: 'fn-health' },
      ] }),
      object('line', 'line'),
      object('order', 'order', { properties: [
        { id: 'order-code', name: 'code', displayName: '编码', type: 'string', required: true },
        { id: 'order-score', name: 'score', displayName: '评分', type: 'number', required: false, source: 'computed', functionId: 'fn-line' },
      ] }),
    ],
    linkTypes: [link('lt-installed', 'device', 'line'), link('lt-order', 'order', 'device')],
    actions: [action('act-stop', 'device', { validationFunctionId: 'fn-stop-check' }), action('act-close', 'order')],
    functions: [
      fn('fn-health', { targetObjectTypeId: 'device' }),
      fn('fn-line', { targetObjectTypeId: 'line' }),
      fn('fn-stop-check', { functionType: 'action_validation', targetActionId: 'act-stop', returnType: 'validation_result' }),
    ],
    sentinels: [sentinel('sen-device', 'device', ['act-stop']), sentinel('sen-order', 'order', ['act-stop', 'act-close'])],
    mappings: [
      { id: 'map-device', curatedDatasetId: 'ds', entityClass: 'device', fieldMapping: {}, targetObjectTypeId: 'device', status: 'active', confidence: null },
      { id: 'map-line', curatedDatasetId: 'ds', entityClass: 'line', fieldMapping: {}, targetObjectTypeId: 'line', status: 'active', confidence: null },
    ],
    linkMappings: [
      { id: 'lm-installed', srcDatasetId: null, tgtDatasetId: null, edgeDatasetId: null, relationType: 'installed', srcKey: 'a', tgtKey: 'b', status: 'active', linkTypeId: 'lt-installed', fieldMapping: {} },
    ],
  }
}

describe('命名', () => {
  it('技术名只保留小写字母数字下划线并以字母开头', () => {
    expect(sanitizeIdentifier(' 9Order Item-No ')).toBe('order_item_no')
    expect(sanitizeIdentifier('设备')).toBe('')
  })

  it('重名时追加序号', () => {
    expect(uniqueName('device', ['device', 'device_2'])).toBe('device_3')
    expect(uniqueName('line', ['device'])).toBe('line')
  })

  it('建议关系名不与已有关系重名', () => {
    const structure = { ...fixture(), linkTypes: [...fixture().linkTypes, { ...link('x', 'device', 'line'), name: 'device_to_line' }] }
    expect(suggestLinkNames(structure, 'device', 'line')).toEqual({ name: 'device_to_line_2', displayName: 'device → line' })
  })
})

describe('新建', () => {
  it('新对象带主键属性且名称递增', () => {
    const first = createObjectType(EMPTY_STRUCTURE)
    expect(first.name).toBe('object_1')
    expect(first.primaryKey).toBe('id')
    expect(first.properties[0].name).toBe('id')
    const next = createObjectType(addElement(EMPTY_STRUCTURE, 'object', first))
    expect(next.name).toBe('object_2')
  })

  it('addElement 不修改原结构', () => {
    const structure = fixture()
    const added = addElement(structure, 'action', createAction(structure, 'line'))
    expect(added.actions).toHaveLength(3)
    expect(structure.actions).toHaveLength(2)
  })
})

describe('属性改名与删除', () => {
  it('改主键属性名时同步主键', () => {
    const device = fixture().objectTypes[0]
    expect(patchProperty(device, 'device-code', { name: 'device_code' }).primaryKey).toBe('device_code')
    expect(patchProperty(device, 'device-health', { name: 'hp' }).primaryKey).toBeUndefined()
  })

  it('删除主键属性后主键改指第一个剩余属性', () => {
    const device = fixture().objectTypes[0]
    expect(removeProperty(device, 'device-code')).toMatchObject({ primaryKey: 'health' })
  })
})

describe('级联删除', () => {
  it('删除对象：连带关系、动作、函数、哨兵、映射', () => {
    const structure = fixture()
    const impact = deleteImpact(structure, { kind: 'object', id: 'device' })
    const removed = Object.fromEntries(impact!.groups.map((group) => [group.key, group.items.map((item) => item.id)]))
    expect(removed.links).toEqual(['lt-installed', 'lt-order'])
    expect(removed.actions).toEqual(['act-stop'])
    expect(removed.functions).toEqual(['fn-health', 'fn-stop-check'])
    expect(removed.sentinels).toEqual(['sen-device'])
    expect(removed.mappings).toEqual(['map-device'])
    expect(removed.linkMappings).toEqual(['lm-installed'])
    expect(removed.sentinelActions).toEqual(['sen-order'])

    const next = applyDelete(structure, { kind: 'object', id: 'device' })
    expect(next.objectTypes.map((item) => item.id)).toEqual(['line', 'order'])
    expect(next.linkTypes).toEqual([])
    expect(next.functions.map((item) => item.id)).toEqual(['fn-line'])
    expect(next.sentinels.map((item) => item.id)).toEqual(['sen-order'])
    expect(next.sentinels[0].actionIds).toEqual(['act-close'])
    expect(next.mappings.map((item) => item.id)).toEqual(['map-line'])
    expect(next.linkMappings).toEqual([])
  })

  it('删除函数：计算属性列为受影响，动作的校验函数被解除', () => {
    const structure = fixture()
    const impact = deleteImpact(structure, { kind: 'function', id: 'fn-line' })
    expect(impact!.groups.map((group) => group.key)).toEqual(['computed'])
    const next = applyDelete(structure, { kind: 'function', id: 'fn-stop-check' })
    expect(next.actions.find((item) => item.id === 'act-stop')?.validationFunctionId).toBeUndefined()
  })

  it('删除关系：连带关系映射与沿该关系连接的哨兵', () => {
    const structure = { ...fixture(), sentinels: [sentinel('sen-path', 'line', [], 'lt-installed')] }
    const next = applyDelete(structure, { kind: 'link', id: 'lt-installed' })
    expect(next.linkTypes.map((item) => item.id)).toEqual(['lt-order'])
    expect(next.linkMappings).toEqual([])
    expect(next.sentinels).toEqual([])
  })

  it('哨兵只读，不能删除', () => {
    const structure = fixture()
    expect(applyDelete(structure, { kind: 'sentinel', id: 'sen-device' })).toBe(structure)
  })
})

describe('布局键', () => {
  it('只读 l1: 键，写回时补前缀并取整', () => {
    expect(positionsFromLayout({ 'l1:a': { x: 1, y: 2 }, 'l2:property:a:x': { x: 9, y: 9 } })).toEqual({ a: { x: 1, y: 2 } })
    expect(layoutFromPositions({ a: { x: 1.4, y: 2.6 }, b: { x: 0, y: 0 } }, ['a'])).toEqual({ 'l1:a': { x: 1, y: 3 } })
  })
})

describe('导入导出', () => {
  it('导出包可以原样导入', () => {
    const structure = fixture()
    const pkg = buildExportPackage(
      { id: 'o', name: '设备', domain: '制造', version: 'v1', status: 'published' },
      structure,
      { device: { x: 10, y: 20 } },
    )
    const result = parseStructurePackage(JSON.stringify(pkg))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.structure.objectTypes.map((item) => item.id)).toEqual(['device', 'line', 'order'])
    expect(result.positions).toEqual({ device: { x: 10, y: 20 } })
  })

  it('拒绝非法内容', () => {
    expect(parseStructurePackage('{')).toEqual({ ok: false, error: '文件不是合法的 JSON' })
    expect(parseStructurePackage('[]').ok).toBe(false)
    expect(parseStructurePackage('{"objectTypes": {}}').ok).toBe(false)
    expect(parseStructurePackage('{"objectTypes": [{"name": "x"}]}')).toEqual({ ok: false, error: 'objectTypes 第 1 项缺少 id 或 name' })
    expect(parseStructurePackage('{"objectTypes": [], "linkTypes": [{"id": "l", "name": "l"}]}').ok).toBe(false)
  })

  it('缺省字段补默认值', () => {
    const result = parseStructurePackage('{"objectTypes": [{"id": "a", "name": "a"}]}')
    expect(result.ok && result.structure.objectTypes[0]).toMatchObject({ displayName: 'a', properties: [], primaryKey: '' })
  })
})

describe('lintStructure', () => {
  it('合法结构没有错误', () => {
    expect(lintStructure(fixture()).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('发现主键、悬挂引用、重名与未绑定计算属性', () => {
    const base = fixture()
    const structure: GraphStructure = {
      ...base,
      objectTypes: [
        { ...base.objectTypes[0], primaryKey: 'missing' },
        { ...base.objectTypes[1], name: 'device' },
        { ...base.objectTypes[2], properties: [{ id: 'p', name: 'score', displayName: '评分', type: 'number', required: false, source: 'computed' }] },
      ],
      linkTypes: [link('lt-bad', 'device', 'ghost')],
      actions: [action('act-bad', 'ghost')],
    }
    const issues = lintStructure(structure)
    const messages = issues.map((issue) => issue.message)
    expect(messages).toContain('主键「missing」不在属性列表中')
    expect(messages).toContain('对象名称「device」重复')
    expect(messages).toContain('目标对象不存在')
    expect(messages).toContain('绑定的对象不存在')
    expect(messages).toContain('计算属性「score」未绑定函数')
    // 错误排在警告前面
    const firstWarning = issues.findIndex((issue) => issue.severity === 'warning')
    if (firstWarning >= 0) expect(issues.slice(firstWarning).every((issue) => issue.severity === 'warning')).toBe(true)
  })
})
