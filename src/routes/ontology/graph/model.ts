// 图谱编辑器的结构模型与纯操作：新建、更新、级联删除影响、导入导出。
// 全部为不可变更新（返回新对象），供撤销/重做直接保存快照引用。

import type {
  ActionParameter,
  ActionRule,
  ActionRuleConfig,
  ActionRuleType,
  CanvasLayout,
  FunctionLanguage,
  FunctionParameter,
  FunctionType,
  LinkCardinality,
  LinkType,
  ObjectType,
  OntologyAction,
  OntologyExportPackage,
  OntologyFunction,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
  OntologyWorkspace,
  Sentinel,
} from '@/interfaces/ontology/model'
import { createUuidV4 } from '@/utils/uuid'
import { mappingTargetId } from '../mapping-target'
import type { XY } from './edges'

export interface GraphStructure {
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  /** 哨兵与映射在编辑器里只读，但删除对象/关系时要一起级联清理，保存时整体回写。 */
  sentinels: Sentinel[]
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
}

export type ElementKind = 'object' | 'link' | 'action' | 'function' | 'sentinel'

export interface ElementRef {
  kind: ElementKind
  id: string
}

/** 画布坐标：键为对象类型 ID。 */
export type Positions = Record<string, XY>

export const EMPTY_STRUCTURE: GraphStructure = {
  objectTypes: [],
  linkTypes: [],
  actions: [],
  functions: [],
  sentinels: [],
  mappings: [],
  linkMappings: [],
}

export function structureOf(workspace: OntologyWorkspace): GraphStructure {
  return {
    objectTypes: workspace.object_types,
    linkTypes: workspace.link_types,
    actions: workspace.actions,
    functions: workspace.functions,
    // 旧版本或不完整的接口数据可能省略 bindings；画布对象详情与级联逻辑都按数组读取。
    sentinels: workspace.sentinels.map((item) => ({ ...item, bindings: item.bindings ?? [] })),
    mappings: workspace.mappings,
    linkMappings: workspace.link_mappings,
  }
}

// ---------- 布局键 ----------

const LAYOUT_PREFIX = 'l1:'

export function positionsFromLayout(layout: CanvasLayout | null | undefined): Positions {
  const result: Positions = {}
  for (const [key, point] of Object.entries(layout ?? {})) {
    if (!key.startsWith(LAYOUT_PREFIX)) continue
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue
    result[key.slice(LAYOUT_PREFIX.length)] = { x: point.x, y: point.y }
  }
  return result
}

export function layoutFromPositions(positions: Positions, ids?: Iterable<string>): CanvasLayout {
  const allowed = ids ? new Set(ids) : null
  const result: CanvasLayout = {}
  for (const [id, point] of Object.entries(positions)) {
    if (allowed && !allowed.has(id)) continue
    result[`${LAYOUT_PREFIX}${id}`] = { x: Math.round(point.x), y: Math.round(point.y) }
  }
  return result
}

// ---------- 命名 ----------

/**
 * 对象名、属性名（照参考 utils/identifier.ts）：转小写，空白转下划线，只保留 a-z 与下划线，去掉开头的下划线。
 * 结尾下划线保留，逐字输入 order_id 不会被吞。结果符合后端属性名规则 ^[A-Za-z_][A-Za-z0-9_]*$。
 */
export function sanitizeIdentifier(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z_]/g, '')
    .replace(/^_+/, '')
}

/** 关系、动作、函数及参数的名称（照参考各面板）：只把空白转下划线并转小写。后端只要求非空、不超过 128 字符。 */
export function normalizeName(raw: string): string {
  return raw.replace(/\s/g, '_').toLowerCase()
}

export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  if (!used.has(base)) return base
  let index = 2
  while (used.has(`${base}_${index}`)) index += 1
  return `${base}_${index}`
}

function nextNumber(names: string[], prefix: string): number {
  const numbers = names
    .filter((name) => name.startsWith(prefix))
    .map((name) => Number(name.slice(prefix.length)))
    .filter((value) => Number.isInteger(value))
  return Math.max(0, ...numbers) + 1
}

/**
 * 元素 ID（对象类型、关系、属性、动作、函数、参数、规则）：前端生成的 UUID v4，跨版本不变。
 * 非安全上下文（如局域网 http 访问）没有 crypto.randomUUID 时，用 crypto.getRandomValues 拼出 v4 UUID。
 */
