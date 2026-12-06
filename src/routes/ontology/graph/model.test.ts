import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LinkType, ObjectType, OntologyAction, OntologyFunction, OntologyMapping, Sentinel } from '@/interfaces/ontology/model'
import { lintStructure } from './lint'
import {
  addElement,
  applyDelete,
  blankAction,
  blankElement,
  blankFunction,
  blankLinkType,
  blankObjectType,
  buildExportPackage,
  canApplyDefinition,
  createRule,
  defaultFunctionBody,
  defaultRuleConfig,
  deleteImpact,
  finalizeDefinition,
  layoutFromPositions,
  moveItem,
  moveRule,
  newId,
  normalizeName,
  parseStructurePackage,
  patchProperty,
  positionsFromLayout,
  propertyLineage,
  removeProperty,
  sanitizeIdentifier,
  suggestLinkNames,
  structureOf,
  uniqueName,
  validationFailureMessage,
  type GraphStructure,
} from './model'

const at = '2026-01-01T00:00:00.000Z'

function object(id: string, name: string, extra: Partial<ObjectType> = {}): ObjectType {
  return {
    id,
    name,
    display_name: name,
    primary_key: 'code',
    properties: [{ id: `${id}-code`, name: 'code', display_name: '编码', type: 'string', required: true }],
    created_at: at,
    updated_at: at,
    ...extra,
  }
}

function link(id: string, source: string, target: string): LinkType {
  return { id, name: id, display_name: id, source_object_type_id: source, target_object_type_id: target, cardinality: 'one-to-many', created_at: at, updated_at: at }
}

function action(id: string, objectTypeId: string, extra: Partial<OntologyAction> = {}): OntologyAction {
  return { id, name: id, display_name: id, object_type_id: objectTypeId, parameters: [], rules: [], requires_approval: false, created_at: at, updated_at: at, ...extra }
}

function fn(id: string, extra: Partial<OntologyFunction> = {}): OntologyFunction {
  return {
    id, name: id, display_name: id, function_type: 'object', language: 'expression', parameters: [], return_type: 'number', body: '1', enabled: true, created_at: at, updated_at: at, ...extra,
  }
}

function sentinel(id: string, objectTypeId: string, actionIds: string[], linkTypeId?: string): Sentinel {
  return {
    id, ontology_id: 1, name: id, display_name: id, bindings: [{ alias: 's', object_type_id: objectTypeId }], links: linkTypeId ? [{ from: 's', link_type_id: linkTypeId, to: 's' }] : [],
    action_ids: actionIds, on_change: true, on_schedule: false, scan_interval_seconds: 60, trigger_mode: 'on_enter', muted: false, enabled: true, status: 'online',
  }
}

function fixture(): GraphStructure {
  return {
    objectTypes: [
      object('device', 'device', { properties: [
        { id: 'device-code', name: 'code', display_name: '编码', type: 'string', required: true },
        { id: 'device-health', name: 'health', display_name: '健康度', type: 'number', required: false, source: 'computed', function_id: 'fn-health' },
      ] }),
      object('line', 'line'),
      object('order', 'order', { properties: [
        { id: 'order-code', name: 'code', display_name: '编码', type: 'string', required: true },
        { id: 'order-score', name: 'score', display_name: '评分', type: 'number', required: false, source: 'computed', function_id: 'fn-line' },
      ] }),
    ],
    linkTypes: [link('lt-installed', 'device', 'line'), link('lt-order', 'order', 'device')],
    actions: [action('act-stop', 'device', { validation_function_id: 'fn-stop-check' }), action('act-close', 'order')],
    functions: [
      fn('fn-health', { target_object_type_id: 'device' }),
      fn('fn-line', { target_object_type_id: 'line' }),
      fn('fn-stop-check', { function_type: 'action_validation', target_action_id: 'act-stop', return_type: 'validation_result' }),
    ],
    sentinels: [sentinel('sen-device', 'device', ['act-stop']), sentinel('sen-order', 'order', ['act-stop', 'act-close'])],
    mappings: [
      { id: 'map-device', curated_dataset_id: 1, entity_class: 'device', field_mapping: {}, target_object_type_id: 'device', status: 'active', confidence: null },
      { id: 'map-line', curated_dataset_id: 1, entity_class: 'line', field_mapping: {}, target_object_type_id: 'line', status: 'active', confidence: null },
    ],
    linkMappings: [
      { id: 'lm-installed', src_dataset_id: null, tgt_dataset_id: null, edge_dataset_id: null, relation_type: 'installed', src_key: 'a', tgt_key: 'b', status: 'active', link_type_id: 'lt-installed', field_mapping: {} },
    ],
  }
}

