// 本体模块 mock 的业务引擎：门禁检查、试跑、影响分析、运行统计、动作执行效果。
// 纯函数，只读写传入的模拟世界；不要 import mock-store（避免循环初始化）。

import { ontologyKey, type MockDataset, type MockOntology, type MockOntologyWorld, type MockSnapshot, type MockVersion } from '@/constants/ontology'
import { evaluateExpression, type ExpressionScope } from '@/constants/ontology/expression'
import { FUNCTION_IMPLS } from '@/constants/ontology/functions'
import { fingerprint, utcDate, utcDateRange } from '@/constants/ontology/random'
import {
  actionEffects,
  actionTargetId,
  computeDerived,
  instanceLabel,
  isHiddenMappingKey,
  mappingBindingMode,
  projectSnapshot,
  renderActionParameters,
  resolveMappingTarget,
} from '@/constants/ontology/runtime'
import type {
  ActionExecutionLog,
  AutonomyActionStat,
  ImpactReport,
  InstanceFact,
  LinkInstance,
  ObjectInstance,
  ObjectType,
  OntologyAction,
  OntologyOverview,
  OntologyWorkspace,
  OverviewHealthItem,
  ReleaseGateIssue,
  RuntimeDay,
  SemanticIssue,
  SemanticOverview,
  Sentinel,
  TrialActionSample,
  TrialPreflight,
  TrialPreflightCheck,
  TrialRun,
  TrialSentinelResult,
  WorkspaceMode,
} from '@/interfaces/ontology/model'

// ============================================================
// 工作区
// ============================================================

export function workspaceMode(version: MockVersion): WorkspaceMode {
  if (version.node.node_kind === 'release') return 'release'
  if (version.node.lifecycle_status === 'trial_ready') return 'trial'
  if (version.node.lifecycle_status === 'superseded') return 'archived'
  return 'draft'
}

export function revisionOf(version: MockVersion): string {
  return `${version.node.revision}:${version.node.snapshot_hash}`
}

export function refreshHash(version: MockVersion): void {
  version.node.snapshot_hash = fingerprint(version.snapshot)
}

export function toWorkspace(ontology: MockOntology, version: MockVersion): OntologyWorkspace {
  const mode = workspaceMode(version)
  const trialInstances = mode === 'trial' && version.node.latest_trial?.status === 'passed'
    ? ontology.runtime.instances.slice(0, 20).map((item) => ({ ...item, source: 'trial', createdAt: version.node.latest_trial!.created_at, updatedAt: version.node.latest_trial!.created_at }))
    : []
  const sentinels = version.snapshot.sentinels.map((item) => ({ ...item, releaseId: version.node.node_kind === 'release' ? version.node.id : null }))
  return {
    id: ontology.info.id,
    name: ontology.info.name,
    description: ontology.info.description,
    version: version.node.version_number,
    versionId: version.node.id,
    revision: revisionOf(version),
    workspaceMode: mode,
    editable: mode === 'draft',
    isCurrentRelease: ontology.info.current_release_id === version.node.id,
    nodeKind: version.node.node_kind,
    lifecycleStatus: version.node.lifecycle_status,
    publishedAt: version.node.published_at,
    objectTypes: version.snapshot.objectTypes,
    linkTypes: version.snapshot.linkTypes,
    actions: version.snapshot.actions,
    functions: version.snapshot.functions,
    sentinels,
    mappings: version.snapshot.mappings,
    linkMappings: version.snapshot.linkMappings,
    canvasLayout: version.canvasLayout,
    instances: trialInstances,
    linkInstances: [],
    executionLogs: [],
    trialRun: version.node.latest_trial,
  }
}

// ============================================================
// 门禁：结构 / 映射契约 / 语义一致性
// ============================================================

export const MAPPING_ISSUE_CODES = new Set([
  'object_type_mapping_required',
  'mapping_property_missing',
  'mapping_dataset_missing',
  'mapping_field_mapping_invalid',
  'link_mapping_property_missing',
])

export function structureIssues(snapshot: MockSnapshot): ReleaseGateIssue[] {
  const issues: ReleaseGateIssue[] = []
  const objectIds = new Set(snapshot.objectTypes.map((item) => item.id))
  const linkIds = new Set(snapshot.linkTypes.map((item) => item.id))
  const actionIds = new Set(snapshot.actions.map((item) => item.id))
  const functionIds = new Set(snapshot.functions.map((item) => item.id))
  for (const item of snapshot.objectTypes) {
    if (!item.properties.some((property) => property.name === item.primaryKey)) {
      issues.push({ code: 'primary_key_missing', kind: 'objectType', id: item.id, name: item.displayName, field: 'primaryKey', targetId: item.id, targetName: item.displayName, message: `对象实体「${item.displayName}」的主键 ${item.primaryKey} 不是它的属性` })
    }
    for (const property of item.properties) {
      if (property.source === 'computed' && (!property.functionId || !functionIds.has(property.functionId))) {
        issues.push({ code: 'computed_function_missing', kind: 'objectType', id: item.id, name: item.displayName, field: property.name, targetId: item.id, targetName: item.displayName, message: `计算属性「${property.displayName}」绑定的函数不存在` })
      }
    }
  }
  for (const item of snapshot.linkTypes) {
    if (!objectIds.has(item.sourceObjectTypeId) || !objectIds.has(item.targetObjectTypeId)) {
      issues.push({ code: 'dangling_reference', kind: 'linkType', id: item.id, name: item.displayName, targetId: item.id, targetName: item.displayName, message: `关系「${item.displayName}」的端点对象实体不存在` })
    }
  }
  for (const item of snapshot.actions) {
    if (!objectIds.has(item.objectTypeId)) {
      issues.push({ code: 'dangling_reference', kind: 'action', id: item.id, name: item.displayName, field: 'objectTypeId', message: `动作「${item.displayName}」作用的对象实体不存在` })
    }
    if (item.validationFunctionId && !functionIds.has(item.validationFunctionId)) {
      issues.push({ code: 'dangling_reference', kind: 'action', id: item.id, name: item.displayName, field: 'validationFunctionId', message: `动作「${item.displayName}」的校验函数不存在` })
    }
  }
  for (const item of snapshot.functions) {
    if ((item.targetObjectTypeId && !objectIds.has(item.targetObjectTypeId)) || (item.targetActionId && !actionIds.has(item.targetActionId))) {
      issues.push({ code: 'dangling_reference', kind: 'function', id: item.id, name: item.displayName, message: `函数「${item.displayName}」绑定的对象或动作不存在` })
    }
  }
  for (const item of snapshot.sentinels) {
    const broken = item.bindings.some((binding) => !objectIds.has(binding.objectTypeId))
      || item.links.some((link) => !linkIds.has(link.linkTypeId))
      || item.actionIds.some((id) => !actionIds.has(id))
    if (broken) {
      issues.push({ code: 'sentinel_reference_missing', kind: 'sentinel', id: item.id, name: item.displayName, message: `哨兵「${item.displayName}」引用了不存在的对象、关系或动作` })
    }
  }
  return issues
}