export function newId(): string {
  return createUuidV4()
}

function nowIso(): string {
  return new Date().toISOString()
}

// ---------- 新建 ----------

export function createProperty(existing: OntologyProperty[]): OntologyProperty {
  const index = nextNumber(existing.map((item) => item.name), 'property_')
  return {
    id: newId(),
    name: uniqueName(`property_${index}`, existing.map((item) => item.name)),
    display_name: `属性 ${index}`,
    type: 'string',
    required: false,
    source: 'stored',
  }
}

/** 对象颜色候选，新建对象默认取第一个。 */
export const OBJECT_COLOR_OPTIONS = ['#2563eb', '#0891b2', '#7c3aed', '#059669', '#d97706', '#dc2626', '#db2777', '#64748b']

/** 新建表单的空白对象：没有属性，名称与显示名由用户填写，点「应用到画布」才写入结构。 */
export function blankObjectType(now = nowIso()): ObjectType {
  return {
    id: newId(),
    name: '',
    display_name: '',
    description: '',
    icon: 'i-lucide-box',
    color: OBJECT_COLOR_OPTIONS[0],
    primary_key: '',
    properties: [],
    created_at: now,
    updated_at: now,
  }
}

export function blankLinkType(now = nowIso()): LinkType {
  return {
    id: newId(),
    name: '',
    display_name: '',
    description: '',
    source_object_type_id: '',
    target_object_type_id: '',
    cardinality: 'one-to-many',
    properties: [],
    created_at: now,
    updated_at: now,
  }
}

export function blankAction(now = nowIso()): OntologyAction {
  return {
    id: newId(),
    name: '',
    display_name: '',
    description: '',
    object_type_id: '',
    parameters: [],
    rules: [],
    requires_approval: false,
    created_at: now,
    updated_at: now,
  }
}

/**
 * 按函数类型与语言预填的函数体（搬自参考 FunctionPanel 的模板）。
 * expression 模板改成后端表达式引擎（AgentOS ontology/expression.py）能执行的写法：
 * 引擎里 or 只返回布尔值、不支持列表推导，取默认值用 coalesce，集合用成员访问再聚合。
 */
export function defaultFunctionBody(type: FunctionType, language: FunctionLanguage): string {
  if (language === 'expression') {
    switch (type) {
      case 'object':
        return 'coalesce(object.unit_price, 0) * coalesce(object.quantity, 1)'
      case 'object_set':
        return 'sum(objects.quantity)'
      case 'action_validation':
        return 'coalesce(params.quantity, 0) <= 100'
    }
  }
  switch (type) {
    case 'object':
      return '// object: 当前对象实例的属性\n// params: 传入的参数\n// 示例: 计算总价\nreturn (object.unit_price || 0) * (object.quantity || 1);'
    case 'object_set':
      return '// objectSet: 绑定类型的所有实例数组\n// params: 传入的参数\n// 示例: 过滤低库存\nreturn (objectSet || []).filter(item => item.status === "active");'
    case 'action_validation':
      return '// object: 目标对象（可选）\n// params: Action 参数\n// 返回 { valid: boolean, message?: string } 或 boolean\n// 示例: 校验库存\nif (params.quantity > 100) return { valid: false, message: "数量超过上限" };\nreturn { valid: true };'
  }
}

export function blankFunction(now = nowIso()): OntologyFunction {
  return {
    id: newId(),
    name: '',
    display_name: '',
    description: '',
    function_type: 'object',
    language: 'expression',
    parameters: [],
    return_type: 'string',
    body: defaultFunctionBody('object', 'expression'),
    cache_strategy: 'none',
    cache_ttl: 60,
    enabled: true,
    created_at: now,
    updated_at: now,
  }
}

export type DefinitionKind = Exclude<ElementKind, 'sentinel'>
export type DefinitionElement = ObjectType | LinkType | OntologyAction | OntologyFunction

export function blankElement(kind: DefinitionKind): DefinitionElement {
  switch (kind) {
    case 'object':
      return blankObjectType()
    case 'link':
      return blankLinkType()
    case 'action':
      return blankAction()
    case 'function':
      return blankFunction()
  }
}