describe('命名', () => {
  it('对象名、属性名照参考：转小写、空白转下划线、只留 a-z 与下划线、去掉开头下划线', () => {
    expect(sanitizeIdentifier(' 9Order Item-No ')).toBe('order_itemno_')
    expect(sanitizeIdentifier('设备')).toBe('')
    expect(sanitizeIdentifier('address2')).toBe('address')
    // 结果总能通过后端属性名校验
    expect(sanitizeIdentifier('__Order ID')).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
  })

  it('逐字输入下划线不会被吞', () => {
    let value = ''
    for (const char of 'order_id') value = sanitizeIdentifier(value + char)
    expect(value).toBe('order_id')
  })

  it('关系、动作、函数及参数名照参考：只把空白转下划线并转小写', () => {
    expect(normalizeName('Close Order')).toBe('close_order')
    expect(normalizeName('step2-check')).toBe('step2-check')
    let value = ''
    for (const char of 'on_hold') value = normalizeName(value + char)
    expect(value).toBe('on_hold')
  })

  it('重名时追加序号', () => {
    expect(uniqueName('device', ['device', 'device_2'])).toBe('device_3')
    expect(uniqueName('line', ['device'])).toBe('line')
  })

  it('建议关系名不与已有关系重名', () => {
    const structure = { ...fixture(), linkTypes: [...fixture().linkTypes, { ...link('x', 'device', 'line'), name: 'device_to_line' }] }
    expect(suggestLinkNames(structure, 'device', 'line')).toEqual({ name: 'device_to_line_2', displayName: 'device → line' })
  })

  it('建议关系名直接拼两端对象名（照参考），自环也能给出名称', () => {
    expect(suggestLinkNames(fixture(), 'device', 'device')).toEqual({ name: 'device_to_device', displayName: 'device → device' })
  })
})

describe('结构兼容', () => {
  it('缺少哨兵 bindings 时按空数组归一化', () => {
    const result = structureOf({
      object_types: [], link_types: [], actions: [], functions: [],
      sentinels: [{ id: 's', bindings: undefined } as never], mappings: [], link_mappings: [],
    } as never)
    expect(result.sentinels[0]?.bindings).toEqual([])
  })
})

