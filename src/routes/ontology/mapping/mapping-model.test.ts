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
  createDatasetNode,
  createEdge,
  describeEdge,
  edgeTrace,
  edgeIssue,
  focusToNodeId,
  layoutKey,
  layoutPositions,
  nextLanePosition,
  persistableNodeIds,
  planMappingSave,
  referencedDatasetIds,
  targetProgress,
  traceState,
  unconfiguredCounts,
  validateConnection,
  visibleFieldMapping,
  type MappingDataset,
  type MappingEdge,
  type MappingNode,
  type MappingWorkspaceInput,
} from './mapping-model'

// ---------- 夹具 ----------

function property(name: string, type: PropertyType = 'string', extra: Partial<OntologyProperty> = {}): OntologyProperty {
  return { id: `prop-${name}`, name, display_name: name, type, required: false, source: 'stored', ...extra }
}

const DEVICE: ObjectType = {
  id: 'ot-device', name: 'equipment', display_name: '设备', primary_key: 'device_code',
  created_at: '', updated_at: '',
  properties: [
    property('device_code', 'string', { required: true }),
    property('device_name'),
    property('run_hours', 'number'),
    property('health', 'number', { source: 'computed', function_id: 'fn-health' }),
  ],
}

const LINE: ObjectType = {
  id: 'ot-line', name: 'production_line', display_name: '产线', primary_key: 'line_code',
  created_at: '', updated_at: '',
  properties: [property('line_code', 'string', { required: true }), property('line_name')],
}

const LINE_DEVICE: LinkType = {
  id: 'lt-line-device', name: 'line_has_device', display_name: '产线设备',
  source_object_type_id: 'ot-line', target_object_type_id: 'ot-device', cardinality: 'one-to-many',
  properties: [property('installed_at', 'datetime')],
  created_at: '', updated_at: '',
}

function column(name: string, type: DatasetSchemaColumn['type'] = 'string', isKey = false): DatasetSchemaColumn {
  return { name, display_name: name, type, nullable: true, is_primary_key: isKey, sample_values: [] }
}

const DEVICE_DATASET: MappingDataset = {
  id: 1, name: '设备台账', source: 'curated', reviewStatus: 'approved', rows: 10,
  primaryKeyColumns: ['device_code'],
  columns: [column('device_code', 'string', true), column('device_name'), column('run_hours', 'integer'), column('line_code')],
}

const LINE_DATASET: MappingDataset = {
  id: 2, name: '产线主数据', source: 'curated', reviewStatus: 'approved', rows: 3,
  primaryKeyColumns: ['line_code'],
  columns: [column('line_code', 'string', true), column('line_name')],
}

const EDGE_DATASET: MappingDataset = {
  id: 3, name: '工单领料明细', source: 'manual', reviewStatus: null, rows: 5,
  primaryKeyColumns: ['order_no', 'part_no'],
  columns: [column('order_no'), column('part_no'), column('qty', 'integer'), column('installed_at', 'timestamp')],
}

const DATASETS = [DEVICE_DATASET, LINE_DATASET, EDGE_DATASET]

const DEVICE_MAPPING: OntologyMapping = {
  id: 'map-device', curated_dataset_id: 1, entity_class: 'equipment',
  field_mapping: {
    device_code: 'device_code',
    device_name: 'device_name',
    run_hours: 'run_hours',
    __primary_key__: 'device_code',
    __auto_apply_on_review__: true,
    __applied_dataset_version_id__: 103,
  },
  target_object_type_id: 'ot-device', status: 'active', confidence: 1,
}

const LINE_MAPPING: OntologyMapping = {
  id: 'map-line', curated_dataset_id: 2, entity_class: 'production_line',
  field_mapping: { line_code: 'line_code', __primary_key__: 'line_code' },
  target_object_type_id: 'ot-line', status: 'active', confidence: 1,
}

const LINE_DEVICE_LINK: OntologyLinkMapping = {
  id: 'lm-line-device', src_dataset_id: 2, tgt_dataset_id: 1, edge_dataset_id: null,
  relation_type: 'line_has_device', src_key: 'line_code', tgt_key: 'line_code', link_type_id: 'lt-line-device',
  status: 'active', field_mapping: { __auto_apply_on_review__: true },
}