export function mappingIssues(snapshot: MockSnapshot, datasets: MockDataset[]): ReleaseGateIssue[] {
  const issues: ReleaseGateIssue[] = []
  const datasetById = new Map(datasets.map((item) => [item.id, item]))
  for (const objectType of snapshot.objectTypes) {
    const mappings = snapshot.mappings.filter((item) => resolveMappingTarget(item, snapshot.objectTypes)?.id === objectType.id)
    if (!mappings.length) {
      issues.push({ code: 'object_type_mapping_required', kind: 'objectType', id: objectType.id, name: objectType.displayName, targetId: objectType.id, targetName: objectType.displayName, message: `对象实体「${objectType.displayName}」还没有配置数据映射` })
      continue
    }
    for (const mapping of mappings) {
      const dataset = mapping.curatedDatasetId ? datasetById.get(mapping.curatedDatasetId) : undefined
      const name = dataset?.name ?? mapping.entityClass
      if (!dataset) {
        issues.push({ code: 'mapping_dataset_missing', kind: 'mapping', id: mapping.id, name, field: 'curatedDatasetId', targetId: objectType.id, targetName: objectType.displayName, message: `映射引用的数据集 ${mapping.curatedDatasetId ?? '（空）'} 不存在` })
        continue
      }
      const columns = new Set(dataset.columns.map((item) => item.name))
      for (const property of objectType.properties) {
        if (property.source === 'computed' || !property.required) continue
        if (typeof mapping.fieldMapping[property.name] !== 'string') {
          issues.push({ code: 'mapping_property_missing', kind: 'mapping', id: mapping.id, name, field: property.name, targetId: objectType.id, targetName: objectType.displayName, message: `必填属性「${property.displayName}」尚未映射数据列` })
        }
      }
      for (const [property, column] of Object.entries(mapping.fieldMapping)) {
        if (isHiddenMappingKey(property) || typeof column !== 'string') continue
        if (!columns.has(column)) {
          issues.push({ code: 'mapping_field_mapping_invalid', kind: 'mapping', id: mapping.id, name, field: property, targetId: objectType.id, targetName: objectType.displayName, message: `属性「${property}」映射的列 ${column} 在数据集「${dataset.name}」中不存在` })
        }
      }
    }
  }
  return issues
}

export function mappingWarnings(snapshot: MockSnapshot, datasets: MockDataset[]): Array<{ message: string; code: string }> {
  const warnings: Array<{ message: string; code: string }> = []
  const datasetById = new Map(datasets.map((item) => [item.id, item]))
  for (const linkType of snapshot.linkTypes) {
    if (!snapshot.linkMappings.some((item) => item.linkTypeId === linkType.id)) {
      warnings.push({ code: 'link_type_mapping_required', message: `关系「${linkType.displayName}」尚未配置映射，试跑不会产生该关系实例` })
    }
  }
  for (const mapping of snapshot.mappings) {
    const dataset = mapping.curatedDatasetId ? datasetById.get(mapping.curatedDatasetId) : undefined
    if (dataset?.kind === 'curated' && dataset.status !== 'approved') {
      warnings.push({ code: 'dataset_review_pending', message: `数据集「${dataset.name}」最新版本${dataset.status === 'rejected' ? '已驳回' : '待审核'}，试跑使用最近一次已批准版本` })
    }
    if (mappingBindingMode(mapping, snapshot.objectTypes) === 'auto_create') {
      warnings.push({ code: 'mapping_auto_create', message: `映射「${mapping.entityClass}」未绑定对象实体，灌入时将由数据自建类型` })
    }
  }
  const optionalGaps = incompleteMappings(snapshot).reduce((sum, item) => sum + item.missing.length, 0)
  if (optionalGaps) warnings.push({ code: 'mapping_optional_property_missing', message: `${optionalGaps} 个可选属性没有映射数据列，对应字段将为空` })
  return warnings
}

/** 存储属性没有全部映射的对象映射（「字段待补齐」）。 */
export function incompleteMappings(snapshot: MockSnapshot): Array<{ mappingId: string; objectTypeId: string; missing: string[] }> {
  const result: Array<{ mappingId: string; objectTypeId: string; missing: string[] }> = []
  for (const mapping of snapshot.mappings) {
    const objectType = resolveMappingTarget(mapping, snapshot.objectTypes)
    if (!objectType) continue
    const missing = objectType.properties
      .filter((item) => item.source !== 'computed' && typeof mapping.fieldMapping[item.name] !== 'string')
      .map((item) => item.name)
    if (missing.length) result.push({ mappingId: mapping.id, objectTypeId: objectType.id, missing })
  }
  return result
}

const EMPTY_SNAPSHOT: MockSnapshot = { objectTypes: [], linkTypes: [], actions: [], functions: [], sentinels: [], mappings: [], linkMappings: [] }

