import { describe, expect, it } from 'vitest'
import type {
  CuratedDataset,
  DatasetOverviewItem,
  DatasetSchemaColumn,
  LinkType,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
  PropertyType,
} from '@/interfaces/ontology/model'
import {
  LAYOUT_KEY_PREFIX,
  REL_SOURCE,
  REL_TARGET,
  autoLayout,
  buildCanvas,
  buildMappingDatasets,
  canvasSignature,
  createDatasetNode,
  createEdge,
  describeEdge,
  focusToNodeId,
  layoutKey,
  nextLanePosition,
  planMappingSave,
  referencedDatasetIds,
  targetProgress,
  validateConnection,
  visibleFieldMapping,
  type MappingDataset,
  type MappingEdge,
  type MappingNode,
  type MappingWorkspaceInput,
} from './mapping-model'

// ---------- 夹具 ----------

function property(name: string, type: PropertyType = 'string', extra: Partial<OntologyProperty> = {}): OntologyProperty {
  return { id: `prop-${name}`, name, displayName: name, type, required: false, source: 'stored', ...extra }
}

const DEVICE: ObjectType = {
  id: 'ot-device', name: 'equipment', displayName: '设备', primaryKey: 'device_code',
  createdAt: '', updatedAt: '',
  properties: [
    property('device_code', 'string', { required: true }),
    property('device_name'),
    property('run_hours', 'number'),
    property('health', 'number', { source: 'computed', functionId: 'fn-health' }),
  ],
}

const LINE: ObjectType = {
  id: 'ot-line', name: 'production_line', displayName: '产线', primaryKey: 'line_code',
  createdAt: '', updatedAt: '',
  properties: [property('line_code', 'string', { required: true }), property('line_name')],
}

const LINE_DEVICE: LinkType = {
  id: 'lt-line-device', name: 'line_has_device', displayName: '产线设备',
  sourceObjectTypeId: 'ot-line', targetObjectTypeId: 'ot-device', cardinality: 'one-to-many',
  properties: [property('installed_at', 'datetime')],
  createdAt: '', updatedAt: '',
}

function column(name: string, type: DatasetSchemaColumn['type'] = 'string', isKey = false): DatasetSchemaColumn {
  return { name, display_name: name, type, nullable: true, is_primary_key: isKey, sample_values: [] }
}

const DEVICE_DATASET: MappingDataset = {
  id: 'ds-device', name: '设备台账', source: 'curated', reviewStatus: 'approved', rows: 10,
  primaryKeyColumns: ['device_code'],
  columns: [column('device_code', 'string', true), column('device_name'), column('run_hours', 'integer'), column('line_code')],
}

const LINE_DATASET: MappingDataset = {
  id: 'ds-line', name: '产线主数据', source: 'curated', reviewStatus: 'approved', rows: 3,
  primaryKeyColumns: ['line_code'],
  columns: [column('line_code', 'string', true), column('line_name')],
}

const EDGE_DATASET: MappingDataset = {
  id: 'ds-manual-parts', name: '工单领料明细', source: 'manual', reviewStatus: null, rows: 5,
  primaryKeyColumns: ['order_no', 'part_no'],
  columns: [column('order_no'), column('part_no'), column('qty', 'integer'), column('installed_at', 'timestamp')],
}

const DATASETS = [DEVICE_DATASET, LINE_DATASET, EDGE_DATASET]

const DEVICE_MAPPING: OntologyMapping = {
  id: 'map-device', curatedDatasetId: 'ds-device', entityClass: 'equipment',
  fieldMapping: {
    device_code: 'device_code',
    device_name: 'device_name',
    run_hours: 'run_hours',
    __primary_key__: 'device_code',
    __auto_apply_on_review__: true,
    __applied_dataset_version_id__: 'ds-device-v3',
  },
  targetObjectTypeId: 'ot-device', status: 'active', confidence: 1,
}

const LINE_MAPPING: OntologyMapping = {
  id: 'map-line', curatedDatasetId: 'ds-line', entityClass: 'production_line',
  fieldMapping: { line_code: 'line_code', __primary_key__: 'line_code' },
  targetObjectTypeId: 'ot-line', status: 'active', confidence: 1,
}