/** 「应用到画布」的必填拦截（照参考各面板的 saveDisabled）：名称、显示名；关系还要两端，动作还要关联对象。 */
export function canApplyDefinition(kind: DefinitionKind, draft: DefinitionElement): boolean {
  if (!draft.name || !draft.display_name) return false
  if (kind === 'link') {
    const link = draft as LinkType
    return Boolean(link.source_object_type_id && link.target_object_type_id)
  }
  if (kind === 'action') return Boolean((draft as OntologyAction).object_type_id)
  return true
}

/**
 * 写回结构前的整理：空引用一律去掉（后端快照校验要求引用是 UUID 或为空，空串会被 422 拒绝），
 * 新建对象没选主键时取第一个属性（后端按属性名匹配主键）。
 */
export function finalizeDefinition(kind: DefinitionKind, draft: DefinitionElement, mode: 'create' | 'edit', now = nowIso()): DefinitionElement {
  const next = { ...draft, updated_at: now } as DefinitionElement
  if (mode === 'create') next.created_at = now
  if (kind === 'object') {
    const object = next as ObjectType
    if (mode === 'create' && !object.primary_key) object.primary_key = object.properties[0]?.name ?? ''
  } else if (kind === 'action') {
    const action = next as OntologyAction
    if (!action.validation_function_id) delete action.validation_function_id
  } else if (kind === 'function') {
    const fn = next as OntologyFunction
    const bindsObject = fn.function_type === 'object' || fn.function_type === 'object_set'
    if (!bindsObject || !fn.target_object_type_id) delete fn.target_object_type_id
    if (fn.function_type !== 'action_validation' || !fn.target_action_id) delete fn.target_action_id
    if (fn.cache_strategy !== 'ttl') delete fn.cache_ttl
  }
  return next
}

export interface LinkTypeInput {
  sourceObjectTypeId: string
  targetObjectTypeId: string
  name: string
  displayName: string
  cardinality: LinkCardinality
  sourceRole?: string
  targetRole?: string
}

export function createLinkType(input: LinkTypeInput, now = nowIso()): LinkType {
  const link: LinkType = {
    id: newId(),
    name: input.name.trim(),
    display_name: input.displayName.trim(),
    source_object_type_id: input.sourceObjectTypeId,
    target_object_type_id: input.targetObjectTypeId,
    cardinality: input.cardinality,
    properties: [],
    created_at: now,
    updated_at: now,
  }
  if (input.sourceRole?.trim()) link.source_role = input.sourceRole.trim()
  if (input.targetRole?.trim()) link.target_role = input.targetRole.trim()
  return link
}

/** 拖线建关系时的默认命名（照参考 ConnectLinkDialog）：源_to_目标 / 源 → 目标；我们另外追加序号去重。 */
export function suggestLinkNames(structure: GraphStructure, sourceId: string, targetId: string): { name: string; displayName: string } {
  const source = structure.objectTypes.find((item) => item.id === sourceId)
  const target = structure.objectTypes.find((item) => item.id === targetId)
  const base = `${source?.name ?? 'source'}_to_${target?.name ?? 'target'}`
  return {
    name: uniqueName(base, structure.linkTypes.map((item) => item.name)),
    displayName: `${source?.display_name ?? '源'} → ${target?.display_name ?? '目标'}`,
  }
}

export function createParameter(existing: ActionParameter[]): ActionParameter {
  const index = nextNumber(existing.map((item) => item.name), 'param_')
  return {
    id: newId(),
    name: uniqueName(`param_${index}`, existing.map((item) => item.name)),
    display_name: `参数 ${index}`,
    type: 'string',
    required: false,
  }
}

/** 函数参数：照参考 FunctionParameterEditor，名称留空、默认必填。 */
export function createFunctionParameter(): FunctionParameter {
  return { id: newId(), name: '', type: 'string', required: true }
}

/** 列表里上移（-1）或下移（+1）一位；越界时原样返回。 */
export function moveItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items
  const next = [...items]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

/** 规则上移下移后按新位置重排 order（后端按 order 排序执行）。 */
export function moveRule(rules: ActionRule[], index: number, delta: -1 | 1): ActionRule[] {
  const moved = moveItem(rules, index, delta)
  return moved === rules ? rules : moved.map((rule, position) => ({ ...rule, order: position }))
}

