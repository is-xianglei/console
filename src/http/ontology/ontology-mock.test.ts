import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { isHiddenMappingKey, resolveMappingTarget } from '@/constants/ontology/runtime'
import type { MockSnapshot } from '@/constants/ontology'
import { getDatasetSchema, listCurated, listPipelines, previewDataset } from './datasets'
import { runAction, testFunction } from './editor'
import { decide, listExecutionLogs, listPendingActions, listRecentFacts, listSentinelFirings } from './governance'
import { getCatalog, listObjects } from './instances'
import { saveMappings } from './mapping'
import { resetOntologyMockStore, setOntologyMockDelay, store } from './mock-store'
import { findPaths, getGraph, getOverview as getNetworkOverview } from './network'
import { create, get, list } from './ontologies'
import { getOverview, getRuntimeSummary } from './overview'
import { createDraft, getImpact, getVersionTree, promote, runTrial } from './versions'
import { getCurrentReleaseWorkspace, getVersionWorkspace, saveVersionWorkspace } from './workspace'

beforeAll(() => {
  setOntologyMockDelay(0)
})

beforeEach(() => {
  resetOntologyMockStore()
})

function expectSnapshotIntegrity(snapshot: MockSnapshot, label: string) {
  const datasets = new Map(store().datasets.map((item) => [item.id, item]))
  const objectIds = new Set(snapshot.objectTypes.map((item) => item.id))
  const linkIds = new Set(snapshot.linkTypes.map((item) => item.id))
  const actionIds = new Set(snapshot.actions.map((item) => item.id))
  const functionIds = new Set(snapshot.functions.map((item) => item.id))
  for (const item of snapshot.objectTypes) {
    expect(item.properties.map((property) => property.name), `${label} ${item.id} 主键`).toContain(item.primaryKey)
    for (const property of item.properties.filter((prop) => prop.source === 'computed')) {
      expect(functionIds.has(property.functionId!), `${label} ${item.id}.${property.name} 计算函数`).toBe(true)
    }
  }
  for (const item of snapshot.linkTypes) {
    expect(objectIds.has(item.sourceObjectTypeId) && objectIds.has(item.targetObjectTypeId), `${label} ${item.id} 端点`).toBe(true)
  }
  for (const item of snapshot.actions) {
    expect(objectIds.has(item.objectTypeId), `${label} ${item.id} 对象类型`).toBe(true)
    if (item.validationFunctionId) expect(functionIds.has(item.validationFunctionId), `${label} ${item.id} 校验函数`).toBe(true)
    for (const rule of item.rules) {
      const config = rule.config
      if (config.type === 'create_link' || config.type === 'delete_link') expect(linkIds.has(config.linkTypeId), `${label} ${rule.id}`).toBe(true)
      if (config.type === 'create_object') expect(objectIds.has(config.targetObjectTypeId), `${label} ${rule.id}`).toBe(true)
    }
  }
  for (const item of snapshot.functions) {
    if (item.targetObjectTypeId) expect(objectIds.has(item.targetObjectTypeId), `${label} ${item.id}`).toBe(true)
    if (item.targetActionId) expect(actionIds.has(item.targetActionId), `${label} ${item.id}`).toBe(true)
  }
  for (const item of snapshot.sentinels) {
    const aliases = new Set(item.bindings.map((binding) => binding.alias))
    for (const binding of item.bindings) expect(objectIds.has(binding.objectTypeId), `${label} ${item.id} 绑定`).toBe(true)
    for (const link of item.links) {
      expect(linkIds.has(link.linkTypeId), `${label} ${item.id} 连接`).toBe(true)
      expect(aliases.has(link.from) && aliases.has(link.to), `${label} ${item.id} 别名`).toBe(true)
    }
    for (const actionId of item.actionIds) expect(actionIds.has(actionId), `${label} ${item.id} 动作`).toBe(true)
    for (const actionId of Object.keys(item.actionParameters ?? {})) expect(item.actionIds, `${label} ${item.id} 参数绑定`).toContain(actionId)
    expect(item.status).toBe(!item.enabled ? 'disabled' : item.muted ? 'shadow' : 'online')
  }
  for (const mapping of snapshot.mappings) {
    const dataset = datasets.get(mapping.curatedDatasetId ?? '')
    expect(dataset, `${label} ${mapping.id} 数据集`).toBeDefined()
    const columns = new Set(dataset!.columns.map((column) => column.name))
    expect(columns.has(String(mapping.fieldMapping.__primary_key__)), `${label} ${mapping.id} 主键列`).toBe(true)
    const target = resolveMappingTarget(mapping, snapshot.objectTypes)
    if (mapping.targetObjectTypeId) expect(target, `${label} ${mapping.id} 目标`).not.toBeNull()
    for (const [property, column] of Object.entries(mapping.fieldMapping)) {
      if (isHiddenMappingKey(property)) continue
      expect(columns.has(String(column)), `${label} ${mapping.id} 列 ${String(column)}`).toBe(true)
      if (target) expect(target.properties.map((prop) => prop.name), `${label} ${mapping.id} 属性`).toContain(property)
    }
    const applied = mapping.fieldMapping.__applied_dataset_version_id__
    if (typeof applied === 'string') expect(dataset!.versions.map((version) => version.id)).toContain(applied)
  }
  for (const linkMapping of snapshot.linkMappings) {
    expect(linkIds.has(linkMapping.linkTypeId!), `${label} ${linkMapping.id} 关系`).toBe(true)
    const columnsOf = (id: string | null) => new Set(datasets.get(id ?? '')?.columns.map((column) => column.name) ?? [])
    for (const id of [linkMapping.srcDatasetId, linkMapping.tgtDatasetId, linkMapping.edgeDatasetId]) {
      if (id) expect(datasets.has(id), `${label} ${linkMapping.id} 数据集 ${id}`).toBe(true)
    }
    const srcColumns = columnsOf(linkMapping.edgeDatasetId ?? linkMapping.srcDatasetId)
    const tgtColumns = columnsOf(linkMapping.edgeDatasetId ?? linkMapping.tgtDatasetId)
    expect(srcColumns.has(linkMapping.srcKey), `${label} ${linkMapping.id} srcKey`).toBe(true)
    expect(tgtColumns.has(linkMapping.tgtKey), `${label} ${linkMapping.id} tgtKey`).toBe(true)
  }
}