const LINE_DEVICE_LINK: OntologyLinkMapping = {
  id: 'lm-line-device', srcDatasetId: 'ds-line', tgtDatasetId: 'ds-device', edgeDatasetId: null,
  relationType: 'line_has_device', srcKey: 'line_code', tgtKey: 'line_code', linkTypeId: 'lt-line-device',
  status: 'active', fieldMapping: { __auto_apply_on_review__: true },
}

function workspace(extra: Partial<MappingWorkspaceInput> = {}): MappingWorkspaceInput {
  return {
    objectTypes: [DEVICE, LINE],
    linkTypes: [LINE_DEVICE],
    mappings: [DEVICE_MAPPING, LINE_MAPPING],
    linkMappings: [LINE_DEVICE_LINK],
    canvasLayout: {},
    ...extra,
  }
}

function nodeById(nodes: MappingNode[]): Map<string, MappingNode> {
  return new Map(nodes.map((node) => [node.id, node]))
}

/** 模拟用户拖出来的一条新连线。 */
function wire(nodes: MappingNode[], connection: { source: string; sourceHandle: string; target: string; targetHandle: string }): MappingEdge {
  return createEdge(connection, nodeById(nodes), `draft:${Math.random().toString(36).slice(2)}`)
}

/** 把关系节点上的连线整体换成给定的三/两根。 */
function replaceRelationEdges(built: ReturnType<typeof buildCanvas>, edges: MappingEdge[]): MappingEdge[] {
  return [...built.edges.filter((edge) => edge.target !== 'relation:lt-line-device'), ...edges]
}

let seq = 0
function newId(prefix: 'map' | 'lm'): string {
  seq += 1
  return `${prefix}-new-${seq}`
}

// ---------- 构建画布 ----------

describe('buildCanvas', () => {
  it('按映射画出数据集、对象、关系节点与连线', () => {
    const built = buildCanvas(workspace(), DATASETS)
    expect(built.nodes.map((node) => node.id).sort()).toEqual([
      'dataset:ds-device', 'dataset:ds-line', 'object:ot-device', 'object:ot-line', 'relation:lt-line-device',
    ])
    // 设备 3 个字段 + 产线 1 个字段 + 关系 2 根外键
    expect(built.edges).toHaveLength(6)
    const relationEdges = built.edges.filter((edge) => edge.target === 'relation:lt-line-device')
    expect(relationEdges.map((edge) => edge.targetHandle).sort()).toEqual([REL_SOURCE, REL_TARGET].sort())
    expect(relationEdges.find((edge) => edge.targetHandle === REL_SOURCE)?.sourceHandle).toBe('line_code')
  })

  it('隐藏键不画连线，计算属性也不出现', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const objectEdges = built.edges.filter((edge) => edge.target.startsWith('object:'))
    expect(objectEdges.map((edge) => edge.targetHandle).sort()).toEqual(['device_code', 'device_name', 'line_code', 'run_hours'])
    expect(objectEdges.some((edge) => String(edge.targetHandle).startsWith('__'))).toBe(false)
    expect(objectEdges.some((edge) => edge.target === 'object:ot-device' && edge.targetHandle === 'health')).toBe(false)
  })

  it('自动灌入开关按数据集汇总：所有引用它的映射都开启才算开启', () => {
    const built = buildCanvas(workspace(), DATASETS)
    expect(built.autoApply.has('ds-device')).toBe(true)
    expect(built.autoApply.has('ds-line')).toBe(false)

    const partial = buildCanvas(workspace({ linkMappings: [{ ...LINE_DEVICE_LINK, fieldMapping: {} }] }), DATASETS)
    expect(partial.autoApply.has('ds-device')).toBe(false)
  })

  it('人工数据集看 __auto_apply_on_version__', () => {
    const manualMapping: OntologyMapping = {
      ...DEVICE_MAPPING, id: 'map-manual', curatedDatasetId: 'ds-manual-parts', targetObjectTypeId: 'ot-device',
      fieldMapping: { device_code: 'order_no', __primary_key__: 'order_no', __auto_apply_on_version__: true },
    }
    const built = buildCanvas(workspace({ mappings: [manualMapping], linkMappings: [] }), DATASETS)
    expect(built.autoApply.has('ds-manual-parts')).toBe(true)
  })

  it('没有保存过位置时排三列：数据集最左，关系最右', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const x = (id: string) => built.nodes.find((node) => node.id === id)!.position.x
    expect(x('dataset:ds-device')).toBeLessThan(x('object:ot-device'))
    expect(x('object:ot-device')).toBeLessThan(x('relation:lt-line-device'))
  })

  it('有保存的布局时优先用保存的位置', () => {
    const built = buildCanvas(workspace({ canvasLayout: { [`${LAYOUT_KEY_PREFIX}dataset:ds-device`]: { x: 11, y: 22 } } }), DATASETS)
    expect(built.nodes.find((item) => item.id === 'dataset:ds-device')!.position).toEqual({ x: 11, y: 22 })
  })

  it('引用了资产列表外数据集的映射不上画布', () => {
    const built = buildCanvas(workspace({ mappings: [DEVICE_MAPPING], linkMappings: [] }), [LINE_DATASET])
    expect(built.nodes).toHaveLength(0)
    expect(built.edges).toHaveLength(0)
  })

  it('关系映射指向的数据集不在列表里时整条关系都不画', () => {
    const built = buildCanvas(workspace(), [LINE_DATASET])
    expect(built.nodes.some((node) => node.id === 'relation:lt-line-device')).toBe(false)
  })

  it('胖关系用边数据集承担两根外键线', () => {
    const fat: OntologyLinkMapping = {
      ...LINE_DEVICE_LINK, edgeDatasetId: 'ds-manual-parts', srcKey: 'order_no', tgtKey: 'part_no',
      fieldMapping: { installed_at: 'installed_at', __auto_apply_on_version__: true },
    }
    const built = buildCanvas(workspace({ linkMappings: [fat] }), DATASETS)
    const edges = built.edges.filter((edge) => edge.target === 'relation:lt-line-device')
    expect(edges).toHaveLength(3)
    expect(edges.every((edge) => edge.source === 'dataset:ds-manual-parts')).toBe(true)
    expect(built.autoApply.has('ds-manual-parts')).toBe(true)
  })
})