function workspace(extra: Partial<MappingWorkspaceInput> = {}): MappingWorkspaceInput {
  return {
    object_types: [DEVICE, LINE],
    link_types: [LINE_DEVICE],
    mappings: [DEVICE_MAPPING, LINE_MAPPING],
    link_mappings: [LINE_DEVICE_LINK],
    canvas_layout: {},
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
      'dataset:1', 'dataset:2', 'object:ot-device', 'object:ot-line', 'relation:lt-line-device',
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
    expect(built.autoApply.has(1)).toBe(true)
    expect(built.autoApply.has(2)).toBe(false)

    const partial = buildCanvas(workspace({ link_mappings: [{ ...LINE_DEVICE_LINK, field_mapping: {} }] }), DATASETS)
    expect(partial.autoApply.has(1)).toBe(false)
  })

  it('人工数据集看 __auto_apply_on_version__', () => {
    const manualMapping: OntologyMapping = {
      ...DEVICE_MAPPING, id: 'map-manual', curated_dataset_id: 3, target_object_type_id: 'ot-device',
      field_mapping: { device_code: 'order_no', __primary_key__: 'order_no', __auto_apply_on_version__: true },
    }
    const built = buildCanvas(workspace({ mappings: [manualMapping], link_mappings: [] }), DATASETS)
    expect(built.autoApply.has(3)).toBe(true)
  })

  it('没有保存过位置时排三列：数据集最左，关系最右', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const x = (id: string) => built.nodes.find((node) => node.id === id)!.position.x
    expect(x('dataset:1')).toBeLessThan(x('object:ot-device'))
    expect(x('object:ot-device')).toBeLessThan(x('relation:lt-line-device'))
  })

  it('有保存的布局时优先用保存的位置', () => {
    const built = buildCanvas(workspace({ canvas_layout: { [`${LAYOUT_KEY_PREFIX}dataset:1`]: { x: 11, y: 22 } } }), DATASETS)
    expect(built.nodes.find((item) => item.id === 'dataset:1')!.position).toEqual({ x: 11, y: 22 })
  })

  it('引用了资产列表外数据集的映射不上画布', () => {
    const built = buildCanvas(workspace({ mappings: [DEVICE_MAPPING], link_mappings: [] }), [LINE_DATASET])
    expect(built.nodes).toHaveLength(0)
    expect(built.edges).toHaveLength(0)
  })

  it('关系映射指向的数据集不在列表里时整条关系都不画', () => {
    const built = buildCanvas(workspace(), [LINE_DATASET])
    expect(built.nodes.some((node) => node.id === 'relation:lt-line-device')).toBe(false)
  })

  it('胖关系用边数据集承担两根外键线', () => {
    const fat: OntologyLinkMapping = {
      ...LINE_DEVICE_LINK, edge_dataset_id: 3, src_key: 'order_no', tgt_key: 'part_no',
      field_mapping: { installed_at: 'installed_at', __auto_apply_on_version__: true },
    }
    const built = buildCanvas(workspace({ link_mappings: [fat] }), DATASETS)
    const edges = built.edges.filter((edge) => edge.target === 'relation:lt-line-device')
    expect(edges).toHaveLength(3)
    expect(edges.every((edge) => edge.source === 'dataset:3')).toBe(true)
    expect(built.autoApply.has(3)).toBe(true)
  })
})

// ---------- 历史映射补齐稳定身份列 ----------