function baseSnapshotOf(ontology: MockOntology, version: MockVersion): MockSnapshot {
  const base = version.node.base_release_id ? ontology.versions.find((item) => item.node.id === version.node.base_release_id) : undefined
  return base && base.node.id !== version.node.id ? base.snapshot : EMPTY_SNAPSHOT
}

export function semanticIssues(ontology: MockOntology, version: MockVersion): SemanticIssue[] {
  if (!version.semantic) return []
  const issues: SemanticIssue[] = []
  if (version.semanticStale) {
    issues.push({ code: 'semantic_document_stale', kind: 'document', id: version.node.id, name: version.semantic.documentTitle, message: '结构已变更，业务文档尚未同步更新' })
  }
  const canvas = ontology.businessModel?.canvas
  if (!canvas) return issues
  const base = baseSnapshotOf(ontology, version)
  const baseObjects = new Set(base.objectTypes.map((item) => item.id))
  const baseActions = new Set(base.actions.map((item) => item.id))
  const objectNames = new Set(canvas.objects.map((item) => item.display_name))
  const behaviorNames = new Set(canvas.behaviors.map((item) => item.display_name))
  for (const item of version.snapshot.objectTypes) {
    if (baseObjects.has(item.id) || objectNames.has(item.displayName)) continue
    issues.push({ code: 'semantic_business_missing', kind: 'objectType', id: item.id, name: item.displayName, message: `对象实体「${item.displayName}」在业务模型中没有对应的对象模型` })
  }
  for (const item of version.snapshot.actions) {
    if (baseActions.has(item.id) || behaviorNames.has(item.displayName)) continue
    issues.push({ code: 'semantic_business_missing', kind: 'action', id: item.id, name: item.displayName, message: `动作「${item.displayName}」在业务模型中没有对应的行为模型` })
  }
  return issues
}

export function semanticOverview(ontology: MockOntology, version: MockVersion, issues = semanticIssues(ontology, version)): SemanticOverview {
  const canvas = ontology.businessModel?.canvas
  const byCode: Record<string, number> = {}
  for (const issue of issues) byCode[issue.code] = (byCode[issue.code] ?? 0) + 1
  return {
    hasSemanticLayer: Boolean(version.semantic),
    documentTitle: version.semantic?.documentTitle ?? null,
    documentStale: version.semanticStale,
    canvasCounts: {
      objects: canvas?.objects.length ?? 0,
      actors: canvas?.actors.length ?? 0,
      behaviors: canvas?.behaviors.length ?? 0,
      events: canvas?.events.length ?? 0,
      rules: canvas?.rules.length ?? 0,
      scenarios: canvas?.scenarios.length ?? 0,
      processes: canvas?.processes.length ?? 0,
    },
    structureCounts: {
      objectTypes: version.snapshot.objectTypes.length,
      linkTypes: version.snapshot.linkTypes.length,
      actions: version.snapshot.actions.length,
      functions: version.snapshot.functions.length,
      sentinels: version.snapshot.sentinels.length,
    },
    consistency: { issueCount: issues.length, byCode },
  }
}

export function preflight(world: MockOntologyWorld, ontology: MockOntology, version: MockVersion, options: { ignoreBase?: boolean; ignoreEditable?: boolean } = {}): TrialPreflight {
  const check = (id: TrialPreflightCheck['id'], label: string, errors: ReleaseGateIssue[]): TrialPreflightCheck => ({
    id, label, status: errors.length ? 'fail' : 'pass', errors,
  })
  const editable = version.node.node_kind === 'draft' && version.node.lifecycle_status === 'editing'
  const baseOutdated = !options.ignoreBase && (version.node.base_release_id ?? null) !== (ontology.info.current_release_id ?? null)
  const semantic = semanticIssues(ontology, version).filter((item) => item.code === 'semantic_business_missing')
  const checks = [
    check('editable_draft', '可编辑草稿', editable || options.ignoreEditable ? [] : [{ code: 'version_not_editable', kind: 'version', id: version.node.id, name: version.node.version_number, message: '只有编辑中的草稿可以试跑' }]),
    check('single_flight', '没有进行中的试跑', []),
    check('base_up_to_date', '基线为当前发布', baseOutdated ? [{ code: 'draft_base_outdated', kind: 'version', id: version.node.id, name: version.node.version_number, message: '草稿基线不是当前发布版，请先基于最新发布版创建草稿' }] : []),
    check('structure', '结构引用完整', structureIssues(version.snapshot)),
    check('mapping_contract', '映射契约', mappingIssues(version.snapshot, world.datasets)),
    check('semantic_consistency', '业务语义一致', semantic.map((item) => ({ code: item.code, kind: item.kind, id: item.id, name: item.name, message: item.message, targetId: item.id, targetName: item.name }))),
  ]
  return { ok: checks.every((item) => item.status === 'pass'), versionId: version.node.id, revision: revisionOf(version), checks }
}

// ============================================================
// 哨兵求值
// ============================================================

const CANDIDATE_CAP = 500

export interface SentinelEvaluation {
  candidates: number
  capReached: boolean
  matches: Array<Record<string, string>>
}

