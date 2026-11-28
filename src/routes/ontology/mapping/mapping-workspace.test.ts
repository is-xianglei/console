import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import * as mappingApi from '@/http/ontology/mapping'
import * as workspaceApi from '@/http/ontology/workspace'
import { resetOntologyMockStore, setOntologyMockDelay } from '@/http/ontology/mock-store'
import type { OntologyWorkspace } from '@/interfaces/ontology/model'
import {
  buildCanvas,
  buildMappingDatasets,
  canvasSignature,
  edgeIssue,
  layoutKey,
  planMappingSave,
  referencedDatasetIds,
  type MappingDataset,
  type MappingNode,
} from './mapping-model'

// 拿真实模拟数据跑一遍「构建画布 → 校验 → 保存」，确认字段映射方向、胖关系、隐藏键都接得上。

beforeAll(() => setOntologyMockDelay(0))
beforeEach(() => resetOntologyMockStore())

async function loadDatasets(workspace: OntologyWorkspace): Promise<MappingDataset[]> {
  const [curated, overview] = await Promise.all([datasetsApi.listCurated(), datasetsApi.getDatasetsOverview()])
  const base = buildMappingDatasets(curated, overview.items, referencedDatasetIds(workspace))
  const schemas = await Promise.all(base.map(async (item) => {
    try {
      return (await datasetsApi.getDatasetSchema(item.id)).columns
    } catch {
      return []
    }
  }))
  return base.map((item, index) => ({ ...item, columns: schemas[index] ?? [] }))
}

describe('设备运维本体的映射工作台数据', () => {
  it('草稿 v3.1 的画布能完整构建，连线没有类型或端点问题', async () => {
    const workspace = await workspaceApi.getVersionWorkspace('ont-equipment', 'ver-equipment-v3-1')
    expect(workspace.editable).toBe(true)
    const datasets = await loadDatasets(workspace)
    const built = buildCanvas(workspace, datasets)
    const nodeById = new Map(built.nodes.map((node) => [node.id, node]))

    expect(built.nodes.filter((node) => node.data.kind === 'object')).toHaveLength(8)
    expect(built.nodes.filter((node) => node.data.kind === 'relation')).toHaveLength(7)
    expect(built.edges.every((edge) => edgeIssue(edge, nodeById) === null)).toBe(true)
    // 「产出维修记录」关系还没配置映射，不该出现在画布上
    expect(built.nodes.some((node) => node.id === 'relation:lt-equipment-maintenance')).toBe(false)
  })

  it('原样保存不产生问题，保存后 revision 前进且映射数量不变', async () => {
    const workspace = await workspaceApi.getVersionWorkspace('ont-equipment', 'ver-equipment-v3-1')
    const datasets = await loadDatasets(workspace)
    const built = buildCanvas(workspace, datasets)
    const plan = planMappingSave({
      workspace,
      datasets,
      nodes: built.nodes,
      edges: built.edges,
      autoApply: built.autoApply,
      newId: (prefix) => `${prefix}-test`,
    })
    expect(plan.issues).toEqual([])
    expect(plan.mappings).toHaveLength(workspace.mappings.length)
    expect(plan.linkMappings).toHaveLength(workspace.linkMappings.length)

    const saved = await mappingApi.saveMappings('ont-equipment', 'ver-equipment-v3-1', {
      baseRevision: workspace.revision,
      mappings: plan.mappings,
      linkMappings: plan.linkMappings,
    })
    expect(saved.revision).not.toBe(workspace.revision)
    expect(saved.mappings).toHaveLength(workspace.mappings.length)
    // 最近灌入的数据集版本指针不能丢
    expect(saved.mappings.find((item) => item.id === 'map-equipment-device')?.fieldMapping.__applied_dataset_version_id__).toBe('ds-curated-device-ledger-v5')
  })

  it('revision 过期时保存报 409 conflict', async () => {
    const workspace = await workspaceApi.getVersionWorkspace('ont-equipment', 'ver-equipment-v3-1')
    await expect(mappingApi.saveMappings('ont-equipment', 'ver-equipment-v3-1', {
      baseRevision: '1:stale',
      mappings: workspace.mappings,
      linkMappings: workspace.linkMappings,
    })).rejects.toMatchObject({ code: 'conflict', status: 409 })
  })

  it('发布快照只读，但画布照常可看、位置可存', async () => {
    const workspace = await workspaceApi.getCurrentReleaseWorkspace('ont-equipment')
    expect(workspace.editable).toBe(false)
    const datasets = await loadDatasets(workspace)
    const built = buildCanvas(workspace, datasets)
    expect(built.nodes.length).toBeGreaterThan(0)

    const positions = Object.fromEntries(built.nodes.map((node) => [layoutKey(node.id), { x: 40, y: 60 }]))
    const result = await workspaceApi.saveLayout('ont-equipment', { versionId: workspace.versionId, positions })
    expect(Object.keys(result.positions)).toEqual(expect.arrayContaining(Object.keys(positions)))
  })

  it('未发布本体没有当前发布工作区', async () => {
    const error = await workspaceApi.getCurrentReleaseWorkspace('ont-scheduling').catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('current_release_missing')
  })

  it('拖空画布再保存会把映射全部清掉', async () => {
    const workspace = await workspaceApi.getVersionWorkspace('ont-equipment', 'ver-equipment-v3-1')
    const datasets = await loadDatasets(workspace)
    const built = buildCanvas(workspace, datasets)
    const plan = planMappingSave({
      workspace,
      datasets,
      nodes: [] as MappingNode[],
      edges: [],
      autoApply: built.autoApply,
      newId: (prefix) => `${prefix}-test`,
    })
    // 自建类型 / 资产列表外的映射保留，其余清空
    expect(plan.issues).toEqual([])
    expect(plan.mappings).toEqual([])
    expect(plan.linkMappings).toEqual([])
    expect(canvasSignature([], built.autoApply)).not.toBe(canvasSignature(built.edges, built.autoApply))
  })
})
