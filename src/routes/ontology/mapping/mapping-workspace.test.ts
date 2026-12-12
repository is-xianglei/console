import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as datasetsApi from '@/http/ontology/datasets'
import type {
  CuratedDataset,
  DatasetFieldType,
  DatasetOverviewItem,
  DatasetSchemaColumn,
  LinkType,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
  OntologyWorkspace,
} from '@/interfaces/ontology/model'
import {
  buildCanvas,
  buildMappingDatasets,
  createRelationNode,
  edgeIssue,
  LAYOUT_KEY_PREFIX,
  layoutPositions,
  persistableNodeIds,
  planMappingSave,
  referencedDatasetIds,
  type MappingDataset,
  type MappingNode,
} from './mapping-model'

// 用一份接近真实的设备运维草稿跑一遍「取数据集 → 构建画布 → 校验 → 生成保存载荷」，
// 确认字段映射方向、胖关系、隐藏键都接得上。数据集接口打桩，返回与后端同形的数据。

const at = '2026-01-01T00:00:00.000Z'

function property(name: string, extra: Partial<OntologyProperty> = {}): OntologyProperty {
  return { id: `prop-${name}`, name, display_name: name, type: 'string', required: false, source: 'stored', ...extra }
}

function objectType(id: string, name: string, primaryKey: string, properties: OntologyProperty[]): ObjectType {
  return { id, name, display_name: name, primary_key: primaryKey, properties, created_at: at, updated_at: at }
}

function linkType(id: string, name: string, source: string, target: string, properties: OntologyProperty[] = []): LinkType {
  return { id, name, display_name: name, source_object_type_id: source, target_object_type_id: target, cardinality: 'one-to-many', properties, created_at: at, updated_at: at }
}

function column(name: string, type: DatasetFieldType = 'string', primary = false): DatasetSchemaColumn {
  return { name, display_name: name, type, nullable: false, is_primary_key: primary, sample_values: [] }
}

function curated(id: number, name: string, primaryKey: string): CuratedDataset {
  return { id, name, status: 'approved', row_count: 10, quality_score: 95, primary_key: primaryKey, producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: at, updated_at: at }
}

const DATASET_DEVICE = 1
const DATASET_LINE = 2
const DATASET_ORDER = 5
const DATASET_PART = 6
const DATASET_ORDER_PARTS = 9

const CURATED: CuratedDataset[] = [
  curated(DATASET_DEVICE, '设备台账', 'device_code'),
  curated(DATASET_LINE, '产线主数据', 'line_code'),
  curated(DATASET_ORDER, '维修工单', 'order_no'),
  curated(DATASET_PART, '备件库存', 'part_no'),
]

const OVERVIEW: DatasetOverviewItem[] = [{
  id: DATASET_ORDER_PARTS, name: '工单领料明细', raw_name: 'upload_workorder_parts', kind: 'manual', primary_key: 'order_no,part_no',
  source: 'upload', connection_name: '文件上传', version_count: 3, latest_version_no: 3, rowcount: 20, consumers: [], created_at: at, updated_at: at,
}]

const SCHEMAS: Record<number, DatasetSchemaColumn[]> = {
  [DATASET_DEVICE]: [column('device_code', 'string', true), column('device_name'), column('line_code'), column('run_hours', 'integer')],
  [DATASET_LINE]: [column('line_code', 'string', true), column('line_name')],
  [DATASET_ORDER]: [column('order_no', 'string', true), column('title')],
  [DATASET_PART]: [column('part_no', 'string', true), column('part_name')],
  [DATASET_ORDER_PARTS]: [column('order_no', 'string', true), column('part_no', 'string', true), column('qty', 'integer')],
}

vi.mock('@/http/ontology/datasets', () => ({
  listCurated: vi.fn(async () => structuredClone(CURATED)),
  getDatasetsOverview: vi.fn(async () => ({ items: structuredClone(OVERVIEW), total: OVERVIEW.length, page: 1, page_size: OVERVIEW.length })),
  getDatasetSchema: vi.fn(async (datasetId: number) => {
    if (!SCHEMAS[datasetId]) throw new Error('数据集不存在')
    return { dataset_id: datasetId, columns: structuredClone(SCHEMAS[datasetId]) }
  }),
}))