/** 以主别名为起点，沿哨兵 links 展开其余别名，过滤后求判定条件。 */
export function evaluateSentinel(sentinel: Sentinel, instances: ObjectInstance[], links: LinkInstance[], now: Date): SentinelEvaluation {
  const byType = new Map<string, ObjectInstance[]>()
  for (const item of instances) {
    const list = byType.get(item.objectTypeId) ?? []
    list.push(item)
    byType.set(item.objectTypeId, list)
  }
  const byId = new Map(instances.map((item) => [item.id, item]))
  const values = (instance: ObjectInstance) => ({ ...instance.properties, ...instance.computed })
  const primaryAlias = sentinel.primaryAlias ?? sentinel.bindings[0]?.alias
  const primary = sentinel.bindings.find((item) => item.alias === primaryAlias)
  if (!primary) return { candidates: 0, capReached: false, matches: [] }
  let combos: Array<Record<string, string>> = (byType.get(primary.objectTypeId) ?? []).map((item) => ({ [primary.alias]: item.id }))
  const resolved = new Set([primary.alias])
  let progress = true
  while (progress) {
    progress = false
    for (const link of sentinel.links) {
      const forward = resolved.has(link.from) && !resolved.has(link.to)
      const backward = resolved.has(link.to) && !resolved.has(link.from)
      if (!forward && !backward) continue
      const next: Array<Record<string, string>> = []
      for (const combo of combos) {
        const anchor = combo[forward ? link.from : link.to]
        const neighbors = links
          .filter((item) => item.linkTypeId === link.linkTypeId && (forward ? item.sourceObjectId === anchor : item.targetObjectId === anchor))
          .map((item) => (forward ? item.targetObjectId : item.sourceObjectId))
        for (const neighbor of neighbors) next.push({ ...combo, [forward ? link.to : link.from]: neighbor })
      }
      combos = next.slice(0, CANDIDATE_CAP * 2)
      resolved.add(forward ? link.to : link.from)
      progress = true
    }
  }
  for (const binding of sentinel.bindings) {
    if (resolved.has(binding.alias)) continue
    const pool = (byType.get(binding.objectTypeId) ?? []).slice(0, 20)
    combos = combos.flatMap((combo) => pool.map((item) => ({ ...combo, [binding.alias]: item.id })))
  }
  const capReached = combos.length > CANDIDATE_CAP
  combos = combos.slice(0, CANDIDATE_CAP)
  const matches: Array<Record<string, string>> = []
  for (const combo of combos) {
    const scope: ExpressionScope = {}
    for (const [alias, id] of Object.entries(combo)) {
      const instance = byId.get(id)
      if (instance) scope[alias] = values(instance)
    }
    const passesFilters = sentinel.bindings.every((binding) => !binding.filter || evaluateExpression(binding.filter, scope, now) === true)
    if (!passesFilters) continue
    if (!sentinel.condition || evaluateExpression(sentinel.condition, scope, now) === true) matches.push(combo)
  }
  return { candidates: combos.length, capReached, matches }
}

// ============================================================
// 试跑
// ============================================================

function validateAction(action: OntologyAction, target: ObjectInstance | undefined, parameters: Record<string, unknown>): string[] {
  const errors: string[] = []
  for (const parameter of action.parameters) {
    if (parameter.required && (parameters[parameter.name] === undefined || parameters[parameter.name] === null || parameters[parameter.name] === '')) {
      errors.push(`参数「${parameter.displayName ?? parameter.name}」必填`)
    }
  }
  if (action.validationFunctionId) {
    const impl = FUNCTION_IMPLS[action.validationFunctionId]
    try {
      const result = impl?.({ object: target ? { ...target.properties, ...target.computed } : undefined, params: parameters }) as { valid?: boolean; errors?: string[] } | undefined
      if (result && result.valid === false) errors.push(...(result.errors ?? []))
    } catch (error) {
      errors.push((error as Error).message)
    }
  }
  return errors
}

export function impactHashOf(ontology: MockOntology, version: MockVersion): string {
  return `ih-${fingerprint({ base: ontology.info.current_release_id, snapshot: version.node.snapshot_hash, revision: version.node.revision })}`
}

let trialSeq = 0

export function buildTrialRun(world: MockOntologyWorld, ontology: MockOntology, version: MockVersion, at: string, options: { ignoreBase?: boolean } = {}): TrialRun {
  trialSeq += 1
  const key = ontologyKey(ontology.info.id)
  const now = new Date(at)
  const check = preflight(world, ontology, version, { ignoreBase: options.ignoreBase, ignoreEditable: true })
  const errors = check.checks.flatMap((item) => item.errors)
  const snapshot = version.snapshot
  const referenced = new Set<string>()
  for (const item of snapshot.mappings) if (item.curatedDatasetId) referenced.add(item.curatedDatasetId)
  for (const item of snapshot.linkMappings) for (const id of [item.srcDatasetId, item.tgtDatasetId, item.edgeDatasetId]) if (id) referenced.add(id)
  const datasetVersions = [...referenced].flatMap((id) => {
    const dataset = world.datasets.find((item) => item.id === id)
    if (!dataset) return []
    const usable = dataset.kind === 'curated' && dataset.status !== 'approved' ? dataset.versions[dataset.versions.length - 2] : dataset.versions[dataset.versions.length - 1]
    return usable ? [{ dataset_id: id, version_no: usable.version_no }] : []
  })
  const base: TrialRun = {
    id: `trial-${key}-${String(trialSeq).padStart(4, '0')}`,
    version_id: version.node.id,
    revision: version.node.revision,
    snapshot_hash: version.node.snapshot_hash,
    status: 'failed',
    base_release_id: ontology.info.current_release_id,
    dataset_versions: datasetVersions,
    result: { counts: { objects: 0, links: 0, facts: 0, datasets: datasetVersions.length }, errors, warnings: mappingWarnings(snapshot, world.datasets), sentinels: [], actionsExecuted: 0, sideEffects: 'blocked' },
    impact_hash: null,
    created_by: version.node.created_by,
    created_at: at,
    completed_at: at,
  }
  if (errors.length) return base

  const { instances, links } = projectSnapshot(snapshot, world.datasets, { now, seed: `${key}-trial-${version.node.id}`, since: at })
  const byId = new Map(instances.map((item) => [item.id, item]))
  const sentinels: TrialSentinelResult[] = snapshot.sentinels.map((sentinel) => {
    const activation = !sentinel.enabled ? 'disabled' : sentinel.muted ? 'muted' : 'active'
    if (activation === 'disabled') {
      return { id: sentinel.id, name: sentinel.displayName, activation, matched: 0, candidateCount: 0, candidateCapReached: false, parameterErrorCount: 0, errors: [], plannedActions: 0, plannedActionSamples: [], plannedActionsTruncated: false, sideEffects: 'blocked', skipped: true }
    }
    const evaluation = evaluateSentinel(sentinel, instances, links, now)
    const samples: TrialActionSample[] = []
    let parameterErrors = 0
    if (activation === 'active') {
      for (const match of evaluation.matches) {
        for (const actionId of sentinel.actionIds) {
          const action = snapshot.actions.find((item) => item.id === actionId)
          if (!action) continue
          const targetId = actionTargetId(sentinel, action, match)
          const target = targetId ? byId.get(targetId) : undefined
          const parameters = renderActionParameters(sentinel.actionParameters?.[action.id], match, (id) => byId.get(id))
          const validationErrors = validateAction(action, target, parameters)
          if (validationErrors.length) parameterErrors += 1
          if (samples.length < 5) {
            samples.push({
              actionId: action.id, actionName: action.displayName, edge: 'enter', targetInstanceId: targetId ?? null, match, parameters,
              status: validationErrors.length ? 'invalid' : 'planned',
              effects: actionEffects(action, target, parameters, snapshot).map((effect) => ({ ...effect, status: 'blocked' as const, committed: false as const })),
              validationErrors, errorMessage: null, sideEffects: 'blocked',
            })
          }
        }
      }
    }
    const planned = activation === 'active' ? evaluation.matches.length * sentinel.actionIds.length : 0
    return {
      id: sentinel.id, name: sentinel.displayName, activation, matched: evaluation.matches.length, candidateCount: evaluation.candidates,
      candidateCapReached: evaluation.capReached, parameterErrorCount: parameterErrors, errors: [], plannedActions: planned,
      plannedActionSamples: samples, plannedActionsTruncated: planned > samples.length, sideEffects: 'blocked', skipped: false,
    }
  })
  const propertyFacts = instances.reduce((sum, item) => sum + Object.keys(item.properties).length + Object.keys(item.computed).length, 0)
  return {
    ...base,
    status: 'passed',
    result: { ...base.result, counts: { objects: instances.length, links: links.length, facts: propertyFacts + instances.length + links.length, datasets: datasetVersions.length }, errors: [], sentinels },
    impact_hash: impactHashOf(ontology, version),
  }
}

