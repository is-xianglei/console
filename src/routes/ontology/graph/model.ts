// 图谱编辑器的结构模型与纯操作：新建、更新、级联删除影响、导入导出。
// 全部为不可变更新（返回新对象），供撤销/重做直接保存快照引用。

import type {
  ActionParameter,
  ActionRule,
  ActionRuleConfig,
  ActionRuleType,
  CanvasLayout,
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
    objectTypes: workspace.objectTypes,
    linkTypes: workspace.linkTypes,
    actions: workspace.actions,
    functions: workspace.functions,
    sentinels: workspace.sentinels,
    mappings: workspace.mappings,
    linkMappings: workspace.linkMappings,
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

/** 技术名只允许小写字母、数字、下划线，且以字母开头；其它字符（含空格、连字符）都收敛成下划线分隔。 */
export function sanitizeIdentifier(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .replace(/_+$/, '')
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

export function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${random}`
}

function nowIso(): string {
  return new Date().toISOString()
}

// ---------- 新建 ----------

export function createProperty(existing: OntologyProperty[]): OntologyProperty {
  const index = nextNumber(existing.map((item) => item.name), 'property_')
  return {
    id: newId('prop'),
    name: uniqueName(`property_${index}`, existing.map((item) => item.name)),
    displayName: `属性 ${index}`,
    type: 'string',
    required: false,
    source: 'stored',
  }
}

export function createObjectType(structure: GraphStructure, now = nowIso()): ObjectType {
  const index = nextNumber(structure.objectTypes.map((item) => item.name), 'object_')
  return {
    id: newId('ot'),
    name: uniqueName(`object_${index}`, structure.objectTypes.map((item) => item.name)),
    displayName: `新对象 ${index}`,
    icon: 'i-lucide-box',
    primaryKey: 'id',
    properties: [{ id: newId('prop'), name: 'id', displayName: '编号', type: 'string', required: true, source: 'stored' }],
    createdAt: now,
    updatedAt: now,
  }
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
    id: newId('lt'),
    name: input.name.trim(),
    displayName: input.displayName.trim(),
    sourceObjectTypeId: input.sourceObjectTypeId,
    targetObjectTypeId: input.targetObjectTypeId,
    cardinality: input.cardinality,
    properties: [],
    createdAt: now,
    updatedAt: now,
  }
  if (input.sourceRole?.trim()) link.sourceRole = input.sourceRole.trim()
  if (input.targetRole?.trim()) link.targetRole = input.targetRole.trim()
  return link
}

/** 拖线建关系时的默认命名：源_to_目标 / 源 → 目标。 */
export function suggestLinkNames(structure: GraphStructure, sourceId: string, targetId: string): { name: string; displayName: string } {
  const source = structure.objectTypes.find((item) => item.id === sourceId)
  const target = structure.objectTypes.find((item) => item.id === targetId)
  const base = sanitizeIdentifier(`${source?.name ?? 'source'}_to_${target?.name ?? 'target'}`) || 'link'
  return {
    name: uniqueName(base, structure.linkTypes.map((item) => item.name)),
    displayName: `${source?.displayName ?? '源'} → ${target?.displayName ?? '目标'}`,
  }
}

export function createAction(structure: GraphStructure, objectTypeId: string, now = nowIso()): OntologyAction {
  const index = nextNumber(structure.actions.map((item) => item.name), 'action_')
  return {
    id: newId('act'),
    name: uniqueName(`action_${index}`, structure.actions.map((item) => item.name)),
    displayName: `新动作 ${index}`,
    objectTypeId,
    parameters: [],
    rules: [],
    requiresApproval: false,
    createdAt: now,
    updatedAt: now,
  }
}

export function createFunction(structure: GraphStructure, objectTypeId: string | undefined, now = nowIso()): OntologyFunction {
  const index = nextNumber(structure.functions.map((item) => item.name), 'function_')
  return {
    id: newId('fn'),
    name: uniqueName(`function_${index}`, structure.functions.map((item) => item.name)),
    displayName: `新函数 ${index}`,
    functionType: 'object',
    language: 'expression',
    targetObjectTypeId: objectTypeId,
    parameters: [],
    returnType: 'number',
    body: '',
    enabled: true,
    createdAt: now,
    updatedAt: now,
  }
}

export function createParameter(existing: ActionParameter[]): ActionParameter {
  const index = nextNumber(existing.map((item) => item.name), 'param_')
  return {
    id: newId('param'),
    name: uniqueName(`param_${index}`, existing.map((item) => item.name)),
    displayName: `参数 ${index}`,
    type: 'string',
    required: false,
  }
}

export function defaultRuleConfig(type: ActionRuleType): ActionRuleConfig {
  switch (type) {
    case 'create_object':
      return { type, targetObjectTypeId: '', propertyMappings: [] }
    case 'update_property':
      return { type, targetProperty: '', valueSource: 'parameter', value: '' }
    case 'create_link':
      return { type, linkTypeId: '', targetSource: 'parameter', targetValue: '' }
    case 'delete_link':
      return { type, linkTypeId: '', condition: '' }
    case 'validation':
      return { type, condition: '', errorMessage: '' }
    case 'webhook':
      return { type, url: '', method: 'POST' }
    case 'notification':
      return { type, channel: 'internal', recipientSource: 'constant', recipient: '', messageTemplate: '' }
    case 'function':
      return { type, functionId: '', parameterMappings: [] }
  }
}

export const RULE_TYPE_LABEL: Record<ActionRuleType, string> = {
  create_object: '创建对象',
  update_property: '更新属性',
  create_link: '创建关系',
  delete_link: '删除关系',
  validation: '校验',
  webhook: '调用接口',
  notification: '发送通知',
  function: '调用函数',
}

export function createRule(type: ActionRuleType, existing: ActionRule[]): ActionRule {
  return {
    id: newId('rule'),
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
  return { ...structure, objectTypes: structure.objectTypes.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: now } : item)) }
}

export function updateLinkType(structure: GraphStructure, id: string, patch: Partial<LinkType>, now = nowIso()): GraphStructure {
  return { ...structure, linkTypes: structure.linkTypes.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: now } : item)) }
}

export function updateAction(structure: GraphStructure, id: string, patch: Partial<OntologyAction>, now = nowIso()): GraphStructure {
  return { ...structure, actions: structure.actions.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: now } : item)) }
}

export function updateFunction(structure: GraphStructure, id: string, patch: Partial<OntologyFunction>, now = nowIso()): GraphStructure {
  return { ...structure, functions: structure.functions.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: now } : item)) }
}

/**
 * 属性改名：主键按属性名引用，改名的若是主键要同步，否则主键会悬空。
 */
export function patchProperty(objectType: ObjectType, propertyId: string, patch: Partial<OntologyProperty>): Partial<ObjectType> {
  const previous = objectType.properties.find((item) => item.id === propertyId)
  const properties = objectType.properties.map((item) => (item.id === propertyId ? { ...item, ...patch } : item))
  const result: Partial<ObjectType> = { properties }
  if (previous && patch.name !== undefined && objectType.primaryKey === previous.name) result.primaryKey = patch.name
  return result
}

export function removeProperty(objectType: ObjectType, propertyId: string): Partial<ObjectType> {
  const removed = objectType.properties.find((item) => item.id === propertyId)
  const properties = objectType.properties.filter((item) => item.id !== propertyId)
  const result: Partial<ObjectType> = { properties }
  if (removed && objectType.primaryKey === removed.name) result.primaryKey = properties[0]?.name ?? ''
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
    for (const item of structure.linkTypes) if (item.sourceObjectTypeId === ref.id || item.targetObjectTypeId === ref.id) result.linkTypes.add(item.id)
    for (const item of structure.actions) if (item.objectTypeId === ref.id) result.actions.add(item.id)
    for (const item of structure.functions) {
      if (item.functionType !== 'action_validation' && item.targetObjectTypeId === ref.id) result.functions.add(item.id)
    }
    for (const item of structure.mappings) if (item.targetObjectTypeId === ref.id) result.mappings.add(item.id)
  } else if (ref.kind === 'link') {
    result.linkTypes.add(ref.id)
  } else if (ref.kind === 'action') {
    result.actions.add(ref.id)
  } else if (ref.kind === 'function') {
    result.functions.add(ref.id)
  }
  // 校验函数随所校验的动作一起删除
  for (const item of structure.functions) {
    if (item.functionType === 'action_validation' && item.targetActionId && result.actions.has(item.targetActionId)) result.functions.add(item.id)
  }
  for (const item of structure.linkMappings) if (item.linkTypeId && result.linkTypes.has(item.linkTypeId)) result.linkMappings.add(item.id)
  // 绑定范围或连接路径里引用了被删对象/关系的哨兵无法再求值，一起删除
  for (const item of structure.sentinels) {
    const boundObject = item.bindings.some((binding) => result.objectTypes.has(binding.objectTypeId))
      || (item.pattern?.stages ?? []).some((stage) => result.objectTypes.has(stage.objectTypeId))
    const boundLink = item.links.some((link) => result.linkTypes.has(link.linkTypeId))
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

export function deleteImpact(structure: GraphStructure, ref: ElementRef): DeleteImpact | null {
  const target = findElement(structure, ref)
  if (!target) return null
  const cascade = cascadeOf(structure, ref)
  const label = (item: { displayName?: string; name: string }) => item.displayName || item.name
  const pick = <T extends { id: string }>(items: T[], ids: Set<string>, toLabel: (item: T) => string) =>
    items.filter((item) => ids.has(item.id) && item.id !== ref.id).map((item) => ({ id: item.id, label: toLabel(item) }))
  const groups: ImpactGroup[] = [
    { key: 'links', label: '关系', tone: 'removed', items: pick(structure.linkTypes, cascade.linkTypes, label) },
    { key: 'actions', label: '动作', tone: 'removed', items: pick(structure.actions, cascade.actions, label) },
    { key: 'functions', label: '函数', tone: 'removed', items: pick(structure.functions, cascade.functions, label) },
    { key: 'sentinels', label: '哨兵', tone: 'removed', items: pick(structure.sentinels, cascade.sentinels, label) },
    { key: 'mappings', label: '对象映射', tone: 'removed', items: pick(structure.mappings, cascade.mappings, (item) => item.entityClass || item.id) },
    { key: 'linkMappings', label: '关系映射', tone: 'removed', items: pick(structure.linkMappings, cascade.linkMappings, (item) => item.relationType || item.id) },
  ]
  // 保留但会受影响的引用
  const computedRefs: ImpactItem[] = []
  for (const objectType of structure.objectTypes) {
    if (cascade.objectTypes.has(objectType.id)) continue
    for (const property of objectType.properties) {
      if (property.source === 'computed' && property.functionId && cascade.functions.has(property.functionId)) {
        computedRefs.push({ id: `${objectType.id}:${property.id}`, label: `${label(objectType)}.${property.displayName || property.name}` })
      }
    }
  }
  const sentinelRefs = structure.sentinels
    .filter((item) => !cascade.sentinels.has(item.id) && item.actionIds.some((actionId) => cascade.actions.has(actionId)))
    .map((item) => ({ id: item.id, label: label(item) }))
  const validationRefs = structure.actions
    .filter((item) => !cascade.actions.has(item.id) && item.validationFunctionId && cascade.functions.has(item.validationFunctionId))
    .map((item) => ({ id: item.id, label: label(item) }))
  groups.push(
    { key: 'computed', label: '计算属性将失去函数', tone: 'affected', items: computedRefs },
    { key: 'sentinelActions', label: '哨兵将解除该动作', tone: 'affected', items: sentinelRefs },
    { key: 'validation', label: '动作将解除校验函数', tone: 'affected', items: validationRefs },
  )
  return {
    target: { id: ref.id, label: label(target as { displayName?: string; name: string }) },
    groups: groups.filter((group) => group.items.length > 0),
  }
}

export function applyDelete(structure: GraphStructure, ref: ElementRef): GraphStructure {
  if (ref.kind === 'sentinel') return structure
  const cascade = cascadeOf(structure, ref)
  return {
    objectTypes: structure.objectTypes.filter((item) => !cascade.objectTypes.has(item.id)),
    linkTypes: structure.linkTypes.filter((item) => !cascade.linkTypes.has(item.id)),
    actions: structure.actions
      .filter((item) => !cascade.actions.has(item.id))
      .map((item) => {
        if (!item.validationFunctionId || !cascade.functions.has(item.validationFunctionId)) return item
        const next = { ...item }
        delete next.validationFunctionId
        return next
      }),
    functions: structure.functions.filter((item) => !cascade.functions.has(item.id)),
    sentinels: structure.sentinels
      .filter((item) => !cascade.sentinels.has(item.id))
      .map((item) => {
        if (!item.actionIds.some((actionId) => cascade.actions.has(actionId))) return item
        const actionParameters = item.actionParameters ? { ...item.actionParameters } : undefined
        for (const actionId of cascade.actions) if (actionParameters) delete actionParameters[actionId]
        return { ...item, actionIds: item.actionIds.filter((actionId) => !cascade.actions.has(actionId)), actionParameters }
      }),
    mappings: structure.mappings.filter((item) => !cascade.mappings.has(item.id)),
    linkMappings: structure.linkMappings.filter((item) => !cascade.linkMappings.has(item.id)),
  }
}

// ---------- 导入导出 ----------

export interface ExportMeta {
  id: string
  name: string
  domain: string
  description?: string
  icon?: string
  version: string
  status: OntologyExportPackage['ontology']['sourceStatus']
}

/** 与详情页「导出」同一格式（ontology-structure v1），只是内容取当前工作区（含未保存修改）。 */
export function buildExportPackage(meta: ExportMeta, structure: GraphStructure, positions: Positions): OntologyExportPackage {
  return {
    format: 'ontology-structure',
    formatVersion: 1,
    exportedAt: nowIso(),
    ontology: {
      id: meta.id,
      name: meta.name,
      domain: meta.domain,
      description: meta.description,
      icon: meta.icon ?? 'i-lucide-network',
      sourceVersion: meta.version,
      sourceStatus: meta.status,
    },
    structure: {
      objectTypes: structure.objectTypes,
      linkTypes: structure.linkTypes,
      actions: structure.actions,
      functions: structure.functions,
    },
    canvasLayout: layoutFromPositions(positions, structure.objectTypes.map((item) => item.id)),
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
 * 解析导入文件：接受导出包（{ structure, canvasLayout }）或直接的四类数组。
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
  const keys = ['objectTypes', 'linkTypes', 'actions', 'functions'] as const
  for (const key of keys) {
    if (body[key] !== undefined && !Array.isArray(body[key])) return { ok: false, error: `${key} 必须是数组` }
  }
  if (!Array.isArray(body.objectTypes)) return { ok: false, error: '缺少 objectTypes' }
  for (const key of keys) {
    const items = (body[key] ?? []) as unknown[]
    const index = items.findIndex((item) => !hasIdentity(item))
    if (index >= 0) return { ok: false, error: `${key} 第 ${index + 1} 项缺少 id 或 name` }
  }
  const objectTypes = (body.objectTypes as Record<string, unknown>[]).map((item) => ({
    ...item,
    displayName: typeof item.displayName === 'string' ? item.displayName : String(item.name),
    properties: Array.isArray(item.properties) ? item.properties : [],
    primaryKey: typeof item.primaryKey === 'string' ? item.primaryKey : '',
  })) as unknown as ObjectType[]
  const linkTypes = ((body.linkTypes ?? []) as Record<string, unknown>[]).map((item) => ({
    ...item,
    displayName: typeof item.displayName === 'string' ? item.displayName : String(item.name),
    properties: Array.isArray(item.properties) ? item.properties : [],
  })) as unknown as LinkType[]
  const badLink = linkTypes.find((item) => typeof item.sourceObjectTypeId !== 'string' || typeof item.targetObjectTypeId !== 'string')
  if (badLink) return { ok: false, error: `关系「${badLink.name}」缺少两端对象` }
  const actions = ((body.actions ?? []) as Record<string, unknown>[]).map((item) => ({
    ...item,
    displayName: typeof item.displayName === 'string' ? item.displayName : String(item.name),
    parameters: Array.isArray(item.parameters) ? item.parameters : [],
    rules: Array.isArray(item.rules) ? item.rules : [],
    requiresApproval: Boolean(item.requiresApproval),
  })) as unknown as OntologyAction[]
  const functions = ((body.functions ?? []) as Record<string, unknown>[]).map((item) => ({
    ...item,
    displayName: typeof item.displayName === 'string' ? item.displayName : String(item.name),
    parameters: Array.isArray(item.parameters) ? item.parameters : [],
    body: typeof item.body === 'string' ? item.body : '',
    enabled: item.enabled !== false,
  })) as unknown as OntologyFunction[]
  const layout = isRecord(data.canvasLayout) ? (data.canvasLayout as CanvasLayout) : null
  return { ok: true, structure: { objectTypes, linkTypes, actions, functions }, positions: positionsFromLayout(layout) }
}