function draftWorkspace(): OntologyWorkspace {
  const mappings: OntologyMapping[] = [
    {
      id: 'map-device', curated_dataset_id: DATASET_DEVICE, entity_class: 'equipment', target_object_type_id: 'ot-device', status: 'active', confidence: 1,
      field_mapping: {
        device_code: 'device_code', device_name: 'device_name', line_code: 'line_code', run_hours: 'run_hours',
        __primary_key__: 'device_code', __auto_apply_on_review__: true, __applied_dataset_version_id__: 105,
      },
    },
    { id: 'map-line', curated_dataset_id: DATASET_LINE, entity_class: 'production_line', target_object_type_id: 'ot-line', status: 'active', confidence: 1, field_mapping: { line_code: 'line_code', line_name: 'line_name', __primary_key__: 'line_code' } },
    { id: 'map-order', curated_dataset_id: DATASET_ORDER, entity_class: 'work_order', target_object_type_id: 'ot-order', status: 'active', confidence: 1, field_mapping: { order_no: 'order_no', title: 'title', __primary_key__: 'order_no' } },
    { id: 'map-part', curated_dataset_id: DATASET_PART, entity_class: 'spare_part', target_object_type_id: 'ot-part', status: 'active', confidence: 1, field_mapping: { part_no: 'part_no', part_name: 'part_name', __primary_key__: 'part_no' } },
  ]
  const linkMappings: OntologyLinkMapping[] = [
    { id: 'lm-line-device', src_dataset_id: DATASET_LINE, tgt_dataset_id: DATASET_DEVICE, edge_dataset_id: null, relation_type: 'line_has_device', src_key: 'line_code', tgt_key: 'line_code', status: 'active', link_type_id: 'lt-line-device', field_mapping: { __auto_apply_on_review__: true } },
    // 胖关系：两根外键线都来自边数据集
    { id: 'lm-order-part', src_dataset_id: DATASET_ORDER, tgt_dataset_id: DATASET_PART, edge_dataset_id: DATASET_ORDER_PARTS, relation_type: 'order_uses_part', src_key: 'order_no', tgt_key: 'part_no', status: 'active', link_type_id: 'lt-order-part', field_mapping: { quantity: 'qty', __auto_apply_on_version__: true } },
  ]
  return {
    id: 1, name: '设备运维本体', version: 'v3.1', version_id: 106, revision: '4:abc', workspace_mode: 'draft', editable: true,
    is_current_release: false, node_kind: 'draft', lifecycle_status: 'editing', published_at: null,
    object_types: [
      objectType('ot-device', 'equipment', 'device_code', [
        property('device_code', { required: true }), property('device_name'), property('line_code'), property('run_hours', { type: 'number' }),
        property('health', { type: 'number', source: 'computed', function_id: 'fn-health' }),
      ]),
      objectType('ot-line', 'production_line', 'line_code', [property('line_code', { required: true }), property('line_name')]),
      objectType('ot-order', 'work_order', 'order_no', [property('order_no', { required: true }), property('title')]),
      objectType('ot-part', 'spare_part', 'part_no', [property('part_no', { required: true }), property('part_name')]),
    ],
    link_types: [
      linkType('lt-line-device', 'line_has_device', 'ot-line', 'ot-device'),
      linkType('lt-order-part', 'order_uses_part', 'ot-order', 'ot-part', [property('quantity', { type: 'number' })]),
      // 还没配置映射的关系，不该出现在画布上
      linkType('lt-device-order', 'device_has_order', 'ot-device', 'ot-order'),
    ],
    actions: [], functions: [], sentinels: [], mappings, link_mappings: linkMappings, canvas_layout: {},
    instances: [], link_instances: [], execution_logs: [], trial_run: null,
  }
}