/** store 初始化：按种子声明为版本补一次试跑记录（不改版本生命周期）。 */
export function seedTrialRuns(world: MockOntologyWorld): void {
  for (const ontology of world.ontologies) {
    for (const version of ontology.versions) {
      if (!version.seedTrialAt) continue
      const historical = version.node.lifecycle_status === 'superseded'
      version.node.latest_trial = buildTrialRun(world, ontology, version, version.seedTrialAt, { ignoreBase: historical })
      delete version.seedTrialAt
    }
  }
}

// ============================================================
// 影响分析
// ============================================================

type DiffKey = keyof MockSnapshot

const DIFF_KEYS: DiffKey[] = ['objectTypes', 'linkTypes', 'actions', 'functions', 'sentinels', 'mappings', 'linkMappings']

export function diffSnapshots(base: MockSnapshot, candidate: MockSnapshot) {
  let added = 0
  let modified = 0
  let deleted = 0
  for (const key of DIFF_KEYS) {
    const before = new Map<string, unknown>((base[key] as Array<{ id: string }>).map((item) => [item.id, item]))
    const after = new Map<string, unknown>((candidate[key] as Array<{ id: string }>).map((item) => [item.id, item]))
    for (const [id, item] of after) {
      if (!before.has(id)) added += 1
      else if (JSON.stringify(before.get(id)) !== JSON.stringify(item)) modified += 1
    }
    for (const id of before.keys()) if (!after.has(id)) deleted += 1
  }
  const breaking: Array<{ message: string }> = []
  const afterTypes = new Map(candidate.objectTypes.map((item) => [item.id, item]))
  for (const item of base.objectTypes) {
    const next = afterTypes.get(item.id)
    if (!next) {
      breaking.push({ message: `删除对象实体「${item.displayName}」，其实例与关联关系将在发布后失效` })
      continue
    }
    for (const property of item.properties) {
      const after = next.properties.find((candidateProperty) => candidateProperty.name === property.name)
      if (!after) breaking.push({ message: `删除属性「${item.displayName}.${property.displayName}」` })
      else if (after.type !== property.type) breaking.push({ message: `属性「${item.displayName}.${property.displayName}」类型由 ${property.type} 改为 ${after.type}` })
      else if (after.required && !property.required) breaking.push({ message: `属性「${item.displayName}.${property.displayName}」改为必填，存量空值将无法通过校验` })
    }
  }
  const afterLinks = new Set(candidate.linkTypes.map((item) => item.id))
  for (const item of base.linkTypes) if (!afterLinks.has(item.id)) breaking.push({ message: `删除关系「${item.displayName}」` })
  return { total: { added, modified, deleted }, breaking }
}