// ---------- 数据集列表 ----------

describe('buildMappingDatasets', () => {
  const curated: CuratedDataset[] = [
    { id: 'ds-a', name: 'A', status: 'approved', row_count: 1, quality_score: 90, primary_key: 'id', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
    { id: 'ds-b', name: 'B', status: 'pending_review', row_count: 1, quality_score: 80, primary_key: '', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
  ]
  const overview: DatasetOverviewItem[] = [
    { id: 'ds-manual', name: 'M', raw_name: 'm', kind: 'manual', primary_key: 'k', source: 'manual', connection_name: '', version_count: 1, latest_version_no: 1, rowcount: 3, consumers: [], created_at: null, updated_at: null },
    { id: 'ds-sync', name: 'S', raw_name: 's', kind: 'raw', primary_key: 'k', source: 'sync', connection_name: 'MES', version_count: 1, latest_version_no: 1, rowcount: 3, consumers: [], created_at: null, updated_at: null },
  ]

  it('只保留成品与人工数据集，未审核的成品仅在已被引用时出现', () => {
    expect(buildMappingDatasets(curated, overview, new Set()).map((item) => item.id)).toEqual(['ds-a', 'ds-manual'])
    expect(buildMappingDatasets(curated, overview, new Set(['ds-b'])).map((item) => item.id)).toEqual(['ds-a', 'ds-b', 'ds-manual'])
  })

  it('拆分复合主键', () => {
    const list = buildMappingDatasets([], [{ ...overview[0], primary_key: 'order_no, part_no' }], new Set())
    expect(list[0].primaryKeyColumns).toEqual(['order_no', 'part_no'])
  })
})

// ---------- 连线校验 ----------

describe('validateConnection', () => {
  const built = buildCanvas(workspace(), DATASETS)
  const nodes = nodeById(built.nodes)

  it('数据集字段连到对象属性', () => {
    expect(validateConnection({ source: 'dataset:ds-device', sourceHandle: 'device_name', target: 'object:ot-device', targetHandle: 'device_name' }, nodes, [])).toBeNull()
  })

  it('方向不对：对象连到数据集', () => {
    expect(validateConnection({ source: 'object:ot-device', sourceHandle: 'device_name', target: 'dataset:ds-device', targetHandle: 'device_name' }, nodes, []))
      .toBe('请从数据集字段连到本体属性或关系外键')
  })

  it('类型不兼容时给出两端类型', () => {
    expect(validateConnection({ source: 'dataset:ds-device', sourceHandle: 'device_name', target: 'object:ot-device', targetHandle: 'run_hours' }, nodes, []))
      .toBe('类型不兼容：字段 device_name（文本）不能连到「run_hours」（数字）')
  })

  it('目标属性已被占用', () => {
    expect(validateConnection({ source: 'dataset:ds-line', sourceHandle: 'line_code', target: 'object:ot-device', targetHandle: 'device_code' }, nodes, built.edges))
      .toBe('「device_code」已有连线，请先删除原连线')
  })

  it('同一字段不能重复连到同一元素', () => {
    const edges = [{ source: 'dataset:ds-device', sourceHandle: 'line_code', target: 'object:ot-device', targetHandle: 'device_code' }]
    expect(validateConnection({ source: 'dataset:ds-device', sourceHandle: 'line_code', target: 'object:ot-device', targetHandle: 'device_name' }, nodes, edges))
      .toBe('字段 line_code 已连到「设备」，同一字段不能重复连到同一个本体元素')
  })

  it('端口不存在', () => {
    expect(validateConnection({ source: 'dataset:ds-device', sourceHandle: 'nope', target: 'object:ot-device', targetHandle: 'device_name' }, nodes, []))
      .toBe('端口已不存在，请刷新后重试')
  })

  it('关系外键端口按端点主键属性判定类型', () => {
    expect(validateConnection({ source: 'dataset:ds-device', sourceHandle: 'device_code', target: 'relation:lt-line-device', targetHandle: REL_TARGET }, nodes, [])).toBeNull()
    expect(validateConnection({ source: 'dataset:ds-device', sourceHandle: 'run_hours', target: 'relation:lt-line-device', targetHandle: REL_TARGET }, nodes, []))
      .toContain('类型不兼容')
  })
})

describe('describeEdge / focusToNodeId', () => {
  it('连线标签用列名和属性显示名', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const edge = built.edges.find((item) => item.targetHandle === 'device_name')!
    expect(describeEdge(edge, nodeById(built.nodes))).toBe('device_name → device_name')
    const relationEdge = built.edges.find((item) => item.targetHandle === REL_SOURCE)!
    expect(describeEdge(relationEdge, nodeById(built.nodes))).toBe('line_code → 源对象外键')
  })

  it('focus 参数换成画布节点 id', () => {
    expect(focusToNodeId('object:ot-device')).toBe('object:ot-device')
    expect(focusToNodeId('link:lt-line-device')).toBe('relation:lt-line-device')
    expect(focusToNodeId('relation:lt-line-device')).toBe('relation:lt-line-device')
    expect(focusToNodeId(['object:a'])).toBeNull()
    expect(focusToNodeId(undefined)).toBeNull()
    expect(focusToNodeId('device')).toBeNull()
  })
})

describe('targetProgress', () => {
  it('对象按存储属性计，关系另加两个外键端口', () => {
    const built = buildCanvas(workspace(), DATASETS)
    expect(targetProgress('object', DEVICE, built.edges)).toEqual({ mapped: 3, total: 3 })
    expect(targetProgress('relation', LINE_DEVICE, built.edges)).toEqual({ mapped: 2, total: 3 })
  })
})

describe('布局', () => {
  it('自动布局把三列排开', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const positions = autoLayout(built.nodes, built.edges)
    const ys = [...positions.values()].map((position) => position.y)
    expect(new Set(ys).size).toBeGreaterThanOrEqual(3)
    expect(positions.get('dataset:ds-device')!.x).toBeLessThan(positions.get('object:ot-device')!.x)
  })

  it('新节点落在本列最下方', () => {
    const built = buildCanvas(workspace(), DATASETS)
    expect(nextLanePosition(built.nodes, 'dataset').y).toBeGreaterThan(0)
  })
})