describe('本体模拟数据：引用完整性', () => {
  it('每个版本快照内部引用都能对上，数据集与列真实存在', () => {
    for (const ontology of store().ontologies) {
      for (const version of ontology.versions) expectSnapshotIntegrity(version.snapshot, version.node.id)
    }
  })

  it('版本树的父子、基线、晋级来源与当前发布指针一致', () => {
    for (const ontology of store().ontologies) {
      const ids = new Set(ontology.versions.map((item) => item.node.id))
      for (const { node } of ontology.versions) {
        for (const ref of [node.parent_version_id, node.base_release_id, node.promoted_from_id]) {
          if (ref) expect(ids.has(ref), `${node.id} → ${ref}`).toBe(true)
        }
        if (node.latest_trial) expect(node.latest_trial.version_id).toBe(node.id)
      }
      const currentId = ontology.info.current_release_id
      if (currentId) {
        const current = ontology.versions.find((item) => item.node.id === currentId)!
        expect(current.node.node_kind).toBe('release')
        expect(current.node.lifecycle_status).toBe('released')
        expect(ontology.info.current_release_version).toBe(current.node.version_number)
        expect(ontology.versions.filter((item) => item.node.lifecycle_status === 'released')).toHaveLength(1)
      }
    }
  })

  it('运行态实例、关系、日志、触发与事实都引用当前发布里存在的对象', () => {
    for (const ontology of store().ontologies) {
      const release = ontology.versions.find((item) => item.node.id === ontology.info.current_release_id)
      if (!release) {
        expect(ontology.runtime.instances).toHaveLength(0)
        continue
      }
      const snapshot = release.snapshot
      const typeIds = new Set(snapshot.objectTypes.map((item) => item.id))
      const instances = new Map(ontology.runtime.instances.map((item) => [item.id, item]))
      expect(instances.size, `${ontology.info.id} 实例 ID 唯一`).toBe(ontology.runtime.instances.length)
      for (const item of ontology.runtime.instances) expect(typeIds.has(item.objectTypeId), item.id).toBe(true)
      for (const link of ontology.runtime.links) {
        const linkType = snapshot.linkTypes.find((item) => item.id === link.linkTypeId)
        expect(linkType, link.id).toBeDefined()
        expect(instances.get(link.sourceObjectId)?.objectTypeId, link.id).toBe(linkType!.sourceObjectTypeId)
        expect(instances.get(link.targetObjectId)?.objectTypeId, link.id).toBe(linkType!.targetObjectTypeId)
      }
      const allActions = new Set(ontology.versions.flatMap((version) => version.snapshot.actions.map((item) => item.id)))
      const allSentinels = new Set(ontology.versions.flatMap((version) => version.snapshot.sentinels.map((item) => item.id)))
      const logIds = new Set(ontology.runtime.logs.map((item) => item.id))
      const releaseIds = new Set(ontology.versions.map((item) => item.node.id))
      for (const log of ontology.runtime.logs) {
        expect(allActions.has(log.actionId), log.id).toBe(true)
        if (log.objectInstanceId) expect(instances.has(log.objectInstanceId), log.id).toBe(true)
        if (log.relatedLogId) expect(logIds.has(log.relatedLogId), log.id).toBe(true)
        if (log.ontologyReleaseId) expect(releaseIds.has(log.ontologyReleaseId), log.id).toBe(true)
      }
      for (const firing of ontology.runtime.firings) {
        expect(allSentinels.has(firing.sentinelId), firing.id).toBe(true)
        for (const match of firing.matches) for (const id of Object.values(match)) expect(instances.has(id), firing.id).toBe(true)
        for (const result of firing.actionResults) if (result.logId) expect(logIds.has(result.logId), firing.id).toBe(true)
      }
      for (const fact of ontology.runtime.facts) {
        if (fact.instanceId.startsWith('sentinel:')) expect(allSentinels.has(fact.instanceId.slice('sentinel:'.length))).toBe(true)
        else expect(instances.has(fact.instanceId), fact.id).toBe(true)
      }
      for (const item of ontology.runtime.dynamicSentinels) {
        expect(releaseIds.has(item.boundReleaseId)).toBe(true)
        for (const binding of item.bindings) expect(typeIds.has(binding.objectTypeId)).toBe(true)
      }
    }
  })

  it('数据集、流水线与映射互相引用一致', async () => {
    const curated = await listCurated()
    const pipelines = await listPipelines()
    const pipelineIds = new Set(pipelines.map((item) => item.id))
    const datasetIds = new Set(store().datasets.map((item) => item.id))
    for (const item of curated) if (item.producer_pipeline_id) expect(pipelineIds.has(item.producer_pipeline_id), item.id).toBe(true)
    for (const pipeline of pipelines) for (const id of pipeline.target_curated_ids ?? []) expect(datasetIds.has(id), pipeline.id).toBe(true)
    expect(new Set(curated.map((item) => item.status))).toEqual(new Set(['approved', 'pending_review', 'rejected']))
    const schema = await getDatasetSchema('ds-curated-device-ledger')
    expect(schema.columns.find((item) => item.name === 'device_code')?.is_primary_key).toBe(true)
    await expect(previewDataset('ds-curated-alarm-events')).rejects.toMatchObject({ code: 'dataset_review_pending', status: 409 })
  })

  it('网络图节点来自各本体工作区，边两端都在图中，同名对象类型可桥接', async () => {
    const sections = await getNetworkOverview()
    expect(sections.map((item) => item.id)).toEqual(['ont-equipment', 'ont-quality', 'ont-energy', 'ont-scheduling'])
    expect(sections.find((item) => item.id === 'ont-scheduling')).toMatchObject({ published: false, releaseId: null, instanceCount: 0 })
    const graph = await getGraph({ ontology_ids: sections.map((item) => item.id), level: 2, limit_per_type: 5 })
    const nodeIds = new Set(graph.nodes.map((item) => item.id))
    for (const edge of graph.edges) expect(nodeIds.has(edge.source) && nodeIds.has(edge.target), edge.id).toBe(true)
    for (const node of graph.nodes.filter((item) => item.kind === 'object_type')) {
      const workspace = node.ontologyId === 'ont-scheduling'
        ? await getVersionWorkspace(node.ontologyId, 'ver-scheduling-v0')
        : await getCurrentReleaseWorkspace(node.ontologyId)
      expect(workspace.objectTypes.map((item) => item.id)).toContain(node.entityId)
    }
    const bridgeLabels = graph.bridges.groups.map((item) => item.label)
    expect(bridgeLabels).toEqual(expect.arrayContaining(['设备', '产线', '班组']))
    for (const group of graph.bridges.groups) expect(new Set(group.members.map((item) => item.ontologyId)).size).toBeGreaterThan(1)
    const paths = await findPaths('ont-equipment', { sourceInstanceId: 'L01', targetInstanceId: 'SN-L01-01-T' })
    expect(paths.found).toBe(true)
    for (const path of paths.paths) expect(path.nodeIds[0]).toBe('ont-equipment:instance:L01')
  })
})