export function impactReport(world: MockOntologyWorld, ontology: MockOntology, version: MockVersion): ImpactReport {
  const current = ontology.versions.find((item) => item.node.id === ontology.info.current_release_id)
  const diff = diffSnapshots(current?.snapshot ?? EMPTY_SNAPSHOT, version.snapshot)
  const impactHash = impactHashOf(ontology, version)
  const baseOutdated = (version.node.base_release_id ?? null) !== (ontology.info.current_release_id ?? null)
  const deletedTypes = new Set((current?.snapshot.objectTypes ?? []).map((item) => item.id).filter((id) => !version.snapshot.objectTypes.some((item) => item.id === id)))
  const worldModelImpact = ontology.worldModelServices
    .map((service) => ({ serviceId: service.serviceId, name: service.name, status: service.status, missingObjectTypeIds: service.objectTypeIds.filter((id) => deletedTypes.has(id)) }))
    .filter((item) => item.missingObjectTypeIds.length > 0)

  const errors: ReleaseGateIssue[] = []
  const trial = version.node.latest_trial
  if (version.node.lifecycle_status !== 'trial_ready' || trial?.status !== 'passed') {
    errors.push({ code: 'trial_ready_required', kind: 'trialRun', id: trial?.id, message: trial?.status === 'failed' ? '最近一次隔离试跑未通过门禁，请修复后重新试跑' : '需要先完成一次通过的隔离试跑' })
  } else if (trial.impact_hash !== impactHash) {
    errors.push({ code: 'trial_stale', kind: 'trialRun', id: trial.id, message: '试跑之后草稿或发布基线已变化，请重新试跑' })
  }
  if (baseOutdated) {
    errors.push({ code: 'draft_base_outdated', kind: 'version', id: version.node.id, name: version.node.version_number, message: '草稿基线不是当前发布版，请基于最新发布版合并后重新试跑' })
  }
  errors.push(...structureIssues(version.snapshot), ...mappingIssues(version.snapshot, world.datasets))
  const conflicts = ontology.runtimeConflicts[version.node.id] ?? []
  for (const conflict of conflicts) {
    errors.push({
      code: 'runtime_state_conflict', kind: 'runtime', id: conflict.objectId ?? conflict.linkId, field: conflict.property,
      targetId: conflict.objectId ?? conflict.linkId, message: `运行态值「${String(conflict.current)}」与试跑候选值「${String(conflict.candidate)}」冲突`,
    })
  }
  const hasMappingIssue = errors.some((item) => MAPPING_ISSUE_CODES.has(item.code))
  const issues = semanticIssues(ontology, version)
  return {
    impactHash,
    baseOutdated,
    breakingCount: diff.breaking.length,
    breaking: diff.breaking,
    total: diff.total,
    semanticOverview: semanticOverview(ontology, version, issues),
    worldModelImpact,
    releaseReadiness: {
      ready: errors.length === 0,
      blockingCount: errors.length,
      errors,
      trialRunId: trial?.id ?? null,
      runtimeStateConflicts: {
        totalCount: conflicts.length,
        propertyConflictCount: conflicts.filter((item) => item.resourceKind === 'objectProperty').length,
        objectConflictCount: conflicts.filter((item) => item.resourceKind === 'object').length,
        linkConflictCount: conflicts.filter((item) => item.resourceKind === 'link').length,
        itemLimit: 50,
        truncated: false,
        items: conflicts,
      },
      repairStrategy: baseOutdated ? 'rebase' : hasMappingIssue && version.node.lifecycle_status === 'trial_ready' ? 'create_draft' : null,
      repairSourceVersionId: baseOutdated || hasMappingIssue ? version.node.id : null,
    },
  }
}

/** 发布后按新快照增量刷新运行投影：保留已有实例的出处与人工改动，补齐新属性与新类型。 */
export function reprojectRuntime(world: MockOntologyWorld, ontology: MockOntology, snapshot: MockSnapshot, now: Date): void {
  const key = ontologyKey(ontology.info.id)
  const projected = projectSnapshot(snapshot, world.datasets, { now, seed: `${key}-release-${now.getTime()}`, since: now.toISOString() })
  const typeIds = new Set(snapshot.objectTypes.map((item) => item.id))
  const linkTypeIds = new Set(snapshot.linkTypes.map((item) => item.id))
  const existing = new Map(ontology.runtime.instances.map((item) => [`${item.objectTypeId}:${item.id}`, item]))
  const instances: ObjectInstance[] = []
  for (const item of projected.instances) {
    const old = existing.get(`${item.objectTypeId}:${item.id}`)
    if (!old) {
      instances.push(item)
      continue
    }
    for (const [name, value] of Object.entries(item.properties)) if (!(name in old.properties)) old.properties[name] = value
    const objectType = snapshot.objectTypes.find((type) => type.id === old.objectTypeId)
    if (objectType) old.computed = computeDerived(objectType, old.properties)
    instances.push(old)
  }
  for (const old of ontology.runtime.instances) {
    if (typeIds.has(old.objectTypeId) && !instances.includes(old)) instances.push(old)
  }
  const keptLinks = ontology.runtime.links.filter((item) => linkTypeIds.has(item.linkTypeId))
  const linkKeys = new Set(keptLinks.map((item) => `${item.linkTypeId}:${item.sourceObjectId}:${item.targetObjectId}`))
  const newLinks = projected.links.filter((item) => !linkKeys.has(`${item.linkTypeId}:${item.sourceObjectId}:${item.targetObjectId}`))
  ontology.runtime.instances = instances
  ontology.runtime.links = [...keptLinks, ...newLinks]
}

// ============================================================
// 运行统计与总览
// ============================================================

export function dailyRuntime(ontology: MockOntology, dates: string[]): RuntimeDay[] {
  const buckets = new Map<string, RuntimeDay>(dates.map((date) => [date, { date, firings: { fired: 0, error: 0 }, actionRuns: { success: 0, failed: 0 } }]))
  for (const firing of ontology.runtime.firings) {
    const bucket = buckets.get(utcDate(firing.createdAt))
    if (!bucket) continue
    if (firing.status === 'fired' || firing.status === 'pending') bucket.firings.fired += 1
    else if (firing.status === 'error') bucket.firings.error += 1
  }
  for (const log of ontology.runtime.logs) {
    const bucket = buckets.get(utcDate(log.executedAt))
    if (!bucket) continue
    if (log.status === 'success') bucket.actionRuns.success += 1
    else if (log.status === 'failed') bucket.actionRuns.failed += 1
  }
  return dates.map((date) => buckets.get(date)!)
}

export function lastDays(now: Date, days: number): string[] {
  const end = utcDate(now)
  const start = utcDate(new Date(now.getTime() - (days - 1) * 86400000))
  return utcDateRange(start, end)
}

const PROMOTE_MIN = 10
const PROMOTE_RATE = 0.9