describe('primaryKeyMigrations', () => {
  /** 早期保存的对象映射：主键属性有连线，但 field_mapping 里没有 __primary_key__。 */
  const LEGACY_DEVICE: OntologyMapping = {
    ...DEVICE_MAPPING,
    field_mapping: { device_code: 'device_code', device_name: 'device_name', __auto_apply_on_review__: true },
  }

  it('已写了 __primary_key__ 的映射不计数', () => {
    expect(buildCanvas(workspace(), DATASETS).primaryKeyMigrations).toBe(0)
  })

  it('缺 __primary_key__ 但主键属性有连线的对象映射计入', () => {
    const legacyLine: OntologyMapping = { ...LINE_MAPPING, field_mapping: { line_code: 'line_code' } }
    expect(buildCanvas(workspace({ mappings: [LEGACY_DEVICE, legacyLine] }), DATASETS).primaryKeyMigrations).toBe(2)
  })

  it('主键属性没有连线的不计入（推不出稳定身份列，保存时另行报错）', () => {
    const noKeyEdge: OntologyMapping = { ...DEVICE_MAPPING, field_mapping: { device_name: 'device_name' } }
    expect(buildCanvas(workspace({ mappings: [noKeyEdge, LINE_MAPPING] }), DATASETS).primaryKeyMigrations).toBe(0)
  })

  it('画不上画布的映射不计入', () => {
    const built = buildCanvas(workspace({ mappings: [LEGACY_DEVICE], link_mappings: [] }), [LINE_DATASET])
    expect(built.primaryKeyMigrations).toBe(0)
  })

  it('保存时按主键连线补上 __primary_key__，其余隐藏键保留', () => {
    const ws = workspace({ mappings: [LEGACY_DEVICE, LINE_MAPPING] })
    const built = buildCanvas(ws, DATASETS)
    const plan = planMappingSave({ workspace: ws, datasets: DATASETS, nodes: built.nodes, edges: built.edges, autoApply: built.autoApply, newId })
    expect(plan.issues).toEqual([])
    const device = plan.mappings.find((item) => item.id === 'map-device')!
    expect(device.field_mapping).toEqual({
      device_code: 'device_code',
      device_name: 'device_name',
      __primary_key__: 'device_code',
      __auto_apply_on_review__: true,
    })
    // 补齐后再加载就不再提示
    expect(buildCanvas({ ...ws, mappings: plan.mappings }, DATASETS).primaryKeyMigrations).toBe(0)
  })
})

// ---------- 数据集列表 ----------