describe('本体模拟接口：错误与空态', () => {
  it('未发布的本体在运行态接口上抛 current_release_missing', async () => {
    const id = 'ont-scheduling'
    const calls = [
      getOverview(id),
      getCatalog(id),
      listObjects(id, { object_type_id: 'ot-scheduling-order' }),
      listPendingActions(id),
      listRecentFacts(id),
      getCurrentReleaseWorkspace(id),
    ]
    for (const call of calls) await expect(call).rejects.toMatchObject({ name: 'ApiError', code: 'current_release_missing', status: 409 })
    const tree = await getVersionTree(id)
    expect(tree.current_release_id).toBeNull()
    expect(tree.versions[0].latest_trial?.status).toBe('failed')
  })

  it('过期 revision 保存草稿返回 409，只读版本返回 403，成功保存后 revision +1', async () => {
    const id = 'ont-equipment'
    const draft = await getVersionWorkspace(id, 'ver-equipment-v3-1')
    expect(draft.editable).toBe(true)
    const payload = { objectTypes: draft.objectTypes, linkTypes: draft.linkTypes, actions: draft.actions, functions: draft.functions }
    await expect(saveVersionWorkspace(id, 'ver-equipment-v3-1', { ...payload, baseRevision: '0:stale' }))
      .rejects.toMatchObject({ code: 'conflict', status: 409, details: { currentRevision: draft.revision } })
    const saved = await saveVersionWorkspace(id, 'ver-equipment-v3-1', { ...payload, baseRevision: draft.revision })
    expect(Number(saved.revision.split(':')[0])).toBe(Number(draft.revision.split(':')[0]) + 1)
    await expect(saveMappings(id, 'ver-equipment-v3-1', { baseRevision: draft.revision, mappings: draft.mappings, linkMappings: draft.linkMappings }))
      .rejects.toMatchObject({ code: 'conflict', status: 409 })
    const trial = await getVersionWorkspace(id, 'ver-equipment-v3-2')
    await expect(saveVersionWorkspace(id, 'ver-equipment-v3-2', { ...payload, baseRevision: trial.revision }))
      .rejects.toMatchObject({ code: 'version_not_editable', status: 403 })
  })

  it('运行汇总时间窗超过 92 天返回 422', async () => {
    await expect(getRuntimeSummary('ont-equipment', '2026-01-01', '2026-06-30')).rejects.toMatchObject({ code: 'validation_failed', status: 422 })
    const summary = await getRuntimeSummary('ont-equipment', '2026-11-01', '2026-11-30')
    expect(summary.days).toHaveLength(30)
  })
})