export function autonomyStats(ontology: MockOntology, release: MockVersion): AutonomyActionStat[] {
  return release.snapshot.actions.map((action) => {
    const bound = release.snapshot.sentinels.filter((item) => item.actionIds.includes(action.id))
    const sentinels = bound.map((item) => ({ id: item.id, name: item.displayName, muted: item.muted, enabled: item.enabled }))
    const activeBound = bound.filter((item) => item.enabled)
    const shadow = activeBound.length > 0 && activeBound.every((item) => item.muted)
    const level = shadow ? 'L0' : action.requiresApproval ? 'L1' : 'L2'
    const logs = ontology.runtime.logs.filter((item) => item.actionId === action.id)
    const decisions = logs.filter((item) => item.status === 'approved' || item.status === 'rejected')
    const approved = decisions.filter((item) => item.status === 'approved').length
    const recent = [...decisions].sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt))).slice(0, 20)
    const recentApproved = recent.filter((item) => item.status === 'approved').length
    const recentRate = recent.length ? recentApproved / recent.length : null
    const autoRuns = logs.filter((item) => (item.status === 'success' || item.status === 'failed') && !item.relatedLogId)
    const autoFailed = autoRuns.filter((item) => item.status === 'failed').length
    let recommendation: AutonomyActionStat['recommendation'] = null
    let reason: string | null = null
    if (level === 'L0') {
      recommendation = 'observe'
      reason = '绑定的哨兵全部处于影子状态，先观察命中是否符合预期'
    } else if (level === 'L1' && recent.length >= PROMOTE_MIN && (recentRate ?? 0) >= PROMOTE_RATE) {
      recommendation = 'promote'
      reason = `近 ${recent.length} 次人工决策批准率 ${Math.round((recentRate ?? 0) * 100)}%，可考虑改为自动执行`
    } else if (level === 'L1') {
      recommendation = 'observe'
      reason = `近 ${recent.length} 次批准率 ${recentRate === null ? '—' : `${Math.round(recentRate * 100)}%`}，未达到晋升条件`
    } else if (autoRuns.length >= 10 && autoFailed / autoRuns.length > 0.2) {
      recommendation = 'demote'
      reason = `自动执行失败率 ${Math.round((autoFailed / autoRuns.length) * 100)}%，建议改回人审`
    }
    return {
      actionId: action.id,
      actionName: action.displayName,
      requiresApproval: action.requiresApproval,
      level,
      shadow,
      sentinels,
      decisions: {
        approved,
        rejected: decisions.length - approved,
        total: decisions.length,
        approvalRate: decisions.length ? approved / decisions.length : null,
        recentCount: recent.length,
        recentApprovalRate: recentRate,
      },
      autoRuns: { total: autoRuns.length, failed: autoFailed },
      pending: logs.filter((item) => item.status === 'pending').length,
      recommendation,
      recommendationReason: reason,
      thresholds: { promoteMinDecisions: PROMOTE_MIN, promoteRate: PROMOTE_RATE },
    }
  })
}

function datasetMap(world: MockOntologyWorld) {
  return new Map(world.datasets.map((item) => [item.id, item]))
}