export function defaultRuleConfig(type: ActionRuleType): ActionRuleConfig {
  switch (type) {
    case 'create_object':
      return { type, target_object_type_id: '', property_mappings: [] }
    case 'update_property':
      return { type, target_property: '', value_source: 'parameter', value: '' }
    case 'create_link':
      return { type, link_type_id: '', target_source: 'parameter', target_value: '' }
    case 'delete_link':
      return { type, link_type_id: '', condition: '' }
    case 'validation':
      return { type, condition: '', error_message: '' }
    case 'webhook':
      return { type, url: '', method: 'POST' }
    case 'notification':
      return { type, channel: 'internal', recipient_source: 'parameter', recipient: '', message_template: '' }
    case 'function':
      return { type, function_id: '', parameter_mappings: [] }
  }
}

/** 规则类型名照参考 RuleEditor（「创建实体关系」按叫法改为「创建关系」）；「调用函数」是我们多出来的。 */
export const RULE_TYPE_LABEL: Record<ActionRuleType, string> = {
  create_object: '创建对象',
  update_property: '更新属性',
  create_link: '创建关系',
  delete_link: '删除链接',
  validation: '验证规则',
  webhook: '调用接口',
  notification: '发送通知',
  function: '调用函数',
}

export function createRule(type: ActionRuleType, existing: ActionRule[]): ActionRule {
  return {
    id: newId(),
    type,
    name: `${RULE_TYPE_LABEL[type]} ${existing.length + 1}`,
    enabled: true,
    order: existing.length + 1,
    config: defaultRuleConfig(type),
  }
}

// ---------- 更新 ----------

type Collection = 'objectTypes' | 'linkTypes' | 'actions' | 'functions'

const COLLECTION: Record<Exclude<ElementKind, 'sentinel'>, Collection> = {
  object: 'objectTypes',
  link: 'linkTypes',
  action: 'actions',
  function: 'functions',
}

export function collectionOf(kind: ElementKind): Collection | null {
  return kind === 'sentinel' ? null : COLLECTION[kind]
}

export function findElement(structure: GraphStructure, ref: ElementRef): ObjectType | LinkType | OntologyAction | OntologyFunction | Sentinel | undefined {
  if (ref.kind === 'sentinel') return structure.sentinels.find((item) => item.id === ref.id)
  const collection = COLLECTION[ref.kind] as Collection
  return (structure[collection] as Array<{ id: string }>).find((item) => item.id === ref.id) as ObjectType | LinkType | OntologyAction | OntologyFunction | undefined
}

export function addElement(structure: GraphStructure, kind: Exclude<ElementKind, 'sentinel'>, item: ObjectType | LinkType | OntologyAction | OntologyFunction): GraphStructure {
  const collection = COLLECTION[kind]
  return { ...structure, [collection]: [...(structure[collection] as unknown[]), item] }
}

export function updateObjectType(structure: GraphStructure, id: string, patch: Partial<ObjectType>, now = nowIso()): GraphStructure {
  return { ...structure, objectTypes: structure.objectTypes.map((item) => (item.id === id ? { ...item, ...patch, updated_at: now } : item)) }
}

export function updateLinkType(structure: GraphStructure, id: string, patch: Partial<LinkType>, now = nowIso()): GraphStructure {
  return { ...structure, linkTypes: structure.linkTypes.map((item) => (item.id === id ? { ...item, ...patch, updated_at: now } : item)) }
}

export function updateAction(structure: GraphStructure, id: string, patch: Partial<OntologyAction>, now = nowIso()): GraphStructure {
  return { ...structure, actions: structure.actions.map((item) => (item.id === id ? { ...item, ...patch, updated_at: now } : item)) }
}

export function updateFunction(structure: GraphStructure, id: string, patch: Partial<OntologyFunction>, now = nowIso()): GraphStructure {
  return { ...structure, functions: structure.functions.map((item) => (item.id === id ? { ...item, ...patch, updated_at: now } : item)) }
}

/**
 * 属性改名：主键按属性名引用，改名的若是主键要同步，否则主键会悬空。
 */
export function patchProperty(objectType: ObjectType, propertyId: string, patch: Partial<OntologyProperty>): Partial<ObjectType> {
  const previous = objectType.properties.find((item) => item.id === propertyId)
  const properties = objectType.properties.map((item) => (item.id === propertyId ? { ...item, ...patch } : item))
  const result: Partial<ObjectType> = { properties }
  if (previous && patch.name !== undefined && objectType.primary_key === previous.name) result.primary_key = patch.name
  return result
}

