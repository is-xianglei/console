// 本体结构的简写构造器：让种子文件只写业务内容，ID 与默认字段在这里统一补齐。

import type {
  ActionParameter,
  ActionRule,
  ActionRuleConfig,
  LinkCardinality,
  LinkType,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
  PropertyType,
  Sentinel,
  VersionNode,
} from '@/interfaces/ontology/model'

export interface PropertyFlags {
  required?: boolean
  /** 计算属性绑定的 object 函数 ID。 */
  computed?: string
  enum?: string[]
  description?: string
}

/** [技术名, 显示名, 类型, 选项]。 */
export type PropertyDef = [string, string, PropertyType, PropertyFlags?]

function toProperty(ownerId: string, [name, displayName, type, flags = {}]: PropertyDef): OntologyProperty {
  const property: OntologyProperty = {
    id: `${ownerId.replace(/^(ot|lt)-/, 'prop-')}-${name}`,
    name,
    displayName,
    type,
    required: flags.required ?? false,
    source: flags.computed ? 'computed' : 'stored',
  }
  if (flags.computed) property.functionId = flags.computed
  if (flags.enum) property.validation = { enum: flags.enum }
  if (flags.description) property.description = flags.description
  return property
}

export function objectType(def: {
  id: string
  name: string
  displayName: string
  description: string
  icon: string
  color: string
  primaryKey: string
  properties: PropertyDef[]
  at: string
}): ObjectType {
  return {
    id: def.id,
    name: def.name,
    displayName: def.displayName,
    description: def.description,
    icon: def.icon,
    color: def.color,
    primaryKey: def.primaryKey,
    properties: def.properties.map((item) => toProperty(def.id, item)),
    createdAt: def.at,
    updatedAt: def.at,
  }
}

export function linkType(def: {
  id: string
  name: string
  displayName: string
  description?: string
  source: string
  target: string
  cardinality: LinkCardinality
  sourceRole: string
  targetRole: string
  properties?: PropertyDef[]
  at: string
}): LinkType {
  const link: LinkType = {
    id: def.id,
    name: def.name,
    displayName: def.displayName,
    sourceObjectTypeId: def.source,
    targetObjectTypeId: def.target,
    cardinality: def.cardinality,
    sourceRole: def.sourceRole,
    targetRole: def.targetRole,
    properties: (def.properties ?? []).map((item) => toProperty(def.id, item)),
    createdAt: def.at,
    updatedAt: def.at,
  }
  if (def.description) link.description = def.description
  return link
}

/** [技术名, 显示名, 类型, 必填, 选项]。 */
export type ParameterDef = [string, string, PropertyType, boolean, string[]?]

export function parameters(actionId: string, defs: ParameterDef[]): ActionParameter[] {
  return defs.map(([name, displayName, type, required, options]) => {
    const parameter: ActionParameter = {
      id: `${actionId.replace(/^act-/, 'param-')}-${name}`,
      name,
      displayName,
      type,
      required,
    }
    if (options) parameter.options = options
    return parameter
  })
}

export function rules(actionId: string, defs: Array<[string, ActionRuleConfig]>): ActionRule[] {
  return defs.map(([name, config], index) => ({
    id: `${actionId.replace(/^act-/, 'rule-')}-${index + 1}`,
    type: config.type,
    name,
    enabled: true,
    order: index + 1,
    config,
  }))
}

/** 哨兵默认字段：内置于发布、按变更触发、进入条件时处置。 */
export function sentinel(
  ontologyId: string,
  def: Omit<Sentinel, 'ontologyId' | 'status' | 'origin' | 'onChange' | 'onSchedule' | 'scanIntervalSeconds' | 'triggerMode' | 'muted' | 'enabled'>
    & Partial<Pick<Sentinel, 'onChange' | 'onSchedule' | 'scanIntervalSeconds' | 'triggerMode' | 'muted' | 'enabled'>>,
): Sentinel {
  const muted = def.muted ?? false
  const enabled = def.enabled ?? true
  return {
    onChange: true,
    onSchedule: false,
    scanIntervalSeconds: 300,
    triggerMode: 'on_enter',
    ...def,
    ontologyId,
    muted,
    enabled,
    origin: 'release_builtin',
    status: !enabled ? 'disabled' : muted ? 'shadow' : 'online',
  }
}

export function mapping(def: {
  id: string
  datasetId: string
  entityClass: string
  target: string | null
  primaryKey: string
  fields: Record<string, string>
  autoApplyOnReview?: boolean
  autoApplyOnVersion?: boolean
  appliedVersionId?: string
  confidence?: number
}): OntologyMapping {
  const fieldMapping: Record<string, string | boolean> = { ...def.fields, __primary_key__: def.primaryKey }
  if (def.autoApplyOnReview) fieldMapping.__auto_apply_on_review__ = true
  if (def.autoApplyOnVersion) fieldMapping.__auto_apply_on_version__ = true
  if (def.appliedVersionId) fieldMapping.__applied_dataset_version_id__ = def.appliedVersionId
  return {
    id: def.id,
    curatedDatasetId: def.datasetId,
    entityClass: def.entityClass,
    fieldMapping,
    targetObjectTypeId: def.target,
    status: 'active',
    confidence: def.confidence ?? 1,
  }
}

export function linkMapping(def: {
  id: string
  linkTypeId: string
  relationType: string
  src?: string
  tgt?: string
  edge?: string
  srcKey: string
  tgtKey: string
  fields?: Record<string, string>
  autoApplyOnReview?: boolean
  autoApplyOnVersion?: boolean
}): OntologyLinkMapping {
  const fieldMapping: Record<string, string | boolean> = { ...(def.fields ?? {}) }
  if (def.autoApplyOnReview) fieldMapping.__auto_apply_on_review__ = true
  if (def.autoApplyOnVersion) fieldMapping.__auto_apply_on_version__ = true
  return {
    id: def.id,
    srcDatasetId: def.src ?? null,
    tgtDatasetId: def.tgt ?? null,
    edgeDatasetId: def.edge ?? null,
    relationType: def.relationType,
    srcKey: def.srcKey,
    tgtKey: def.tgtKey,
    status: 'active',
    linkTypeId: def.linkTypeId,
    fieldMapping,
  }
}

/** 版本节点；snapshot_hash / hasSemanticLayer / semanticRevision 由组装阶段按快照补齐。 */
export function versionNode(def: {
  id: string
  number: string
  label: string
  description: string
  parent: string | null
  base: string | null
  promotedFrom?: string | null
  kind: VersionNode['node_kind']
  status: VersionNode['lifecycle_status']
  revision: number
  createdAt: string
  publishedAt?: string | null
  createdBy?: string
}): VersionNode {
  return {
    id: def.id,
    version_number: def.number,
    version_label: def.label,
    description: def.description,
    parent_version_id: def.parent,
    base_release_id: def.base,
    promoted_from_id: def.promotedFrom ?? null,
    node_kind: def.kind,
    lifecycle_status: def.status,
    revision: def.revision,
    snapshot_hash: '',
    hasSemanticLayer: false,
    semanticRevision: 0,
    created_by: def.createdBy ?? 'admin',
    created_at: def.createdAt,
    published_at: def.publishedAt ?? null,
    latest_trial: null,
  }
}