describe('buildMappingDatasets', () => {
  const curated: CuratedDataset[] = [
    { id: 11, name: 'A', status: 'approved', row_count: 1, quality_score: 90, primary_key: 'id', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
    { id: 12, name: 'B', status: 'pending_review', row_count: 1, quality_score: 80, primary_key: '', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
  ]
  const overview: DatasetOverviewItem[] = [
    { id: 14, name: 'M', raw_name: 'm', kind: 'manual', primary_key: 'k', source: 'manual', connection_name: '', version_count: 1, latest_version_no: 1, rowcount: 3, consumers: [], created_at: null, updated_at: null },
    { id: 15, name: 'S', raw_name: 's', kind: 'raw', primary_key: 'k', source: 'sync', connection_name: 'MES', version_count: 1, latest_version_no: 1, rowcount: 3, consumers: [], created_at: null, updated_at: null },
  ]

  it('只保留成品与人工数据集，未审核的成品仅在已被引用时出现', () => {
    expect(buildMappingDatasets(curated, overview, new Set()).map((item) => item.id)).toEqual([11, 14])
    expect(buildMappingDatasets(curated, overview, new Set([12])).map((item) => item.id)).toEqual([11, 12, 14])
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
    expect(validateConnection({ source: 'dataset:1', sourceHandle: 'device_name', target: 'object:ot-device', targetHandle: 'device_name' }, nodes, [])).toBeNull()
  })

  it('方向不对：对象连到数据集', () => {
    expect(validateConnection({ source: 'object:ot-device', sourceHandle: 'device_name', target: 'dataset:1', targetHandle: 'device_name' }, nodes, []))
      .toEqual({ tone: 'warn', text: '请从左侧数据字段连接到右侧本体属性。' })
  })

  it('类型不兼容时给出两端类型', () => {
    expect(validateConnection({ source: 'dataset:1', sourceHandle: 'device_name', target: 'object:ot-device', targetHandle: 'run_hours' }, nodes, []))
      .toEqual({ tone: 'bad', text: '类型不兼容：device_name（文本）不能连接到 run_hours（数字）。' })
  })

  it('目标属性已被占用', () => {
    expect(validateConnection({ source: 'dataset:2', sourceHandle: 'line_code', target: 'object:ot-device', targetHandle: 'device_code' }, nodes, built.edges))
      .toEqual({ tone: 'warn', text: '该本体属性已经建立映射，请先删除原连线。' })
  })

  it('同一字段不能重复连到同一元素', () => {
    const edges = [{ source: 'dataset:1', sourceHandle: 'line_code', target: 'object:ot-device', targetHandle: 'device_code' }]
    expect(validateConnection({ source: 'dataset:1', sourceHandle: 'line_code', target: 'object:ot-device', targetHandle: 'device_name' }, nodes, edges))
      .toEqual({ tone: 'warn', text: '同一数据字段不能重复映射到同一个本体元素。' })
  })

  it('字段或属性不存在时按类型不兼容提示（同参考）', () => {
    expect(validateConnection({ source: 'dataset:1', sourceHandle: 'nope', target: 'object:ot-device', targetHandle: 'device_name' }, nodes, []))
      .toEqual({ tone: 'bad', text: '类型不兼容：源字段（文本）不能连接到 device_name（文本）。' })
  })

  it('关系外键端口按端点主键属性判定类型', () => {
    expect(validateConnection({ source: 'dataset:1', sourceHandle: 'device_code', target: 'relation:lt-line-device', targetHandle: REL_TARGET }, nodes, [])).toBeNull()
    expect(validateConnection({ source: 'dataset:1', sourceHandle: 'run_hours', target: 'relation:lt-line-device', targetHandle: REL_TARGET }, nodes, []))
      .toEqual({ tone: 'bad', text: '类型不兼容：run_hours（数字）不能连接到 device_code（文本）。' })
  })
})

describe('edgeIssue', () => {
  it('文案同参考：端点、字段、属性缺失与类型不兼容', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = nodeById(built.nodes)
    const base = { source: 'dataset:1', sourceHandle: 'device_name', target: 'object:ot-device', targetHandle: 'device_name' }
    expect(edgeIssue(base, nodes)).toBeNull()
    expect(edgeIssue({ ...base, target: 'object:gone' }, nodes)).toBe('映射端点已不存在')
    expect(edgeIssue({ ...base, sourceHandle: 'gone' }, nodes)).toBe('数据资产字段已不存在或结构暂不可用')
    expect(edgeIssue({ ...base, targetHandle: 'gone' }, nodes)).toBe('本体目标属性已不存在')
    expect(edgeIssue({ ...base, targetHandle: 'run_hours' }, nodes)).toBe('源字段与目标属性类型不兼容')
  })
})

describe('describeEdge / focusToNodeId', () => {
  it('连线标签用列名和属性显示名', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const edge = built.edges.find((item) => item.targetHandle === 'device_name')!
    expect(describeEdge(edge, nodeById(built.nodes))).toBe('device_name → device_name')
    // 同参考：关系外键端口显示端点对象的主键属性
    const relationEdge = built.edges.find((item) => item.targetHandle === REL_SOURCE)!
    expect(describeEdge(relationEdge, nodeById(built.nodes))).toBe('line_code → line_code')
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

describe('连线追踪', () => {
  it('连线详情：数据集名·列 → 本体元素名·属性', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const edge = built.edges.find((item) => item.target === 'object:ot-device' && item.targetHandle === 'run_hours')!
    expect(edgeTrace(edge, nodeById(built.nodes))).toEqual({
      sourceName: '设备台账', sourceField: 'run_hours', targetName: '设备', targetField: 'run_hours', relation: false, issue: null,
    })
    const relationEdge = built.edges.find((item) => item.targetHandle === REL_TARGET)!
    expect(edgeTrace(relationEdge, nodeById(built.nodes))).toMatchObject({
      sourceName: '设备台账', sourceField: 'line_code', targetName: '产线设备', targetField: 'device_code', relation: true,
    })
  })

  it('异常连线带上原因', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const broken = { id: 'x', source: 'dataset:1', sourceHandle: 'device_name', target: 'object:ot-device', targetHandle: 'run_hours' }
    expect(edgeTrace(broken, nodeById(built.nodes)).issue).toContain('类型不兼容')
  })

  it('悬停或选中的连线优先，其次是聚焦节点，都没有时显示图例', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const byId = nodeById(built.nodes)
    const edge = built.edges[0]!
    expect(traceState(edge.id, 'object:ot-line', byId, built.edges)).toMatchObject({ kind: 'edge', detail: { sourceField: edge.sourceHandle } })
    // 设备台账：3 根字段线 + 关系目标端外键
    expect(traceState(null, 'dataset:1', byId, built.edges)).toEqual({ kind: 'node', name: '设备台账', edgeCount: 4 })
    expect(traceState(null, 'object:ot-device', byId, built.edges)).toEqual({ kind: 'node', name: '设备', edgeCount: 3 })
    expect(traceState(null, null, byId, built.edges)).toEqual({ kind: 'idle' })
    // 连线或节点已被删掉时回到图例
    expect(traceState('gone', 'object:gone', byId, built.edges)).toEqual({ kind: 'idle' })
  })
})

describe('unconfiguredCounts', () => {
  const extra: ObjectType = { ...LINE, id: 'ot-extra', name: 'extra', display_name: '未配置对象' }
  const extraLink: LinkType = { ...LINE_DEVICE, id: 'lt-extra', name: 'extra_link', display_name: '未配置关系' }

  it('按标签分开计：不在画布上、也没有已保存映射的才算', () => {
    const ws = workspace({ object_types: [DEVICE, LINE, extra], link_types: [LINE_DEVICE, extraLink] })
    expect(unconfiguredCounts(ws, new Set())).toEqual({ object: 1, relation: 1 })
    expect(unconfiguredCounts(ws, new Set(['object:ot-extra']))).toEqual({ object: 0, relation: 1 })
    expect(unconfiguredCounts(ws, new Set(['relation:lt-extra']))).toEqual({ object: 1, relation: 0 })
  })

  it('已保存的映射即使画布清空也算已配置', () => {
    expect(unconfiguredCounts(workspace(), new Set())).toEqual({ object: 0, relation: 0 })
    expect(unconfiguredCounts(workspace({ mappings: [], link_mappings: [] }), new Set())).toEqual({ object: 2, relation: 1 })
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
    expect(positions.get('dataset:1')!.x).toBeLessThan(positions.get('object:ot-device')!.x)
  })

  it('新节点落在本列最下方', () => {
    const built = buildCanvas(workspace(), DATASETS)
    expect(nextLanePosition(built.nodes, 'dataset').y).toBeGreaterThan(0)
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
  it('原样保存已加载的画布：主键列与自动灌入开关保留，运行态回填的隐藏键不带回', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(built.nodes, built.edges, { autoApply: built.autoApply })
    expect(plan.issues).toEqual([])
    const device = plan.mappings.find((item) => item.id === 'map-device')!
    expect(device.field_mapping).toEqual({
      device_code: 'device_code',
      device_name: 'device_name',
      run_hours: 'run_hours',
      __primary_key__: 'device_code',
      __auto_apply_on_review__: true,
    })
    expect(plan.linkMappings.find((item) => item.id === 'lm-line-device')).toMatchObject({
      src_dataset_id: 2, tgt_dataset_id: 1, src_key: 'line_code', tgt_key: 'line_code', relation_type: 'line_has_device',
    })
  })

  it('载荷同参考：entity_class 写对象名、status 写 draft、confidence 写 1，relation_type 写关系名', () => {
    const legacy: OntologyMapping = {
      ...DEVICE_MAPPING, entity_class: '旧实体类', status: 'active', confidence: 0.6,
      field_mapping: { ...DEVICE_MAPPING.field_mapping, __last_apply_error__: '旧错误', __custom__: 'x' },
    }
    const legacyLink: OntologyLinkMapping = { ...LINE_DEVICE_LINK, relation_type: '旧关系名', status: 'active' }
    const ws = workspace({ mappings: [legacy, LINE_MAPPING], link_mappings: [legacyLink] })
    const built = buildCanvas(ws, DATASETS)
    const plan = savePlan(built.nodes, built.edges, { workspace: ws, autoApply: built.autoApply })
    expect(plan.issues).toEqual([])
    const device = plan.mappings.find((item) => item.id === 'map-device')!
    expect(device).toMatchObject({ entity_class: 'equipment', status: 'draft', confidence: 1, target_object_type_id: 'ot-device' })
    expect(Object.keys(device.field_mapping).filter((key) => key.startsWith('__')).sort()).toEqual(['__auto_apply_on_review__', '__primary_key__'])
    expect(plan.linkMappings[0]).toMatchObject({ id: 'lm-line-device', relation_type: 'line_has_device', status: 'draft' })
  })

  it('新连线写成 field_mapping，新对象映射分配新 id', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = built.nodes
    const edges = [
      ...built.edges.filter((edge) => edge.target !== 'object:ot-line'),
      wire(nodes, { source: 'dataset:2', sourceHandle: 'line_code', target: 'object:ot-line', targetHandle: 'line_code' }),
    ]
    const plan = savePlan(nodes, edges, { workspace: workspace({ mappings: [DEVICE_MAPPING] }) })
    expect(plan.issues).toEqual([])
    expect(plan.mappings.map((item) => item.id)).toContain('map-device')
    const line = plan.mappings.find((item) => item.curated_dataset_id === 2)!
    expect(line.id).toMatch(/^map-new-/)
    expect(line).toMatchObject({ target_object_type_id: 'ot-line', entity_class: 'production_line' })
    expect(line.field_mapping.__primary_key__).toBe('line_code')
  })

  it('关系只连了一端外键就报错并指向关系节点', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(built.nodes, built.edges.filter((edge) => edge.targetHandle !== REL_TARGET))
    expect(plan.issues).toEqual([{ title: '产线设备', detail: '实体关系必须同时配置源对象外键和目标对象外键。', nodeId: 'relation:lt-line-device' }])
    expect(plan.mappings).toEqual([])
  })

  it('外键所在数据集没有映射到端对象时提示', () => {
    const built = buildCanvas(workspace(), DATASETS)
    // 瘦关系：外键分别来自两个数据集，但源端数据集映射的是设备而不是产线
    const edges = replaceRelationEdges(built, [
      wire(built.nodes, { source: 'dataset:1', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_SOURCE }),
      wire(built.nodes, { source: 'dataset:2', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_TARGET }),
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
      detail: '请将数据字段连接到主键属性「device_code」，用于生成稳定对象身份。',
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
      detail: '数据集「设备台账」尚未声明资产主键，不能保存对象映射。',
      nodeId: 'object:ot-device',
    })
  })

  it('异常连线合并成一条问题（同参考），定位到第一条异常连线的本体元素', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const broken = built.edges.map((edge) => {
      if (edge.targetHandle === 'run_hours') return { ...edge, sourceHandle: 'device_name' }
      if (edge.targetHandle === 'device_name') return { ...edge, sourceHandle: 'gone' }
      return edge
    })
    const plan = savePlan(built.nodes, broken)
    expect(plan.issues).toEqual([{
      title: '字段类型不兼容',
      detail: '存在 2 条历史或草稿连线类型不一致，请删除后重新连接。',
      nodeId: 'object:ot-device',
    }])
  })

  it('问题顺序同参考：关系 → 异常连线 → 对象', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const edges = built.edges
      .filter((edge) => edge.targetHandle !== REL_TARGET && !(edge.target === 'object:ot-device' && edge.targetHandle === 'device_code'))
      .map((edge) => (edge.targetHandle === 'run_hours' ? { ...edge, sourceHandle: 'device_name' } : edge))
    const plan = savePlan(built.nodes, edges)
    expect(plan.issues.map((issue) => issue.title)).toEqual(['产线设备', '字段类型不兼容', '设备'])
  })

  it('胖关系写成 edge_dataset_id，关系属性取边数据集的列', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = [...built.nodes, createDatasetNode(EDGE_DATASET, { x: 0, y: 0 })]
    const edges = replaceRelationEdges(built, [
      wire(nodes, { source: 'dataset:3', sourceHandle: 'order_no', target: 'relation:lt-line-device', targetHandle: REL_SOURCE }),
      wire(nodes, { source: 'dataset:3', sourceHandle: 'part_no', target: 'relation:lt-line-device', targetHandle: REL_TARGET }),
      wire(nodes, { source: 'dataset:3', sourceHandle: 'installed_at', target: 'relation:lt-line-device', targetHandle: 'installed_at' }),
    ])
    const plan = savePlan(nodes, edges)
    expect(plan.issues).toEqual([])
    const link = plan.linkMappings.find((item) => item.link_type_id === 'lt-line-device')!
    expect(link).toMatchObject({
      edge_dataset_id: 3, src_dataset_id: 2, tgt_dataset_id: 1, src_key: 'order_no', tgt_key: 'part_no',
    })
    expect(link.field_mapping).toEqual({ installed_at: 'installed_at' })
  })

  it('关系属性要从外键所在的数据集连线', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const nodes = [...built.nodes, createDatasetNode(EDGE_DATASET, { x: 0, y: 0 })]
    const edges = replaceRelationEdges(built, [
      wire(nodes, { source: 'dataset:2', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_SOURCE }),
      wire(nodes, { source: 'dataset:1', sourceHandle: 'line_code', target: 'relation:lt-line-device', targetHandle: REL_TARGET }),
      wire(nodes, { source: 'dataset:3', sourceHandle: 'installed_at', target: 'relation:lt-line-device', targetHandle: 'installed_at' }),
    ])
    const plan = savePlan(nodes, edges)
    expect(plan.issues).toContainEqual({ title: '产线设备', detail: '关系属性要从外键所在的数据集连线', nodeId: 'relation:lt-line-device' })
  })

  it('画不出来的已有映射原样保留', () => {
    const orphan: OntologyMapping = { ...DEVICE_MAPPING, id: 'map-orphan', curated_dataset_id: 99, target_object_type_id: null, entity_class: 'mystery' }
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

  it('自动灌入开关写进 field_mapping 隐藏键', () => {
    const built = buildCanvas(workspace(), DATASETS)
    const plan = savePlan(built.nodes, built.edges, { autoApply: new Set([1, 2]) })
    expect(plan.mappings.every((item) => item.field_mapping.__auto_apply_on_review__ === true)).toBe(true)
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
    expect([...referencedDatasetIds(workspace())].sort((a, b) => a - b)).toEqual([1, 2])
  })
})