export function removeProperty(objectType: ObjectType, propertyId: string): Partial<ObjectType> {
  const removed = objectType.properties.find((item) => item.id === propertyId)
  const properties = objectType.properties.filter((item) => item.id !== propertyId)
  const result: Partial<ObjectType> = { properties }
  if (removed && objectType.primary_key === removed.name) result.primary_key = properties[0]?.name ?? ''
  return result
}

// ---------- 级联删除 ----------

interface Cascade {
  objectTypes: Set<string>
  linkTypes: Set<string>
  actions: Set<string>
  functions: Set<string>
  sentinels: Set<string>
  mappings: Set<string>
  linkMappings: Set<string>
}

function cascadeOf(structure: GraphStructure, ref: ElementRef): Cascade {
  const result: Cascade = {
    objectTypes: new Set(),
    linkTypes: new Set(),
    actions: new Set(),
    functions: new Set(),
    sentinels: new Set(),
    mappings: new Set(),
    linkMappings: new Set(),
  }
  if (ref.kind === 'object') {
    result.objectTypes.add(ref.id)
    for (const item of structure.linkTypes) if (item.source_object_type_id === ref.id || item.target_object_type_id === ref.id) result.linkTypes.add(item.id)
    for (const item of structure.actions) if (item.object_type_id === ref.id) result.actions.add(item.id)
    for (const item of structure.functions) {
      if (item.function_type !== 'action_validation' && item.target_object_type_id === ref.id) result.functions.add(item.id)
    }
    for (const item of structure.mappings) if (item.target_object_type_id === ref.id) result.mappings.add(item.id)
  } else if (ref.kind === 'link') {
    result.linkTypes.add(ref.id)
  } else if (ref.kind === 'action') {
    result.actions.add(ref.id)
  } else if (ref.kind === 'function') {
    result.functions.add(ref.id)
  }
  // 校验函数随所校验的动作一起删除
  for (const item of structure.functions) {
    if (item.function_type === 'action_validation' && item.target_action_id && result.actions.has(item.target_action_id)) result.functions.add(item.id)
  }
  for (const item of structure.linkMappings) if (item.link_type_id && result.linkTypes.has(item.link_type_id)) result.linkMappings.add(item.id)
  // 绑定范围或连接路径里引用了被删对象/关系的哨兵无法再求值，一起删除
  for (const item of structure.sentinels) {
    const boundObject = (item.bindings ?? []).some((binding) => result.objectTypes.has(binding.object_type_id))
      || (item.pattern?.stages ?? []).some((stage) => result.objectTypes.has(stage.object_type_id))
    const boundLink = (item.links ?? []).some((link) => result.linkTypes.has(link.link_type_id))
    if (boundObject || boundLink) result.sentinels.add(item.id)
  }
  return result
}

export interface ImpactItem {
  id: string
  label: string
}

export interface ImpactGroup {
  key: string
  label: string
  /** removed：一起删除；affected：保留但引用会被清除或悬空。 */
  tone: 'removed' | 'affected'
  items: ImpactItem[]
}

export interface DeleteImpact {
  target: ImpactItem
  groups: ImpactGroup[]
}

const KIND_LABEL: Record<ElementKind, string> = {
  object: '对象',
  link: '关系',
  action: '动作',
  function: '函数',
  sentinel: '哨兵',
}

export function kindLabel(kind: ElementKind): string {
  return KIND_LABEL[kind]
}

/**
 * 规则是否引用了某个函数（照参考 deleteFunction：更新属性取函数值、创建对象的属性映射取函数值；
 * 另加我们多出来的「调用函数」规则）。
 */
export function ruleReferencesFunction(rule: ActionRule, functionIds: Set<string>): boolean {
  const config = rule.config
  if (!config) return false
  if (config.type === 'update_property') return config.value_source === 'function' && Boolean(config.function_id && functionIds.has(config.function_id))
  if (config.type === 'create_object') return (config.property_mappings ?? []).some((item) => Boolean(item.function_id && functionIds.has(item.function_id)))
  if (config.type === 'function') return functionIds.has(config.function_id)
  return false
}