describe('canvasSignature', () => {
  it('位置变化不算未保存改动，连线或开关变化算', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const base = canvasSignature(built.edges, built.autoApply)
    expect(canvasSignature(built.edges.map((edge) => ({ ...edge, data: undefined })), built.autoApply)).toBe(base)
    expect(canvasSignature([...built.edges, { source: 's', target: 't', sourceHandle: 'a', targetHandle: 'b' }], built.autoApply)).not.toBe(base)
    expect(canvasSignature(built.edges, new Set<string>())).not.toBe(base)
  })
})

// ---------- 保存 ----------

function savePlan(nodes: MappingNode[], edges: MappingEdge[], extra: Partial<Parameters<typeof planMappingSave>[0]> = {}) {
  return planMappingSave({
    workspace: workspace(),
    datasets: DATASETS,
    nodes,
    edges,
    autoApply: new Set(),
    newId,
    ...extra,
  })
}

describe('planMappingSave', () => {
  it('原样保存已加载的画布，隐藏键与最近灌入版本号保留', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(built.nodes, built.edges, { autoApply: built.autoApply })
    expect(plan.issues).toEqual([])
    const device = plan.mappings.find((item) => item.id === 'map-device')!
    expect(device.fieldMapping).toMatchObject({
      device_code: 'device_code',
      __primary_key__: 'device_code',
      __applied_dataset_version_id__: 'ds-device-v3',
      __auto_apply_on_review__: true,
    })
    expect(plan.linkMappings.find((item) => item.id === 'lm-line-device')).toMatchObject({
      srcDatasetId: 'ds-line', tgtDatasetId: 'ds-device', srcKey: 'line_code', tgtKey: 'line_code', relationType: 'line_has_device',
    })
  })

  it('新连线写成 fieldMapping，新对象映射分配新 id', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = built.nodes
    const edges = [
      ...built.edges.filter((edge) => edge.target !== 'object:ot-line'),
      wire(nodes, { source: 'dataset:ds-line', sourceHandle: 'line_code', target: 'object:ot-line', targetHandle: 'line_code' }),
    ]
    const plan = savePlan(nodes, edges, { workspace: workspace({ mappings: [DEVICE_MAPPING] }) })
    expect(plan.issues).toEqual([])
    expect(plan.mappings.map((item) => item.id)).toContain('map-device')
    const line = plan.mappings.find((item) => item.curatedDatasetId === 'ds-line')!
    expect(line.id).toMatch(/^map-new-/)
    expect(line).toMatchObject({ targetObjectTypeId: 'ot-line', entityClass: 'production_line' })
    expect(line.fieldMapping.__primary_key__).toBe('line_code')
  })

  it('关系只连了一端外键就报错并指向关系节点', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(built.nodes, built.edges.filter((edge) => edge.targetHandle !== REL_TARGET))
    expect(plan.issues).toEqual([{ title: '产线设备', detail: '源对象外键和目标对象外键都要连线', nodeId: 'relation:lt-line-device' }])
    expect(plan.mappings).toEqual([])
  })

  it('外键所在数据集没有映射到端对象时提示', () => {
    const built = buildCanvas(workspace(), DATASETS)
    // 瘦关系：外键分别来自两个数据集，但源端数据集映射的是设备而不是产线
    const edges = replaceRelationEdges(built, [
      wire(built.nodes, { source: 'dataset:ds-device', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_SOURCE }),
      wire(built.nodes, { source: 'dataset:ds-line', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_TARGET }),
    ])
    const plan = savePlan(built.nodes, edges)
    expect(plan.issues).toContainEqual({
      title: '产线设备',
      detail: '外键所在数据集要先映射到两端对象：「设备台账」→「产线」、「产线主数据」→「设备」',
      nodeId: 'relation:lt-line-device',
    })
  })

  it('对象主键属性没连线时报错', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const edges = built.edges.filter((edge) => !(edge.target === 'object:ot-device' && edge.sourceHandle === 'device_code'))
    const plan = savePlan(built.nodes, edges)
    expect(plan.issues).toContainEqual({
      title: '设备',
      detail: '主键属性「device_code」还没有连线，它决定实例的稳定身份',
      nodeId: 'object:ot-device',
    })
  })

  it('数据集没声明主键时报错', () => {
    const noKey = { ...DEVICE_DATASET, primaryKeyColumns: [] }
    const datasets = [noKey, LINE_DATASET]
    const built = buildCanvas(workspace(), datasets)
    const plan = savePlan(built.nodes, built.edges, { datasets })
    expect(plan.issues).toContainEqual({
      title: '设备',
      detail: '数据集「设备台账」没有声明主键，不能保存对象映射',
      nodeId: 'object:ot-device',
    })
  })

  it('存在类型不兼容的连线时报错', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const broken = built.edges.map((edge) => (edge.targetHandle === 'run_hours' ? { ...edge, sourceHandle: 'device_name' } : edge))
    const plan = savePlan(built.nodes, broken)
    expect(plan.issues.some((issue) => issue.detail.includes('类型不兼容'))).toBe(true)
  })

  it('胖关系写成 edgeDatasetId，关系属性取边数据集的列', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = [...built.nodes, createDatasetNode(EDGE_DATASET, { x: 0, y: 0 })]
    const edges = replaceRelationEdges(built, [
      wire(nodes, { source: 'dataset:ds-manual-parts', sourceHandle: 'order_no', target: 'relation:lt-line-device', targetHandle: REL_SOURCE }),
      wire(nodes, { source: 'dataset:ds-manual-parts', sourceHandle: 'part_no', target: 'relation:lt-line-device', targetHandle: REL_TARGET }),
      wire(nodes, { source: 'dataset:ds-manual-parts', sourceHandle: 'installed_at', target: 'relation:lt-line-device', targetHandle: 'installed_at' }),
    ])
    const plan = savePlan(nodes, edges)
    expect(plan.issues).toEqual([])
    const link = plan.linkMappings.find((item) => item.linkTypeId === 'lt-line-device')!
    expect(link).toMatchObject({
      edgeDatasetId: 'ds-manual-parts', srcDatasetId: 'ds-line', tgtDatasetId: 'ds-device', srcKey: 'order_no', tgtKey: 'part_no',
    })
    expect(link.fieldMapping).toEqual({ installed_at: 'installed_at' })
  })

  it('关系属性要从外键所在的数据集连线', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = [...built.nodes, createDatasetNode(EDGE_DATASET, { x: 0, y: 0 })]
    const edges = replaceRelationEdges(built, [
      wire(nodes, { source: 'dataset:ds-line', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_SOURCE }),
      wire(nodes, { source: 'dataset:ds-device', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_TARGET }),
      wire(nodes, { source: 'dataset:ds-manual-parts', sourceHandle: 'installed_at', target: 'relation:lt-line-device', targetHandle: 'installed_at' }),
    ])
    const plan = savePlan(nodes, edges)
    expect(plan.issues).toContainEqual({ title: '产线设备', detail: '关系属性要从外键所在的数据集连线', nodeId: 'relation:lt-line-device' })
  })

  it('画不出来的已有映射原样保留', () => {
    const orphan: OntologyMapping = { ...DEVICE_MAPPING, id: 'map-orphan', curatedDatasetId: 'ds-gone', targetObjectTypeId: null, entityClass: 'mystery' }
    const ws = workspace({ mappings: [DEVICE_MAPPING, LINE_MAPPING, orphan] })
    const built = buildCanvas(ws, DATASETS)
    const plan = savePlan(built.nodes, built.edges, { workspace: ws })
    expect(plan.mappings.map((item) => item.id)).toEqual(['map-device', 'map-line', 'map-orphan'])
  })

  it('已有映射保持原顺序', () => {
    const ws = workspace({ mappings: [LINE_MAPPING, DEVICE_MAPPING] })
    const built = buildCanvas(ws, DATASETS)
    const plan = savePlan(built.nodes, built.edges, { workspace: ws })
    expect(plan.mappings.map((item) => item.id)).toEqual(['map-line', 'map-device'])
  })

  it('自动灌入开关写进 fieldMapping 隐藏键', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(built.nodes, built.edges, { autoApply: new Set(['ds-device', 'ds-line']) })
    expect(plan.mappings.every((item) => item.fieldMapping.__auto_apply_on_review__ === true)).toBe(true)
  })

  it('移除关系节点后对应的关系映射被删除', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(
      built.nodes.filter((node) => node.id !== 'relation:lt-line-device'),
      built.edges.filter((edge) => edge.target !== 'relation:lt-line-device'),
    )
    expect(plan.issues).toEqual([])
    expect(plan.linkMappings).toEqual([])
    expect(plan.mappings).toHaveLength(2)
  })
})

describe('visibleFieldMapping', () => {
  it('过滤隐藏键与非字符串值', () => {
    expect(visibleFieldMapping({ a: 'x', __primary_key__: 'y', c: true })).toEqual({ a: 'x' })
  })
})

describe('referencedDatasetIds', () => {
  it('收集对象映射与关系映射引用的数据集', () => {
    expect([...referencedDatasetIds(workspace())].sort()).toEqual(['ds-device', 'ds-line'])
  })
})

describe('layoutKey', () => {
  it('布局键带 l2: 前缀，saveLayout 才接受', () => {
    expect(layoutKey('dataset:ds-device')).toBe('l2:mapping:dataset:ds-device')
  })
})
