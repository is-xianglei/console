import type { MockDataset } from '@/constants/ontology'
import { computeDerived, projectSnapshot, resolveMappingTarget } from '@/constants/ontology/runtime'
import type { DatasetPreviewParams } from '@/interfaces/ontology/api'
import type {
  CuratedDataset,
  DatasetOverviewPage,
  DatasetPreview,
  DatasetSchema,
  DatasetVersionItem,
  MappingApplyResult,
  Pipeline,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { evaluateSentinel } from './mock-engine'
import { findOntology, keyOf, nowIso, requireCurrentRelease, respond, settle, store } from './mock-store'

// 当前为 mock 实现（v2 数据资产接口，字段沿用后端 snake_case）。后端就绪后改为 request<T>('/v2/curated' | '/v2/datasets/...')，签名与返回值不变。
// 成品数据集（kind=curated）走审核：approved / pending_review / rejected；人工数据集（overview 里 source=upload|manual）无审核。

function findDataset(datasetId: string): MockDataset {
  const dataset = store().datasets.find((item) => item.id === datasetId)
  if (!dataset) throw new ApiError('数据集不存在', 'dataset_not_found', 404)
  return dataset
}

function requireReviewed(dataset: MockDataset): void {
  if (dataset.kind !== 'curated' || dataset.status === 'approved') return
  throw dataset.status === 'rejected'
    ? new ApiError(`数据集「${dataset.name}」最新版本已驳回，不可预览或灌入`, 'dataset_rejected', 409)
    : new ApiError(`数据集「${dataset.name}」最新版本待审核，审核通过前不可预览或灌入`, 'dataset_review_pending', 409)
}

function latestVersionNo(dataset: MockDataset): number {
  return dataset.versions[dataset.versions.length - 1]?.version_no ?? 1
}

/** 成品数据集列表（GET /api/v2/curated）。 */
export async function listCurated(): Promise<CuratedDataset[]> {
  return respond(store().datasets.filter((item) => item.kind === 'curated').map((item) => ({
    id: item.id,
    name: item.name,
    status: item.status ?? 'approved',
    row_count: item.rows.length,
    quality_score: item.qualityScore,
    primary_key: item.primaryKey,
    producer_pipeline_id: item.pipelineId,
    output_key: item.rawName,
    has_review_evidence: true,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  })))
}

/** 资产湖原始数据集总览（GET /api/v2/datasets/overview）：人工数据集（upload / manual）与同步落地表（sync）。 */
export async function getDatasetsOverview(): Promise<DatasetOverviewPage> {
  const pipelines = store().pipelines
  const items = store().datasets.filter((item) => item.kind !== 'curated').map((item) => ({
    id: item.id,
    name: item.name,
    raw_name: item.rawName,
    kind: item.kind === 'manual' ? 'manual' : 'raw',
    primary_key: item.primaryKey,
    source: item.source,
    connection_name: item.connectionName,
    version_count: item.versions.length,
    latest_version_no: latestVersionNo(item),
    rowcount: item.rows.length,
    consumers: pipelines.filter((pipeline) => pipeline.source_dataset_id === item.id).map((pipeline) => ({
      id: pipeline.id, name: pipeline.name, status: pipeline.status, domain: pipeline.domain ?? '',
    })),
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  }))
  return respond({ items, total: items.length, page: 1, page_size: items.length })
}

/** 数据集字段（GET /api/v2/datasets/{datasetId}/schema），成品与人工数据集通用；is_primary_key 标主键列。 */
export async function getDatasetSchema(datasetId: string): Promise<DatasetSchema> {
  const dataset = findDataset(datasetId)
  const primary = new Set(dataset.primaryKey.split(',').map((item) => item.trim()).filter(Boolean))
  return respond({
    dataset_id: dataset.id,
    columns: dataset.columns.map((column) => ({
      ...column,
      display_name_configured: column.display_name !== column.name,
      is_primary_key: primary.has(column.name),
      sample_values: [...new Set(dataset.rows.map((row) => row[column.name]).filter((value) => value !== null && value !== undefined))].slice(0, 3),
    })),
  })
}

/** 数据集版本（GET /api/v2/datasets/{datasetId}/versions），最新在前。 */
export async function getDatasetVersions(datasetId: string): Promise<DatasetVersionItem[]> {
  return respond([...findDataset(datasetId).versions].reverse())
}

/** 最新版本数据预览（GET /api/v2/datasets/{datasetId}/preview?limit=&offset=），默认 limit 20；待审核 / 已驳回的成品数据集 409。 */
export async function previewDataset(datasetId: string, params: DatasetPreviewParams = {}): Promise<DatasetPreview> {
  const dataset = findDataset(datasetId)
  requireReviewed(dataset)
  const offset = Math.max(0, params.offset ?? 0)
  const limit = Math.max(1, Math.min(500, params.limit ?? 20))
  return respond({
    dataset_id: dataset.id,
    dataset_name: dataset.name,
    version_no: latestVersionNo(dataset),
    total_rows: dataset.rows.length,
    columns: dataset.columns.map((item) => item.name),
    rows: dataset.rows.slice(offset, offset + limit),
  })
}

/**
 * 按映射从数据集重新灌入（POST /api/v2/ontologies/{ontologyId}/mappings/{mappingId}/apply-from-dataset）。
 * 只作用于当前发布的映射：刷新该对象类型实例与相关关系实例，并评估绑定该类型的哨兵。
 * 数据集待审核 / 已驳回 409；映射未绑定对象类型（auto_create）409 mapping_target_unbound。
 */
export async function applyMappingFromDataset(ontologyId: string, mappingId: string): Promise<MappingApplyResult> {
  await settle()
  const world = store()
  const ontology = findOntology(ontologyId)
  const release = requireCurrentRelease(ontology)
  const snapshot = release.snapshot
  const mapping = snapshot.mappings.find((item) => item.id === mappingId)
  if (!mapping) throw new ApiError('当前发布中没有该映射', 'mapping_not_found', 404)
  const dataset = findDataset(mapping.curatedDatasetId ?? '')
  requireReviewed(dataset)
  const objectType = resolveMappingTarget(mapping, snapshot.objectTypes)
  if (!objectType) throw new ApiError('映射尚未绑定对象实体，不能灌入', 'mapping_target_unbound', 409)

  const now = new Date()
  const projected = projectSnapshot(snapshot, world.datasets, { now, seed: `${keyOf(ontology)}-apply-${now.getTime()}`, since: now.toISOString() })
  const fresh = projected.instances.filter((item) => item.objectTypeId === objectType.id)
  const runtime = ontology.runtime
  const existing = new Map(runtime.instances.filter((item) => item.objectTypeId === objectType.id).map((item) => [item.id, item]))
  for (const item of fresh) {
    const old = existing.get(item.id)
    if (!old) {
      runtime.instances.push(item)
      continue
    }
    Object.assign(old.properties, item.properties)
    old.computed = computeDerived(objectType, old.properties)
    old.updatedAt = now.toISOString()
  }
  const relatedLinkTypes = new Set(snapshot.linkMappings
    .filter((item) => [item.srcDatasetId, item.tgtDatasetId, item.edgeDatasetId].includes(dataset.id))
    .map((item) => item.linkTypeId))
  const linkKeys = new Set(runtime.links.map((item) => `${item.linkTypeId}:${item.sourceObjectId}:${item.targetObjectId}`))
  const relatedLinks = projected.links.filter((item) => relatedLinkTypes.has(item.linkTypeId))
  for (const link of relatedLinks) {
    if (!linkKeys.has(`${link.linkTypeId}:${link.sourceObjectId}:${link.targetObjectId}`)) runtime.links.push(link)
  }
  // 灌入版本指针属于运行配置，不改变发布快照指纹。
  mapping.fieldMapping.__applied_dataset_version_id__ = dataset.versions[dataset.versions.length - 1]?.id ?? ''

  const bound = snapshot.sentinels.filter((item) => item.enabled && item.bindings.some((binding) => binding.objectTypeId === objectType.id))
  const fired = bound.filter((item) => !item.muted && evaluateSentinel(item, runtime.instances, runtime.links, now).matches.length > 0).length
  ontology.info.updated_at = nowIso()
  return { total_entities: fresh.length, total_relations: relatedLinks.length, sentinel_dispatch: { evaluated: bound.length, fired } }
}

/** 流水线列表（GET /api/v2/pipelines）。target_curated_ids 为产出的成品数据集。 */
export async function listPipelines(): Promise<Pipeline[]> {
  return respond(store().pipelines)
}