function revertComputed(property: OntologyProperty, functionIds: Set<string>): OntologyProperty {
  if (property.source !== 'computed' || !property.function_id || !functionIds.has(property.function_id)) return property
  const next: OntologyProperty = { ...property, source: 'stored' }
  delete next.function_id
  delete next.default_value
  return next
}

export function deleteImpact(structure: GraphStructure, ref: ElementRef): DeleteImpact | null {
  const target = findElement(structure, ref)
  if (!target) return null
  const cascade = cascadeOf(structure, ref)
  const label = (item: { display_name?: string; name: string }) => item.display_name || item.name
  const pick = <T extends { id: string }>(items: T[], ids: Set<string>, toLabel: (item: T) => string) =>
    items.filter((item) => ids.has(item.id) && item.id !== ref.id).map((item) => ({ id: item.id, label: toLabel(item) }))
  const groups: ImpactGroup[] = [
    { key: 'links', label: '关系', tone: 'removed', items: pick(structure.linkTypes, cascade.linkTypes, label) },
    { key: 'actions', label: '动作', tone: 'removed', items: pick(structure.actions, cascade.actions, label) },
    { key: 'functions', label: '函数', tone: 'removed', items: pick(structure.functions, cascade.functions, label) },
    { key: 'sentinels', label: '哨兵', tone: 'removed', items: pick(structure.sentinels, cascade.sentinels, label) },
    { key: 'mappings', label: '对象映射', tone: 'removed', items: pick(structure.mappings, cascade.mappings, (item) => item.entity_class || item.id) },
    { key: 'linkMappings', label: '关系映射', tone: 'removed', items: pick(structure.linkMappings, cascade.linkMappings, (item) => item.relation_type || item.id) },
  ]
  // 保留但会受影响的引用
  const computedRefs: ImpactItem[] = []
  for (const objectType of structure.objectTypes) {
    if (cascade.objectTypes.has(objectType.id)) continue
    for (const property of objectType.properties) {
      if (property.source === 'computed' && property.function_id && cascade.functions.has(property.function_id)) {
        computedRefs.push({ id: `${objectType.id}:${property.id}`, label: `${label(objectType)}.${property.display_name || property.name}` })
      }
    }
  }
  const ruleRefs: ImpactItem[] = []
  for (const action of structure.actions) {
    if (cascade.actions.has(action.id)) continue
    for (const rule of action.rules) {
      if (rule.enabled && ruleReferencesFunction(rule, cascade.functions)) ruleRefs.push({ id: `${action.id}:${rule.id}`, label: `${label(action)} · ${rule.name || RULE_TYPE_LABEL[rule.type]}` })
    }
  }
  const sentinelRefs = structure.sentinels
    .filter((item) => !cascade.sentinels.has(item.id) && item.action_ids.some((actionId) => cascade.actions.has(actionId)))
    .map((item) => ({ id: item.id, label: label(item) }))
  const validationRefs = structure.actions
    .filter((item) => !cascade.actions.has(item.id) && item.validation_function_id && cascade.functions.has(item.validation_function_id))
    .map((item) => ({ id: item.id, label: label(item) }))
  groups.push(
    { key: 'computed', label: '计算属性将改为存储型', tone: 'affected', items: computedRefs },
    { key: 'rules', label: '规则将被停用', tone: 'affected', items: ruleRefs },
    { key: 'sentinelActions', label: '哨兵将解除该动作', tone: 'affected', items: sentinelRefs },
    { key: 'validation', label: '动作将解除校验函数', tone: 'affected', items: validationRefs },
  )
  return {
    target: { id: ref.id, label: label(target as { display_name?: string; name: string }) },
    groups: groups.filter((group) => group.items.length > 0),
  }
}

/**
 * 级联删除。删掉的函数（含随对象、动作一起删的）照参考 deleteFunction 处理引用方：
 * 计算属性改回存储型，引用它的规则停用，动作的校验函数解除。
 */