/** 与映射工作台同样的取数顺序：成品 + 人工数据集，再逐个补字段。 */
async function loadDatasets(workspace: OntologyWorkspace): Promise<MappingDataset[]> {
  const [curatedList, overview] = await Promise.all([datasetsApi.listCurated(), datasetsApi.getDatasetsOverview()])
  const base = buildMappingDatasets(curatedList, overview.items, referencedDatasetIds(workspace))
  const schemas = await Promise.all(base.map(async (item) => {
    try {
      return (await datasetsApi.getDatasetSchema(item.id)).columns
    } catch {
      return []
    }
  }))
  return base.map((item, index) => ({ ...item, columns: schemas[index] ?? [] }))
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('映射工作台：草稿画布', () => {
  it('能完整构建，连线没有类型或端点问题', async () => {
    const workspace = draftWorkspace()
    const datasets = await loadDatasets(workspace)
    expect(datasets.map((item) => item.id).sort((a, b) => a - b)).toEqual([DATASET_DEVICE, DATASET_LINE, DATASET_ORDER, DATASET_PART, DATASET_ORDER_PARTS])
    expect(datasetsApi.getDatasetSchema).toHaveBeenCalledTimes(5)

    const built = buildCanvas(workspace, datasets)
    const nodeById = new Map(built.nodes.map((node) => [node.id, node]))
    expect(built.nodes.filter((node) => node.data.kind === 'object')).toHaveLength(4)
    expect(built.nodes.filter((node) => node.data.kind === 'relation')).toHaveLength(2)
    expect(built.edges.every((edge) => edgeIssue(edge, nodeById) === null)).toBe(true)
    expect(built.nodes.some((node) => node.id === 'relation:lt-device-order')).toBe(false)
    expect(built.autoApply.has(DATASET_DEVICE)).toBe(true)
    expect(built.autoApply.has(DATASET_ORDER_PARTS)).toBe(true)
  })

  it('原样保存不产生问题，映射数量不变，隐藏键与胖关系原样带回', async () => {
    const workspace = draftWorkspace()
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
    expect(plan.linkMappings).toHaveLength(workspace.link_mappings.length)

    const device = plan.mappings.find((item) => item.id === 'map-device')!
    expect(device.field_mapping).toMatchObject({ __primary_key__: 'device_code', __auto_apply_on_review__: true })
    // 运行态回填的最近灌入版本不带回，后端保存时本来也会剥掉
    expect(device.field_mapping).not.toHaveProperty('__applied_dataset_version_id__')
    const fat = plan.linkMappings.find((item) => item.id === 'lm-order-part')!
    expect(fat).toMatchObject({ edge_dataset_id: DATASET_ORDER_PARTS, src_dataset_id: DATASET_ORDER, tgt_dataset_id: DATASET_PART, src_key: 'order_no', tgt_key: 'part_no' })
    expect(fat.field_mapping).toMatchObject({ quantity: 'qty', __auto_apply_on_version__: true })
  })

  it('拖空画布再保存会把映射全部清掉', async () => {
    const workspace = draftWorkspace()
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
    expect(plan.issues).toEqual([])
    expect(plan.mappings).toEqual([])
    expect(plan.linkMappings).toEqual([])
  })

  it('保存后不重建画布：没连线的节点留着不影响，以返回的映射为基线再存，新映射沿用第一次的 ID', async () => {
    const full = draftWorkspace()
    const datasets = await loadDatasets(full)
    const built = buildCanvas(full, datasets)
    const relation = full.link_types.find((item) => item.id === 'lt-device-order')!
    const nodes = [...built.nodes, createRelationNode(relation, full.object_types, { x: 0, y: 0 })]
    // 备件映射还没存过：画布上有它的连线，工作区里没有
    const workspace = { ...full, mappings: full.mappings.filter((item) => item.id !== 'map-part') }
    const first = planMappingSave({ workspace, datasets, nodes, edges: built.edges, autoApply: built.autoApply, newId: (prefix) => `${prefix}-first` })
    expect(first.issues).toEqual([])
    expect(first.mappings.find((item) => item.target_object_type_id === 'ot-part')?.id).toBe('map-first')
    const saved = { ...workspace, mappings: first.mappings, link_mappings: first.linkMappings }
    const second = planMappingSave({ workspace: saved, datasets, nodes, edges: built.edges, autoApply: built.autoApply, newId: (prefix) => `${prefix}-second` })
    expect(second.issues).toEqual([])
    expect(second.mappings).toEqual(first.mappings)
    expect(second.linkMappings).toEqual(first.linkMappings)
  })

  it('画布位置写回布局时带 l2:mapping: 前缀，已存的位置优先于自动排版', async () => {
    const workspace = draftWorkspace()
    const datasets = await loadDatasets(workspace)
    const first = buildCanvas(workspace, datasets)
    const positions = layoutPositions(first.nodes.map((node) => ({ ...node, position: { x: 40, y: 60 } })), persistableNodeIds(workspace))
    expect(Object.keys(positions)).toHaveLength(first.nodes.length)
    expect(Object.keys(positions).every((key) => key.startsWith(LAYOUT_KEY_PREFIX))).toBe(true)
    const reloaded = buildCanvas({ ...workspace, canvas_layout: positions }, datasets)
    expect(reloaded.nodes.every((node) => node.position.x === 40 && node.position.y === 60)).toBe(true)
  })

  it('资产列表外的数据集取不到字段时按空列处理，不中断加载', async () => {
    vi.mocked(datasetsApi.getDatasetSchema).mockRejectedValueOnce(new Error('dataset_not_found'))
    const datasets = await loadDatasets(draftWorkspace())
    expect(datasets.filter((item) => item.columns.length === 0)).toHaveLength(1)
  })
})