describe('layoutKey', () => {
  it('布局键带 l2: 前缀，saveLayout 才接受', () => {
    expect(layoutKey('dataset:1')).toBe('l2:mapping:dataset:1')
  })
})

describe('persistableNodeIds / layoutPositions', () => {
  it('只收已保存映射引用到的数据集、对象和关系', () => {
    const fat: OntologyLinkMapping = { ...LINE_DEVICE_LINK, edge_dataset_id: 3 }
    expect([...persistableNodeIds(workspace({ link_mappings: [fat] }))].sort()).toEqual([
      'dataset:1', 'dataset:2', 'dataset:3', 'object:ot-device', 'object:ot-line', 'relation:lt-line-device',
    ])
    expect(persistableNodeIds(workspace({ mappings: [], link_mappings: [] })).size).toBe(0)
  })

  it('还没存过连线的草稿节点不写位置，坐标取整并带 l2:mapping: 前缀', () => {
    const built = buildCanvas(workspace({ mappings: [LINE_MAPPING], link_mappings: [] }), DATASETS)
    const nodes = [
      ...built.nodes.map((node) => ({ ...node, position: { x: 10.4, y: 20.6 } })),
      createDatasetNode(DEVICE_DATASET, { x: 1, y: 2 }),
    ]
    const positions = layoutPositions(nodes, persistableNodeIds(workspace({ mappings: [LINE_MAPPING], link_mappings: [] })))
    expect(positions).toEqual({
      'l2:mapping:dataset:2': { x: 10, y: 21 },
      'l2:mapping:object:ot-line': { x: 10, y: 21 },
    })
  })
})