describe('新建', () => {
  it('创建表单是空白元素：名称、显示名、关联对象都留给用户填', () => {
    expect(blankObjectType()).toMatchObject({ name: '', display_name: '', primary_key: '', properties: [] })
    expect(blankLinkType()).toMatchObject({ name: '', source_object_type_id: '', target_object_type_id: '', cardinality: 'one-to-many' })
    expect(blankAction()).toMatchObject({ name: '', object_type_id: '', parameters: [], rules: [] })
    expect(blankFunction()).toMatchObject({ return_type: 'string', language: 'expression', cache_strategy: 'none', body: defaultFunctionBody('object', 'expression') })
    expect(blankElement('object').id).not.toBe(blankElement('object').id)
  })

  it('必填拦截：名称、显示名；关系要两端，动作要关联对象', () => {
    const object = blankObjectType()
    expect(canApplyDefinition('object', object)).toBe(false)
    expect(canApplyDefinition('object', { ...object, name: 'device' })).toBe(false)
    expect(canApplyDefinition('object', { ...object, name: 'device', display_name: '设备' })).toBe(true)
    const named = { name: 'x', display_name: 'X' }
    expect(canApplyDefinition('link', { ...blankLinkType(), ...named, source_object_type_id: 'a' })).toBe(false)
    expect(canApplyDefinition('link', { ...blankLinkType(), ...named, source_object_type_id: 'a', target_object_type_id: 'a' })).toBe(true)
    expect(canApplyDefinition('action', { ...blankAction(), ...named })).toBe(false)
    expect(canApplyDefinition('action', { ...blankAction(), ...named, object_type_id: 'a' })).toBe(true)
    expect(canApplyDefinition('function', { ...blankFunction(), ...named })).toBe(true)
  })

  it('写回前整理：新对象主键取第一个属性，函数去掉不适用和空的绑定', () => {
    const object = { ...blankObjectType(), properties: [{ id: 'p', name: 'code', display_name: '编码', type: 'string' as const, required: true }] }
    expect(finalizeDefinition('object', object, 'create')).toMatchObject({ primary_key: 'code' })
    const fn = finalizeDefinition('function', { ...blankFunction(), target_object_type_id: '', target_action_id: 'act' }, 'create')
    expect(fn).not.toHaveProperty('target_object_type_id')
    expect(fn).not.toHaveProperty('target_action_id')
    expect(fn).not.toHaveProperty('cache_ttl')
    const validator = finalizeDefinition('function', { ...blankFunction(), function_type: 'action_validation', target_object_type_id: 'device', target_action_id: 'act', cache_strategy: 'ttl', cache_ttl: 30 }, 'edit')
    expect(validator).toMatchObject({ target_action_id: 'act', cache_ttl: 30 })
    expect(validator).not.toHaveProperty('target_object_type_id')
  })

  it('expression 函数体模板只用后端表达式引擎支持的写法', () => {
    for (const type of ['object', 'object_set', 'action_validation'] as const) {
      const body = defaultFunctionBody(type, 'expression')
      expect(body).not.toMatch(/=>|\bfor\b|\bor\b|\[/)
    }
  })

  it('通知规则默认接收人来源是参数', () => {
    expect(defaultRuleConfig('notification')).toMatchObject({ recipient_source: 'parameter' })
  })

  it('addElement 不修改原结构', () => {
    const structure = fixture()
    const added = addElement(structure, 'action', { ...blankAction(), name: 'x', display_name: 'X', object_type_id: 'line' })
    expect(added.actions).toHaveLength(3)
    expect(structure.actions).toHaveLength(2)
  })
})

describe('上移下移', () => {
  it('越界时原样返回，否则交换位置', () => {
    const items = ['a', 'b', 'c']
    expect(moveItem(items, 0, -1)).toBe(items)
    expect(moveItem(items, 2, 1)).toBe(items)
    expect(moveItem(items, 1, -1)).toEqual(['b', 'a', 'c'])
    expect(items).toEqual(['a', 'b', 'c'])
  })

  it('规则移动后按位置重排 order', () => {
    const first = createRule('validation', [])
    const second = createRule('webhook', [first])
    const moved = moveRule([first, second], 1, -1)
    expect(moved.map((rule) => [rule.id, rule.order])).toEqual([[second.id, 0], [first.id, 1]])
  })
})

describe('属性改名与删除', () => {
  it('改主键属性名时同步主键', () => {
    const device = fixture().objectTypes[0]
    expect(patchProperty(device, 'device-code', { name: 'device_code' }).primary_key).toBe('device_code')
    expect(patchProperty(device, 'device-health', { name: 'hp' }).primary_key).toBeUndefined()
  })

  it('删除主键属性后主键改指第一个剩余属性', () => {
    const device = fixture().objectTypes[0]
    expect(removeProperty(device, 'device-code')).toMatchObject({ primary_key: 'health' })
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
    expect(next.sentinels[0].action_ids).toEqual(['act-close'])
    expect(next.mappings.map((item) => item.id)).toEqual(['map-line'])
    expect(next.linkMappings).toEqual([])
  })

  it('删除函数：计算属性列为受影响，动作的校验函数被解除', () => {
    const structure = fixture()
    const impact = deleteImpact(structure, { kind: 'function', id: 'fn-line' })
    expect(impact!.groups.map((group) => group.key)).toEqual(['computed'])
    const next = applyDelete(structure, { kind: 'function', id: 'fn-stop-check' })
    expect(next.actions.find((item) => item.id === 'act-stop')?.validation_function_id).toBeUndefined()
  })

  it('删除函数：引用它的计算属性改回存储型，引用它的规则停用', () => {
    const base = fixture()
    const updateRule = { ...createRule('update_property', []), config: { type: 'update_property' as const, target_property: 'score', value_source: 'function' as const, value: '', function_id: 'fn-line' } }
    const createRuleWithMapping = { ...createRule('create_object', []), config: { type: 'create_object' as const, target_object_type_id: 'line', property_mappings: [{ target_property: 'code', source_type: 'function' as const, source_value: 'fn-line', function_id: 'fn-line' }] } }
    const callRule = { ...createRule('function', []), config: { type: 'function' as const, function_id: 'fn-line', parameter_mappings: [] } }
    const untouched = { ...createRule('update_property', []), config: { type: 'update_property' as const, target_property: 'score', value_source: 'parameter' as const, value: 'fn-line', function_id: 'fn-line' } }
    const structure: GraphStructure = {
      ...base,
      actions: [{ ...base.actions[1], rules: [updateRule, createRuleWithMapping, callRule, untouched] }],
    }
    const impact = deleteImpact(structure, { kind: 'function', id: 'fn-line' })
    expect(impact!.groups.find((group) => group.key === 'rules')?.items).toHaveLength(3)

    const next = applyDelete(structure, { kind: 'function', id: 'fn-line' })
    const score = next.objectTypes.find((item) => item.id === 'order')!.properties.find((item) => item.id === 'order-score')!
    expect(score.source).toBe('stored')
    expect(score).not.toHaveProperty('function_id')
    expect(next.actions[0].rules.map((rule) => rule.enabled)).toEqual([false, false, false, true])
    // 没受影响的对象保持原引用
    expect(next.objectTypes.find((item) => item.id === 'device')).toBe(structure.objectTypes[0])
    expect(lintStructure(next).some((issue) => issue.message.includes('绑定的函数已不存在'))).toBe(false)
  })

  it('删除对象时随它删掉的函数，同样把其他对象的计算属性改回存储型', () => {
    const next = applyDelete(fixture(), { kind: 'object', id: 'line' })
    const score = next.objectTypes.find((item) => item.id === 'order')!.properties.find((item) => item.id === 'order-score')!
    expect(score.source).toBe('stored')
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

describe('来源字段血缘', () => {
  it('显式绑定按 ID、未绑定按后端解析结果找映射，没有映射列的按属性名推断', () => {
    const { objectTypes } = fixture()
    const device = objectTypes[0]
    const mappings: OntologyMapping[] = [
      { id: 'm1', curated_dataset_id: 7, entity_class: 'whatever', field_mapping: { code: 'device_code', __primary_key__: 'device_code' }, target_object_type_id: 'device', status: 'active', confidence: null },
      {
        id: 'm2',
        curated_dataset_id: null,
        entity_class: 'line',
        field_mapping: { code: 'line_code' },
        target_object_type_id: null,
        status: 'active',
        confidence: null,
        resolved_object_type: { id: objectTypes[1].id, name: 'line', display_name: null },
      },
    ]
    expect(propertyLineage(mappings, device, objectTypes, { 7: '设备台账' })).toEqual({
      code: { dataset: '设备台账', column: 'device_code', inferred: false },
      health: { column: 'health', inferred: true },
    })
    expect(propertyLineage(mappings, device, objectTypes).code.dataset).toBe('数据集 #7')
    expect(propertyLineage(mappings, objectTypes[1], objectTypes).code).toEqual({ dataset: undefined, column: 'line_code', inferred: false })
  })
})

describe('保存错误', () => {
  it('422 提示带前 3 条具体错误，超出时注明总数', () => {
    const errors = ['名称不能为空', '属性名 a 重复', '引用必须是 UUID 或为空', '名称不能超过 128 个字符'].map((message) => ({ path: 'x', message }))
    expect(validationFailureMessage('结构校验未通过（4 个问题）', { errors })).toBe(
      '结构校验未通过（4 个问题）：名称不能为空；属性名 a 重复；引用必须是 UUID 或为空 …等 4 项',
    )
    expect(validationFailureMessage('结构校验未通过（1 个问题）', { errors: errors.slice(0, 1) })).toBe('结构校验未通过（1 个问题）：名称不能为空')
    expect(validationFailureMessage('参数或结构校验失败', {})).toBe('参数或结构校验失败')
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
      { id: 1, name: '设备', domain: '制造', version: 'v1', status: 'published' },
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
    expect(parseStructurePackage('{"object_types": {}}').ok).toBe(false)
    expect(parseStructurePackage('{"object_types": [{"name": "x"}]}')).toEqual({ ok: false, error: 'object_types 第 1 项缺少 id 或 name' })
    expect(parseStructurePackage('{"object_types": [], "link_types": [{"id": "l", "name": "l"}]}').ok).toBe(false)
  })

  it('缺省字段补默认值', () => {
    const result = parseStructurePackage('{"object_types": [{"id": "a", "name": "a"}]}')
    expect(result.ok && result.structure.objectTypes[0]).toMatchObject({ display_name: 'a', properties: [], primary_key: '' })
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
        { ...base.objectTypes[0], primary_key: 'missing' },
        { ...base.objectTypes[1], name: 'device' },
        { ...base.objectTypes[2], properties: [{ id: 'p', name: 'score', display_name: '评分', type: 'number', required: false, source: 'computed' }] },
      ],
      linkTypes: [link('lt-bad', 'device', 'ghost')],
      actions: [action('act-bad', 'ghost')],
    }
    const issues = lintStructure(structure)
    const messages = issues.map((issue) => issue.message)
    expect(messages).toContain('主键 "missing" 不在属性列表中')
    expect(messages).toContain('对象名称 "device" 重复（共 2 个）')
    expect(messages).toContain('目标对象已不存在')
    expect(messages).toContain('绑定的对象已不存在')
    expect(messages).toContain('计算属性 "score" 未绑定函数')
    // 错误排在警告前面
    const firstWarning = issues.findIndex((issue) => issue.severity === 'warning')
    if (firstWarning >= 0) expect(issues.slice(firstWarning).every((issue) => issue.severity === 'warning')).toBe(true)
  })

  it('未设主键是警告（照参考），主键不在属性里仍是错误', () => {
    const base = fixture()
    const issues = lintStructure({ ...base, objectTypes: [{ ...base.objectTypes[1], primary_key: '' }, ...base.objectTypes.slice(2)] })
    expect(issues.find((issue) => issue.message === '未设置主键')?.severity).toBe('warning')
  })

  it('主键只按属性名匹配：后端门禁不认属性 ID', () => {
    const base = fixture()
    const line = base.objectTypes[1]
    const issues = lintStructure({ ...base, objectTypes: [{ ...line, primary_key: line.properties[0].id }] })
    expect(issues.some((issue) => issue.severity === 'error' && issue.message.startsWith('主键 "'))).toBe(true)
  })

  it('基数非法是错误；参数重名不再报（照参考）', () => {
    const base = fixture()
    const parameters = [
      { id: 'p1', name: 'qty', type: 'number' as const, required: false },
      { id: 'p2', name: 'qty', type: 'number' as const, required: false },
    ]
    const issues = lintStructure({
      ...base,
      linkTypes: [{ ...base.linkTypes[0], cardinality: 'few-to-few' as never }],
      actions: [{ ...base.actions[0], parameters }],
    })
    const messages = issues.map((issue) => issue.message)
    expect(messages).toContain('基数 "few-to-few" 非法')
    expect(messages.some((message) => message.includes('参数名'))).toBe(false)
  })

  it('名称为空仍报错误：后端保存会拒', () => {
    const base = fixture()
    const issues = lintStructure({ ...base, functions: [{ ...base.functions[0], name: ' ' }] })
    expect(issues.some((issue) => issue.severity === 'error' && issue.message === '函数名称为空')).toBe(true)
  })

  it('函数绑定的对象不存在时报警告，不分函数类型', () => {
    const base = fixture()
    const issues = lintStructure({ ...base, functions: [fn('fn-x', { function_type: 'action_validation', target_object_type_id: 'ghost' })] })
    expect(issues.some((issue) => issue.targetId === 'fn-x' && issue.message === '绑定的对象已不存在')).toBe(true)
  })
})

describe('newId', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('生成 UUID v4，每次不同', () => {
    const first = newId()
    expect(first).toMatch(UUID_V4)
    expect(newId()).not.toBe(first)
  })

  it('非安全上下文没有 randomUUID 时用 getRandomValues 拼出 v4', () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0x5a) })
    expect(newId()).toMatch(UUID_V4)
  })
})