describe('本体模拟接口：写操作在读取里反映', () => {
  it('promote 后版本树与本体详情同步，旧发布与草稿都变为 superseded', async () => {
    const id = 'ont-equipment'
    const impact = await getImpact(id, 'ver-equipment-v3-2')
    expect(impact.releaseReadiness.ready).toBe(true)
    expect(impact.total).toMatchObject({ added: 1, deleted: 0 })
    const tree = await getVersionTree(id)
    const trialId = tree.versions.find((item) => item.id === 'ver-equipment-v3-2')!.latest_trial!.id
    await expect(promote(id, 'ver-equipment-v3-2', { trialRunId: trialId, impactHash: 'ih-wrong' })).rejects.toMatchObject({ code: 'impact_hash_mismatch' })
    const release = await promote(id, 'ver-equipment-v3-2', { trialRunId: trialId, impactHash: impact.impactHash, versionLabel: '告警升级' })
    expect(release).toMatchObject({ id: 'ver-equipment-v4', version_number: 'v4', node_kind: 'release', lifecycle_status: 'released', promoted_from_id: 'ver-equipment-v3-2', parent_version_id: 'ver-equipment-v3' })

    const after = await getVersionTree(id)
    expect(after.current_release_id).toBe('ver-equipment-v4')
    expect(after.current_release_version).toBe('v4')
    const status = Object.fromEntries(after.versions.map((item) => [item.id, item.lifecycle_status]))
    expect(status['ver-equipment-v3']).toBe('superseded')
    expect(status['ver-equipment-v3-2']).toBe('superseded')
    expect(await get(id)).toMatchObject({ version: 'v4', current_release_id: 'ver-equipment-v4', current_release_version: 'v4', status: 'published', action_count: 6 })
    const workspace = await getCurrentReleaseWorkspace(id)
    expect(workspace).toMatchObject({ versionId: 'ver-equipment-v4', isCurrentRelease: true, workspaceMode: 'release' })
    expect((await getOverview(id)).release.version).toBe('v4')
    expect((await getImpact(id, 'ver-equipment-v3-1')).baseOutdated).toBe(true)
    const parts = await listObjects(id, { object_type_id: 'ot-equipment-spare-part', page_size: 1 })
    expect(parts.items[0].properties).toHaveProperty('lead_time_days')
  })

  it('decide 后待审批减少，批准生成执行日志与决策事实，重复裁决 409', async () => {
    const id = 'ont-equipment'
    const pending = await listPendingActions(id)
    expect(pending).toHaveLength(2)
    expect(pending.every((item) => item.objectInstanceLabel && item.objectTypeName)).toBe(true)
    const target = pending.find((item) => item.actionId === 'act-equipment-stop-device')!
    const result = await decide(id, target.id, { decision: 'approved', reason: '现场已确认', releaseId: 'ver-equipment-v3' })
    expect(result.pendingLog.status).toBe('approved')
    expect(result.executionLog).toMatchObject({ status: 'success', relatedLogId: target.id })
    expect(await listPendingActions(id)).toHaveLength(1)
    expect((await getOverview(id)).runtime.pendingApprovals).toBe(1)
    const logs = await listExecutionLogs(id)
    expect(logs.some((item) => item.id === result.executionLog!.id)).toBe(true)
    const facts = await listRecentFacts(id, { kind: 'decision', limit: 5 })
    expect(facts[0].id).toBe(result.decisionFactId)
    const device = await listObjects(id, { object_type_id: 'ot-equipment-device', keyword: target.objectInstanceId })
    expect(device.items[0].properties.status).toBe('停机')
    await expect(decide(id, target.id, { decision: 'rejected' })).rejects.toMatchObject({ code: 'decision_already_made', status: 409 })
    const other = pending.find((item) => item.id !== target.id)!
    await expect(decide(id, other.id, { decision: 'rejected', releaseId: 'ver-equipment-v2' })).rejects.toMatchObject({ code: 'release_context_changed' })
  })

  it('新建本体出现在列表；新草稿试跑通过后变为 trial_ready；需审批动作进入待审批', async () => {
    const created = await create({ name: '仓储物流本体', domain: '制造', description: '库位与搬运' })
    expect((await list({ name: '仓储' })).items.map((item) => item.id)).toContain(created.id)
    expect((await getVersionTree(created.id)).versions[0]).toMatchObject({ version_number: 'v0', node_kind: 'draft' })

    const draft = await createDraft('ont-equipment', 'ver-equipment-v3', { versionLabel: '试验', description: '验证试跑' })
    expect(draft.version_number).toBe('v3.3')
    const run = await runTrial('ont-equipment', draft.id)
    expect(run.status).toBe('passed')
    expect(run.result.actionsExecuted).toBe(0)
    expect((await getVersionTree('ont-equipment')).versions.find((item) => item.id === draft.id)?.lifecycle_status).toBe('trial_ready')
    const failed = await runTrial('ont-equipment', 'ver-equipment-v3-1')
    expect(failed.status).toBe('failed')
    expect(failed.result.errors.map((item) => item.code)).toContain('object_type_mapping_required')

    const part = (await listObjects('ont-equipment', { object_type_id: 'ot-equipment-spare-part', page_size: 1 })).items[0]
    const log = await runAction('ont-equipment', 'act-equipment-replenish-part', { targetInstanceId: part.id, parameters: { quantity: 10 } })
    expect(log.status).toBe('pending')
    expect(await listPendingActions('ont-equipment')).toHaveLength(3)
    const fn = await testFunction('ont-equipment', 'fn-equipment-health-score', { objectProps: { run_hours: 8000, status: '维修' } })
    expect(fn).toMatchObject({ success: true, result: 72 })
    expect((await listSentinelFirings('ont-equipment')).length).toBeGreaterThan(0)
  })
})