export function buildOverview(world: MockOntologyWorld, ontology: MockOntology, release: MockVersion, now: Date): OntologyOverview {
  const snapshot = release.snapshot
  const runtime = ontology.runtime
  const bySource: Record<string, number> = {}
  const byType: Record<string, number> = {}
  for (const item of runtime.instances) {
    bySource[item.source] = (bySource[item.source] ?? 0) + 1
    byType[item.objectTypeId] = (byType[item.objectTypeId] ?? 0) + 1
  }
  const modes = snapshot.mappings.map((item) => mappingBindingMode(item, snapshot.objectTypes))
  const autoApply = snapshot.mappings.filter((item) => item.fieldMapping.__auto_apply_on_review__ === true || item.fieldMapping.__auto_apply_on_version__ === true).length
  const daily7d = dailyRuntime(ontology, lastDays(now, 7))
  const decisions = runtime.logs.filter((item) => item.status === 'approved' || item.status === 'rejected')
  const recent = [...decisions].sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt))).slice(0, 20)
  const pending = runtime.logs.filter((item) => item.status === 'pending').length
  const byKind: Record<string, number> = {}
  for (const fact of runtime.facts) byKind[fact.kind] = (byKind[fact.kind] ?? 0) + 1
  const fired = daily7d.reduce((sum, day) => sum + day.firings.fired, 0)
  const errored = daily7d.reduce((sum, day) => sum + day.firings.error, 0)
  const success = daily7d.reduce((sum, day) => sum + day.actionRuns.success, 0)
  const failed = daily7d.reduce((sum, day) => sum + day.actionRuns.failed, 0)

  const health: OverviewHealthItem[] = []
  if (pending) health.push({ level: 'action', message: `${pending} 条动作等待审批`, hint: '到治理页批准或拒绝，决策会写入事实流', target: 'governance' })
  const datasets = datasetMap(world)
  const reviewBlocked = snapshot.mappings.filter((item) => {
    const dataset = item.curatedDatasetId ? datasets.get(item.curatedDatasetId) : undefined
    return dataset?.kind === 'curated' && dataset.status !== 'approved'
  })
  if (reviewBlocked.length) health.push({ level: 'warn', message: `${reviewBlocked.length} 个映射引用的数据集待审核或已驳回`, hint: '审核通过前不能预览或重新灌入，实例停留在上一个已批准版本', target: 'data-mapping' })
  const incomplete = incompleteMappings(snapshot)
  if (incomplete.length) health.push({ level: 'warn', message: `${incomplete.length} 个对象映射字段待补齐`, hint: '缺少数据列的属性在实例中为空', target: 'data-mapping' })
  const unmappedLinks = snapshot.linkTypes.filter((item) => !snapshot.linkMappings.some((mapping) => mapping.linkTypeId === item.id))
  if (unmappedLinks.length) health.push({ level: 'warn', message: `${unmappedLinks.length} 个关系未配置映射：${unmappedLinks.map((item) => item.displayName).join('、')}`, hint: '未配置映射的关系不会产生关系实例', target: 'data-mapping' })
  const autoCreate = modes.filter((item) => item === 'auto_create').length
  if (autoCreate) health.push({ level: 'warn', message: `${autoCreate} 条映射未绑定对象实体（将由数据自建类型）`, hint: '建议在映射维护里显式绑定，防止产生平行类型', target: 'data-mapping' })
  if (runtime.legacyInstances.length) health.push({ level: 'warn', message: `${runtime.legacyInstances.length} 条历史实例未归属当前发布`, hint: '在实例数据页执行「归属到当前发布」', target: 'data' })
  if (errored) health.push({ level: 'warn', message: `近 7 天有 ${errored} 次哨兵评估出错`, hint: '查看运行历史的哨兵触发记录，多为条件表达式写错', target: 'governance' })
  const enabledSentinels = snapshot.sentinels.filter((item) => item.enabled)
  if (enabledSentinels.length && enabledSentinels.every((item) => item.muted)) health.push({ level: 'warn', message: '所有哨兵都处于影子（静默）状态', hint: '确认规律无误后解除静默让治理真正生效', target: 'governance' })
  if (!snapshot.sentinels.length) health.push({ level: 'info', message: '已有数据但还没有哨兵', hint: '在图谱编辑器建哨兵，让平台替你盯住状态变化', target: 'design' })
  if (!runtime.instances.length) health.push({ level: 'info', message: '模型已就绪但还没有实例数据', hint: '到「数据映射」把数据灌进来', target: 'data-mapping' })

  return {
    release: { id: release.node.id, version: release.node.version_number, publishedAt: release.node.published_at },
    model: {
      objectTypes: snapshot.objectTypes.length,
      linkTypes: snapshot.linkTypes.length,
      actions: snapshot.actions.length,
      actionsRequiringApproval: snapshot.actions.filter((item) => item.requiresApproval).length,
      functions: snapshot.functions.length,
      sentinels: { total: snapshot.sentinels.length, enabled: enabledSentinels.length, muted: snapshot.sentinels.filter((item) => item.muted).length },
    },
    data: {
      instances: runtime.instances.length,
      instancesBySource: bySource,
      linkInstances: runtime.links.length,
      mappings: {
        total: snapshot.mappings.length,
        bound: modes.filter((item) => item === 'bound').length,
        nameMatch: modes.filter((item) => item === 'name_match').length,
        autoCreate,
        autoApply,
      },
      topTypes: snapshot.objectTypes
        .map((item) => ({ id: item.id, name: item.displayName, count: byType[item.id] ?? 0 }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
    },
    runtime: {
      pendingApprovals: pending,
      decisions: {
        total: decisions.length,
        approved: decisions.filter((item) => item.status === 'approved').length,
        rejected: decisions.filter((item) => item.status === 'rejected').length,
        recentApprovalRate: recent.length ? recent.filter((item) => item.status === 'approved').length / recent.length : null,
      },
      firings7d: { total: fired + errored, fired, error: errored },
      actionRuns7d: { total: success + failed, success, failed },
      daily7d,
    },
    facts: { total: runtime.facts.length, byKind },
    health,
  }
}

// ============================================================
// 动作执行（真实写入运行态）
// ============================================================

export function objectTypeOf(snapshot: MockSnapshot, objectTypeId: string): ObjectType | undefined {
  return snapshot.objectTypes.find((item) => item.id === objectTypeId)
}

export function labelOf(ontology: MockOntology, snapshot: MockSnapshot, instanceId: string | undefined | null): string | null {
  if (!instanceId) return null
  const instance = ontology.runtime.instances.find((item) => item.id === instanceId)
  if (!instance) return instanceId
  return instanceLabel(objectTypeOf(snapshot, instance.objectTypeId), instance)
}

let factSeq = 0

/** 把动作的 update_property 效果写入目标实例，并记录属性事实与派生重算事实。 */
export function applyActionEffects(
  ontology: MockOntology,
  snapshot: MockSnapshot,
  log: ActionExecutionLog,
  actor: string,
  at: string,
): void {
  const target = log.objectInstanceId ? ontology.runtime.instances.find((item) => item.id === log.objectInstanceId) : undefined
  if (!target) return
  const key = ontologyKey(ontology.info.id)
  const facts: InstanceFact[] = []
  for (const effect of log.effects ?? []) {
    if (effect.type !== 'update_property' || !effect.property) continue
    target.properties[effect.property] = effect.newValue
    factSeq += 1
    facts.push({ id: `fact-${key}-live-${String(factSeq).padStart(5, '0')}`, instanceId: target.id, propertyName: effect.property, value: effect.newValue, present: true, kind: 'property', source: `action://${log.actionId}`, actorId: actor, causedBy: log.id, recordedAt: at })
  }
  if (!facts.length) return
  target.updatedAt = at
  const objectType = objectTypeOf(snapshot, target.objectTypeId)
  if (objectType) {
    target.computed = computeDerived(objectType, target.properties)
    for (const property of objectType.properties.filter((item) => item.source === 'computed' && item.functionId)) {
      factSeq += 1
      facts.push({ id: `fact-${key}-live-${String(factSeq).padStart(5, '0')}`, instanceId: target.id, propertyName: property.name, value: target.computed[property.name] ?? null, present: true, kind: 'derived', source: `fn:${property.functionId}`, derivedFrom: facts.map((item) => item.id), recordedAt: at })
    }
  }
  ontology.runtime.facts.unshift(...facts.reverse())
}

export function recordFact(ontology: MockOntology, fact: Omit<InstanceFact, 'id'>): InstanceFact {
  factSeq += 1
  const stored = { id: `fact-${ontologyKey(ontology.info.id)}-live-${String(factSeq).padStart(5, '0')}`, ...fact }
  ontology.runtime.facts.unshift(stored)
  return stored
}

export function validateActionRun(action: OntologyAction, target: ObjectInstance | undefined, parameters: Record<string, unknown>): string[] {
  return validateAction(action, target, parameters)
}

export { actionEffects }