export function applyDelete(structure: GraphStructure, ref: ElementRef): GraphStructure {
  if (ref.kind === 'sentinel') return structure
  const cascade = cascadeOf(structure, ref)
  const removedFunctions = cascade.functions
  return {
    objectTypes: structure.objectTypes
      .filter((item) => !cascade.objectTypes.has(item.id))
      .map((item) => {
        if (!item.properties.some((property) => revertComputed(property, removedFunctions) !== property)) return item
        return { ...item, properties: item.properties.map((property) => revertComputed(property, removedFunctions)) }
      }),
    linkTypes: structure.linkTypes.filter((item) => !cascade.linkTypes.has(item.id)),
    actions: structure.actions
      .filter((item) => !cascade.actions.has(item.id))
      .map((item) => {
        const clearValidation = Boolean(item.validation_function_id && removedFunctions.has(item.validation_function_id))
        const disableRules = item.rules.some((rule) => rule.enabled && ruleReferencesFunction(rule, removedFunctions))
        if (!clearValidation && !disableRules) return item
        const next = { ...item }
        if (clearValidation) delete next.validation_function_id
        if (disableRules) next.rules = item.rules.map((rule) => (rule.enabled && ruleReferencesFunction(rule, removedFunctions) ? { ...rule, enabled: false } : rule))
        return next
      }),
    functions: structure.functions.filter((item) => !cascade.functions.has(item.id)),
    sentinels: structure.sentinels
      .filter((item) => !cascade.sentinels.has(item.id))
      .map((item) => {
        if (!item.action_ids.some((actionId) => cascade.actions.has(actionId))) return item
        const actionParameters = item.action_parameters ? { ...item.action_parameters } : undefined
        for (const actionId of cascade.actions) if (actionParameters) delete actionParameters[actionId]
        return { ...item, action_ids: item.action_ids.filter((actionId) => !cascade.actions.has(actionId)), action_parameters: actionParameters }
      }),
    mappings: structure.mappings.filter((item) => !cascade.mappings.has(item.id)),
    linkMappings: structure.linkMappings.filter((item) => !cascade.linkMappings.has(item.id)),
  }
}

// ---------- 数据来源血缘 ----------

export interface PropertyLineage {
  /** 数据集名；没有映射列时为空。 */
  dataset?: string
  column: string
  /** 映射里没有这个属性的列：按属性名推断。 */
  inferred: boolean
}

/**
 * 属性的来源字段（照参考 PropertyEditor 的血缘行）：取工作区映射 field_mapping 里该属性名对应的列；
 * 没有映射列的按属性名推断。datasetNames 为数据集 ID → 名称，取不到时显示「数据集 #ID」。
 */
export function propertyLineage(
  mappings: OntologyMapping[],
  objectType: Pick<ObjectType, 'id' | 'name' | 'properties'>,
  objectTypes: ReadonlyArray<Pick<ObjectType, 'id'>>,
  datasetNames: Record<number, string> = {},
): Record<string, PropertyLineage> {
  // 映射落到哪个对象：照参考由后端解析（见 routes/ontology/mapping-target.ts）
  const related = mappings.filter((mapping) => mappingTargetId(mapping, objectTypes) === objectType.id)
  const result: Record<string, PropertyLineage> = {}
  for (const property of objectType.properties) {
    const mapping = related.find((item) => {
      const column = item.field_mapping?.[property.name]
      return typeof column === 'string' && column !== ''
    })
    if (!mapping) {
      result[property.name] = { column: property.name, inferred: true }
      continue
    }
    const datasetId = mapping.curated_dataset_id
    result[property.name] = {
      dataset: datasetId === null ? undefined : (datasetNames[datasetId] ?? `数据集 #${datasetId}`),
      column: String(mapping.field_mapping[property.name]),
      inferred: false,
    }
  }
  return result
}

// ---------- 保存错误 ----------

/** 保存被 422 拒绝时，照参考把后端 details.errors 的前 3 条拼进提示。 */
export function validationFailureMessage(message: string, details: Record<string, unknown>): string {
  const errors = Array.isArray(details.errors) ? details.errors : []
  const head = errors
    .slice(0, 3)
    .map((item) => (isRecord(item) && typeof item.message === 'string' ? item.message : ''))
    .filter(Boolean)
    .join('；')
  return `${message}${head ? `：${head}` : ''}${errors.length > 3 ? ` …等 ${errors.length} 项` : ''}`
}

// ---------- 导入导出 ----------

export interface ExportMeta {
  id: number
  name: string
  domain: string
  description?: string
  icon?: string
  version: string
  status: OntologyExportPackage['ontology']['source_status']
}

/** 与详情页「导出」同一格式（ontology-structure v1），只是内容取当前工作区（含未保存修改）。 */
export function buildExportPackage(meta: ExportMeta, structure: GraphStructure, positions: Positions): OntologyExportPackage {
  return {
    format: 'ontology-structure',
    format_version: 1,
    exported_at: nowIso(),
    ontology: {
      id: meta.id,
      name: meta.name,
      domain: meta.domain,
      description: meta.description,
      icon: meta.icon ?? 'i-lucide-network',
      source_version: meta.version,
      source_status: meta.status,
    },
    structure: {
      object_types: structure.objectTypes,
      link_types: structure.linkTypes,
      actions: structure.actions,
      functions: structure.functions,
    },
    canvas_layout: layoutFromPositions(positions, structure.objectTypes.map((item) => item.id)),
  }
}

export type ImportedStructure = Pick<GraphStructure, 'objectTypes' | 'linkTypes' | 'actions' | 'functions'>

export type ImportResult =
  | { ok: true; structure: ImportedStructure; positions: Positions }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasIdentity(value: unknown): value is { id: string; name: string } {
  return isRecord(value) && typeof value.id === 'string' && value.id !== '' && typeof value.name === 'string'
}

/**
 * 解析导入文件：接受导出包（{ structure, canvas_layout }）或直接的四类数组（object_types / link_types / actions / functions）。
 * 只做形状校验，引用完整性交给「校验」按钮。
 */
export function parseStructurePackage(text: string): ImportResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: '文件不是合法的 JSON' }
  }
  if (!isRecord(data)) return { ok: false, error: '文件内容不是对象' }
  const body = isRecord(data.structure) ? data.structure : data
  const keys = ['object_types', 'link_types', 'actions', 'functions'] as const
  for (const key of keys) {
    if (body[key] !== undefined && !Array.isArray(body[key])) return { ok: false, error: `${key} 必须是数组` }
  }
  if (!Array.isArray(body.object_types)) return { ok: false, error: '缺少 object_types' }
  for (const key of keys) {
    const items = (body[key] ?? []) as unknown[]
    const index = items.findIndex((item) => !hasIdentity(item))
    if (index >= 0) return { ok: false, error: `${key} 第 ${index + 1} 项缺少 id 或 name` }
  }
  const objectTypes = (body.object_types as Record<string, unknown>[]).map((item) => ({
    ...item,
    display_name: typeof item.display_name === 'string' ? item.display_name : String(item.name),
    properties: Array.isArray(item.properties) ? item.properties : [],
    primary_key: typeof item.primary_key === 'string' ? item.primary_key : '',
  })) as unknown as ObjectType[]
  const linkTypes = ((body.link_types ?? []) as Record<string, unknown>[]).map((item) => ({
    ...item,
    display_name: typeof item.display_name === 'string' ? item.display_name : String(item.name),
    properties: Array.isArray(item.properties) ? item.properties : [],
  })) as unknown as LinkType[]
  const badLink = linkTypes.find((item) => typeof item.source_object_type_id !== 'string' || typeof item.target_object_type_id !== 'string')
  if (badLink) return { ok: false, error: `关系「${badLink.name}」缺少两端对象` }
  const actions = ((body.actions ?? []) as Record<string, unknown>[]).map((item) => ({
    ...item,
    display_name: typeof item.display_name === 'string' ? item.display_name : String(item.name),
    parameters: Array.isArray(item.parameters) ? item.parameters : [],
    rules: Array.isArray(item.rules) ? item.rules : [],
    requires_approval: Boolean(item.requires_approval),
  })) as unknown as OntologyAction[]
  const functions = ((body.functions ?? []) as Record<string, unknown>[]).map((item) => ({
    ...item,
    display_name: typeof item.display_name === 'string' ? item.display_name : String(item.name),
    parameters: Array.isArray(item.parameters) ? item.parameters : [],
    body: typeof item.body === 'string' ? item.body : '',
    enabled: item.enabled !== false,
  })) as unknown as OntologyFunction[]
  const layout = isRecord(data.canvas_layout) ? (data.canvas_layout as CanvasLayout) : null
  return { ok: true, structure: { objectTypes, linkTypes, actions, functions }, positions: positionsFromLayout(layout) }
}
