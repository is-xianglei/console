import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CuratedDataset,
  DatasetOverviewItem,
  DatasetSchemaColumn,
  DatasetVersionItem,
  LinkType,
  ObjectType,
  OntologyLinkMapping,
  OntologyMapping,
  OntologyProperty,
} from '@/interfaces/ontology/model'
import {
  buildChainModel,
  buildDatasetBase,
  buildRows,
  collectNeighborhood,
  filterRows,
  formatCount,
  formatFullDateTime,
  formatSelection,
  formatShortDateTime,
  isHiddenMappingKey,
  isReviewIssue,
  layoutChain,
  linkMappingForType,
  matchAppliedVersion,
  normalizeCuratedStatus,
  normalizeType,
  parseSelection,
  qualityPercent,
  readSessionFilter,
  readSessionSearch,
  readSessionView,
  referencedDatasetIds,
  resolveChainNodeClick,
  resolveMappingTargetId,
  resolveRowStatus,
  summarize,
  toMappingColumns,
  toVersionRefs,
  typesCompatible,
  userFieldMapping,
  worstReviewState,
  writeSessionFilter,
  writeSessionSearch,
  writeSessionView,
  type MappingDataset,
  type MappingRow,
} from './mapping-model'

// ---------- 构造器 ----------

function property(
  name: string,
  type: OntologyProperty['type'],
  extra: Partial<OntologyProperty> = {},
): OntologyProperty {
  return {
    id: `prop-${name}`,
    name,
    displayName: name === 'amount' ? '金额' : name,
    type,
    required: false,
    source: 'stored',
    ...extra,
  }
}

function objectType(id: string, name: string, properties: OntologyProperty[]): ObjectType {
  return {
    id,
    name,
    displayName: name,
    primaryKey: properties[0]?.name ?? 'id',
    properties,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function linkType(id: string, name: string, properties: OntologyProperty[] = []): LinkType {
  return {
    id,
    name,
    displayName: `${name}关系`,
    sourceObjectTypeId: 'ot-a',
    targetObjectTypeId: 'ot-b',
    cardinality: 'one-to-many',
    properties,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function objectMapping(target: string | null, fields: Record<string, string | boolean>, id = 'map-1'): OntologyMapping {
  return {
    id,
    curatedDatasetId: 'ds-1',
    entityClass: 'entity',
    fieldMapping: fields,
    targetObjectTypeId: target,
    status: 'active',
    confidence: 1,
  }
}

function linkMapping(fields: Record<string, string | boolean> = {}, id = 'lm-1'): OntologyLinkMapping {
  return {
    id,
    srcDatasetId: 'ds-1',
    tgtDatasetId: 'ds-2',
    edgeDatasetId: null,
    relationType: 'uses',
    srcKey: 'source_id',
    tgtKey: 'target_id',
    status: 'active',
    linkTypeId: 'lt-1',
    fieldMapping: fields,
  }
}

function dataset(id: string, overrides: Partial<MappingDataset> = {}): MappingDataset {
  return {
    id,
    name: `数据集 ${id}`,
    rows: 100,
    quality: 96,
    source: 'curated',
    sourceLabel: '成品数据集',
    review: 'approved',
    columns: [],
    ...overrides,
  }
}

function column(name: string, type: string): DatasetSchemaColumn {
  return { name, display_name: name, type: type as DatasetSchemaColumn['type'], nullable: true, is_primary_key: false, sample_values: [] }
}

function rowOf(overrides: Partial<MappingRow> = {}): MappingRow {
  return {
    key: 'object:ot-a',
    mappingId: 'map-1',
    selection: { kind: 'object', id: 'ot-a' },
    kind: 'object',
    name: '对象 A',
    technicalName: 'object_a',
    datasets: [dataset('ds-1')],
    datasetIds: ['ds-1'],
    appliedVersionByDataset: {},
    mappingExists: true,
    mappedFields: 2,
    totalFields: 2,
    instanceCount: 10,
    status: 'ready',
    fieldPairs: [],
    missingFields: [],
    ...overrides,
  }
}

const baseInput = {
  objectTypes: [
    objectType('ot-a', 'object_a', [property('id', 'string'), property('amount', 'number')]),
  ],
  linkTypes: [linkType('lt-1', 'uses')],
  mappings: [objectMapping('ot-a', { id: 'id', amount: 'amount_col' })],
  linkMappings: [linkMapping()],
  datasets: [dataset('ds-1'), dataset('ds-2')],
  objectCounts: new Map([['ot-a', 5]]),
  linkCounts: new Map([['lt-1', 3]]),
}
const baseRows = buildRows(baseInput).rows

// ---------- 类型兼容 ----------

describe('normalizeType / typesCompatible', () => {
  it('把各家类型词表归一到同一族', () => {
    expect(normalizeType('INTEGER')).toBe('number')
    expect(normalizeType('float')).toBe('number')
    expect(normalizeType('decimal(10,2)')).toBe('number')
    expect(normalizeType('timestamp')).toBe('datetime')
    expect(normalizeType('date')).toBe('datetime')
    expect(normalizeType('object')).toBe('json')
    expect(normalizeType(undefined)).toBe('string')
    expect(normalizeType('reference')).toBe('reference')
  })

  it('同族兼容，JSON 可映射到 array', () => {
    expect(typesCompatible('integer', 'number')).toBe(true)
    expect(typesCompatible('timestamp', 'datetime')).toBe(true)
    expect(typesCompatible('json', 'array')).toBe(true)
    expect(typesCompatible('string', 'number')).toBe(false)
    expect(typesCompatible('boolean', 'string')).toBe(false)
  })
})

// ---------- 映射包 ----------

describe('fieldMapping', () => {
  it('剔除隐藏键与布尔值', () => {
    expect(isHiddenMappingKey('__primary_key__')).toBe(true)
    expect(isHiddenMappingKey('device_code')).toBe(false)
    expect(userFieldMapping({
      device_code: 'device_code',
      status: 'run_status',
      __primary_key__: 'device_code',
      __auto_apply_on_review__: true,
    })).toEqual({ device_code: 'device_code', status: 'run_status' })
    expect(userFieldMapping(undefined)).toEqual({})
  })
})

// ---------- 审核态 ----------

describe('审核态', () => {
  it('成品数据集按状态归一，人工数据集恒为 na', () => {
    expect(normalizeCuratedStatus('approved')).toBe('approved')
    expect(normalizeCuratedStatus('rejected')).toBe('rejected')
    expect(normalizeCuratedStatus('pending_review')).toBe('pending_review')
    expect(normalizeCuratedStatus(null)).toBe('pending_review')
    expect(isReviewIssue('approved')).toBe(false)
    expect(isReviewIssue('na')).toBe(false)
    expect(isReviewIssue('pending_review')).toBe(true)
    expect(isReviewIssue('rejected')).toBe(true)
  })

  it('多数据集取最严重状态', () => {
    expect(worstReviewState([dataset('a'), dataset('b', { review: 'pending_review' })])).toBe('pending_review')
    expect(worstReviewState([
      dataset('a', { review: 'pending_review' }),
      dataset('b', { review: 'rejected' }),
    ])).toBe('rejected')
    expect(worstReviewState([dataset('a', { source: 'manual', review: 'na' })])).toBe('na')
    expect(worstReviewState([])).toBe('na')
  })

  it('质量分 0~1 与 0~100 都归一成百分比', () => {
    expect(qualityPercent(0.964)).toBe(96)
    expect(qualityPercent(96.4)).toBe(96)
    expect(qualityPercent(null)).toBeNull()
    expect(qualityPercent(Number.NaN)).toBeNull()
  })
})

describe('buildDatasetBase', () => {
  const curated: CuratedDataset[] = [
    { id: 'ds-approved', name: '已批准', status: 'approved', row_count: 10, quality_score: 90, primary_key: 'id', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
    { id: 'ds-pending', name: '待审核', status: 'pending_review', row_count: 20, quality_score: 88, primary_key: 'id', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
    { id: 'ds-rejected', name: '已驳回', status: 'rejected', row_count: 30, quality_score: 60, primary_key: 'id', producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: null },
  ]
  const overview: DatasetOverviewItem[] = [
    { id: 'ds-manual', name: '人工', raw_name: 'manual', kind: 'manual', primary_key: 'id', source: 'manual', connection_name: '', version_count: 1, latest_version_no: 1, rowcount: 5, consumers: [], created_at: null, updated_at: null },
    { id: 'ds-sync', name: '同步', raw_name: 'sync', kind: 'raw', primary_key: 'id', source: 'sync', connection_name: '', version_count: 1, latest_version_no: 1, rowcount: 7, consumers: [], created_at: null, updated_at: null },
  ]

  it('已批准的成品、被引用的异常成品与人工数据集都在列，同步落地表不出现', () => {
    const list = buildDatasetBase(curated, overview, new Set(['ds-rejected']))
    expect(list.map((item) => item.id)).toEqual(['ds-approved', 'ds-rejected', 'ds-manual'])
    expect(list.find((item) => item.id === 'ds-rejected')?.review).toBe('rejected')
    expect(list.find((item) => item.id === 'ds-manual')?.sourceLabel).toBe('人工数据集')
    expect(list.every((item) => item.columns.length === 0)).toBe(true)
  })

  it('未被引用的待审核成品暂不展示', () => {
    expect(buildDatasetBase(curated, overview, new Set()).map((item) => item.id)).toEqual(['ds-approved', 'ds-manual'])
  })
})

describe('已灌入版本', () => {
  const versions: DatasetVersionItem[] = [
    { id: 'v3', version_no: 3, rowcount: 10, storage_uri: null, processed_at: '2026-01-05T09:07:00.000Z' },
    { id: 'v2', version_no: 2, rowcount: 9, storage_uri: null, processed_at: null },
  ]

  it('按 id 定位，缺失时返回 null', () => {
    const refs = toVersionRefs(versions)
    expect(matchAppliedVersion(refs, 'v3')).toEqual({ versionNo: 3, processedAt: '2026-01-05T09:07:00.000Z' })
    expect(matchAppliedVersion(refs, 'v9')).toBeNull()
    expect(matchAppliedVersion(refs, null)).toBeNull()
    expect(matchAppliedVersion([], 'v3')).toBeNull()
  })

  it('日期格式化容错', () => {
    const iso = new Date(2026, 0, 5, 9, 7).toISOString()
    expect(formatShortDateTime(iso)).toBe('01-05 09:07')
    expect(formatFullDateTime(iso)).toBe('2026-01-05 09:07')
    expect(formatShortDateTime('')).toBe('')
    expect(formatFullDateTime('not-a-date')).toBe('')
  })

  it('数字千分位', () => {
    expect(formatCount(3402)).toBe('3,402')
    expect(formatCount(0)).toBe('0')
    expect(formatCount(null)).toBe('—')
  })
})

// ---------- URL 参数 ----------

describe('element 参数', () => {
  it('只接受 object / relation', () => {
    expect(parseSelection('object:ot-a')).toEqual({ kind: 'object', id: 'ot-a' })
    expect(parseSelection('relation:lt-1')).toEqual({ kind: 'relation', id: 'lt-1' })
    expect(parseSelection('link:lt-1')).toBeNull()
    expect(parseSelection('object:')).toBeNull()
    expect(parseSelection(':x')).toBeNull()
    expect(parseSelection(null)).toBeNull()
    expect(formatSelection({ kind: 'relation', id: 'lt-1' })).toBe('relation:lt-1')
  })
})

// ---------- 行模型 ----------

describe('buildRows · 对象', () => {
  it('字段方向是「属性 → 列」，类型按两侧对照判定', () => {
    const input = {
      ...baseInput,
      datasets: [dataset('ds-1', { columns: toMappingColumns([column('id', 'text'), column('amount_col', 'string')]) })],
      objectCounts: new Map([['ot-a', 4]]),
    }
    const [row] = buildRows(input).objectRows
    expect(row.fieldPairs).toEqual([
      { source: 'id', target: 'id', sourceType: 'text', targetType: 'string', compatible: true },
      { source: 'amount_col', target: '金额', sourceType: 'string', targetType: 'number', compatible: false },
    ])
    expect(row.mappedFields).toBe(2)
    expect(row.totalFields).toBe(2)
    expect(row.missingFields).toEqual([])
    expect(row.status).toBe('type-risk')
    expect(row.instanceCount).toBe(4)
    expect(row.key).toBe('object:ot-a')
    expect(row.name).toBe('object_a')
    expect(row.technicalName).toBe('object_a')
  })

  it('缺字段、无实例、未配置、数据源不可见按优先级判定', () => {
    const properties = [property('id', 'string'), property('amount', 'number'), property('note', 'string')]
    const markdown = { ...baseInput, objectTypes: [objectType('ot-a', 'object_a', properties)] }

    const incomplete = buildRows({
      ...markdown,
      mappings: [objectMapping('ot-a', { id: 'id', amount: 'amount_col' })],
      datasets: [dataset('ds-1', { columns: toMappingColumns([column('id', 'string'), column('amount_col', 'number')]) })],
    }).objectRows[0]
    expect(incomplete.status).toBe('incomplete')
    expect(incomplete.totalFields).toBe(3)
    expect(incomplete.missingFields).toEqual(['note'])

    const noData = buildRows({
      ...markdown,
      mappings: [objectMapping('ot-a', { id: 'id', amount: 'amount_col', note: 'note_col' })],
      datasets: [dataset('ds-1', { columns: toMappingColumns([column('id', 'string'), column('amount_col', 'number'), column('note_col', 'text')]) })],
      objectCounts: new Map(),
    }).objectRows[0]
    expect(noData.status).toBe('no-data')
    expect(noData.instanceCount).toBe(0)

    const unmapped = buildRows({ ...markdown, mappings: [] }).objectRows[0]
    expect(unmapped.status).toBe('unmapped')
    expect(unmapped.mappingExists).toBe(false)
    expect(unmapped.mappingId).toBeNull()
    expect(unmapped.datasets).toEqual([])

    const missingSource = buildRows({
      ...markdown,
      mappings: [objectMapping('ot-a', { id: 'id', amount: 'amount_col' })],
      datasets: [],
    }).objectRows[0]
    expect(missingSource.status).toBe('missing-source')
    expect(missingSource.datasetIds).toEqual(['ds-1'])
    expect(missingSource.datasets).toEqual([])
  })

  it('计算属性不计入字段总数，主键列与隐藏键不作为字段', () => {
    const properties = [
      property('id', 'string'),
      property('amount', 'number'),
      property('derived', 'number', { source: 'computed', functionId: 'fn-1' }),
    ]
    const [row] = buildRows({
      ...baseInput,
      objectTypes: [objectType('ot-a', 'object_a', properties)],
      mappings: [objectMapping('ot-a', { id: 'id', __primary_key__: 'id' })],
      datasets: [dataset('ds-1', { columns: toMappingColumns([column('id', 'string')]) })],
    }).objectRows
    expect(row.totalFields).toBe(2)
    expect(row.mappedFields).toBe(1)
    expect(row.missingFields).toEqual(['金额'])
    expect(row.status).toBe('incomplete')
  })

  it('记录最近灌入的数据集版本', () => {
    const [row] = buildRows({
      ...baseInput,
      mappings: [objectMapping('ot-a', { id: 'id', amount: 'amount_col', __applied_dataset_version_id__: 'ds-1-v3' })],
    }).objectRows
    expect(row.appliedVersionByDataset).toEqual({ 'ds-1': 'ds-1-v3' })
  })

  it('未绑定对象类型时按实体类名回落匹配', () => {
    const mapping = { ...objectMapping(null, { id: 'id' }), entityClass: 'object_a' }
    expect(resolveMappingTargetId(mapping, baseInput.objectTypes)).toBe('ot-a')
    const [row] = buildRows({ ...baseInput, mappings: [mapping] }).objectRows
    expect(row.mappingExists).toBe(true)
  })
})

describe('buildRows · 关系', () => {
  it('关联键与关系属性都进字段对照，总数额外加 2', () => {
    const input = {
      ...baseInput,
      linkTypes: [linkType('lt-1', 'uses', [property('quantity', 'number')])],
      linkMappings: [linkMapping({ quantity: 'qty' })],
      datasets: [
        dataset('ds-1', { columns: toMappingColumns([column('source_id', 'string')]) }),
        dataset('ds-2', { columns: toMappingColumns([column('target_id', 'string'), column('qty', 'integer')]) }),
      ],
    }
    const [row] = buildRows(input).relationRows
    expect(row.key).toBe('relation:lt-1')
    expect(row.kind).toBe('relation')
    expect(row.totalFields).toBe(3)
    expect(row.mappedFields).toBe(3)
    expect(row.fieldPairs[0]).toEqual({ source: 'source_id', target: '源对象关联键' })
    expect(row.fieldPairs[1]).toEqual({ source: 'target_id', target: '目标对象关联键' })
    expect(row.fieldPairs[2]).toMatchObject({ source: 'qty', target: 'quantity', compatible: true })
    expect(row.datasetIds).toEqual(['ds-1', 'ds-2'])
    expect(row.status).toBe('ready')
    expect(row.instanceCount).toBe(3)
  })

  it('胖关系把边数据集算进引用', () => {
    const input = {
      ...baseInput,
      linkMappings: [{ ...linkMapping(), edgeDatasetId: 'ds-3' }],
      datasets: [dataset('ds-1'), dataset('ds-2'), dataset('ds-3')],
    }
    const [row] = buildRows(input).relationRows
    expect(row.datasetIds).toEqual(['ds-3', 'ds-1', 'ds-2'])
    expect(row.appliedVersionByDataset).toEqual({ 'ds-3': null, 'ds-1': null, 'ds-2': null })
  })

  it('未配置关系映射时缺关联键', () => {
    const [row] = buildRows({ ...baseInput, linkMappings: [] }).relationRows
    expect(row.status).toBe('unmapped')
    expect(row.missingFields).toEqual(['源对象关联键', '目标对象关联键'])
  })

  it('按 linkTypeId 优先、关系名回落匹配', () => {
    const type = linkType('lt-9', 'uses')
    const byId = { ...linkMapping(), linkTypeId: 'lt-9' }
    expect(linkMappingForType(type, [byId])).toBe(byId)
    const byName = { ...linkMapping(), linkTypeId: null, relationType: 'uses' }
    expect(linkMappingForType(type, [byName])).toBe(byName)
    expect(linkMappingForType(type, [])).toBeUndefined()
  })
})

describe('resolveRowStatus', () => {
  it('按固定优先级返回', () => {
    const data = [dataset('ds-1')]
    expect(resolveRowStatus(false, ['ds-1'], data, 0, 2, 0, [])).toBe('unmapped')
    expect(resolveRowStatus(true, ['ds-1', 'ds-2'], data, 2, 2, 5, [])).toBe('missing-source')
    expect(resolveRowStatus(true, ['ds-1'], data, 2, 2, 5, [{ source: 'a', target: 'b', compatible: false }])).toBe('type-risk')
    expect(resolveRowStatus(true, ['ds-1'], data, 1, 2, 5, [])).toBe('incomplete')
    expect(resolveRowStatus(true, ['ds-1'], data, 2, 2, 0, [])).toBe('no-data')
    expect(resolveRowStatus(true, ['ds-1'], data, 2, 2, 5, [])).toBe('ready')
  })
})

// ---------- 筛选与汇总 ----------

describe('filterRows', () => {
  const rows: MappingRow[] = [
    rowOf(),
    rowOf({ key: 'object:ot-b', name: '工单', technicalName: 'work_order', status: 'unmapped', mappingExists: false, datasets: [], instanceCount: 0 }),
    rowOf({ key: 'relation:lt-1', kind: 'relation', name: '领用备件', technicalName: 'uses', datasets: [dataset('ds-2', { name: '备件库存' })] }),
  ]

  it('按状态与类型筛选', () => {
    expect(filterRows(rows, 'all', '').length).toBe(3)
    expect(filterRows(rows, 'issue', '').map((row) => row.name)).toEqual(['工单'])
    expect(filterRows(rows, 'object', '').length).toBe(2)
    expect(filterRows(rows, 'relation', '').map((row) => row.name)).toEqual(['领用备件'])
  })

  it('搜索名称、技术名与数据集名，忽略大小写与首尾空格', () => {
    expect(filterRows(rows, 'all', '工单').map((row) => row.key)).toEqual(['object:ot-b'])
    expect(filterRows(rows, 'all', 'WORK_ORDER').map((row) => row.key)).toEqual(['object:ot-b'])
    expect(filterRows(rows, 'all', ' 备件库存 ').map((row) => row.key)).toEqual(['relation:lt-1'])
    expect(filterRows(rows, 'all', '不存在')).toEqual([])
  })
})

describe('summarize', () => {
  it('覆盖率取整数百分比，数据集按成品 / 人工计数', () => {
    const rows: MappingRow[] = [
      rowOf({ mappedFields: 1, totalFields: 3, instanceCount: 100 }),
      rowOf({
        key: 'relation:lt-1',
        kind: 'relation',
        mappedFields: 2,
        totalFields: 3,
        instanceCount: 50,
        datasets: [dataset('ds-2', { source: 'manual', review: 'na' }), dataset('ds-3', { review: 'rejected' })],
      }),
      rowOf({ key: 'object:ot-b', status: 'unmapped', mappingExists: false, datasets: [], mappedFields: 0, totalFields: 2, instanceCount: 0 }),
    ]
    const summary = summarize(rows)
    expect(summary.totalCount).toBe(3)
    expect(summary.readyCount).toBe(2)
    expect(summary.mappedFields).toBe(3)
    expect(summary.totalFields).toBe(8)
    expect(summary.fieldCoverage).toBe(38)
    expect(summary.totalInstances).toBe(150)
    expect(summary.datasetCount).toBe(3)
    expect(summary.curatedCount).toBe(2)
    expect(summary.manualCount).toBe(1)
    expect(summary.reviewIssueCount).toBe(1)
    expect(summary.issueRows.map((row) => row.key)).toEqual(['object:ot-b'])
    expect(summary.issueCounts).toEqual([{ status: 'unmapped', label: '未配置', count: 1 }])
    expect(summary.allHealthy).toBe(false)
  })

  it('字段总数为零时不出现 NaN，全部连通且无审核异常即健康', () => {
    const summary = summarize([rowOf({ mappedFields: 0, totalFields: 0 })])
    expect(summary.fieldCoverage).toBe(0)
    expect(summary.allHealthy).toBe(true)
    expect(summarize([]).allHealthy).toBe(true)
    expect(summarize([]).fieldCoverage).toBe(0)
  })
})

// ---------- 全景 ----------

describe('链路全景', () => {
  const rows: MappingRow[] = [
    rowOf({ key: 'object:ot-a', datasets: [dataset('ds-1'), dataset('ds-2')] }),
    rowOf({ key: 'relation:lt-1', kind: 'relation', datasets: [dataset('ds-2')] }),
    rowOf({ key: 'object:ot-b', mappingExists: false, datasets: [] }),
  ]

  it('只画有映射的数据集到元素链路，数据集节点去重', () => {
    const model = buildChainModel(rows)
    expect(model.mappedCount).toBe(2)
    expect(model.nodes.map((node) => node.id)).toEqual([
      'object:ot-a',
      'dataset:ds-1',
      'dataset:ds-2',
      'relation:lt-1',
    ])
    expect(model.links).toEqual([
      { source: 'dataset:ds-1', target: 'object:ot-a' },
      { source: 'dataset:ds-2', target: 'object:ot-a' },
      { source: 'dataset:ds-2', target: 'relation:lt-1' },
    ])
  })

  it('没有可见链路时 mappedCount 为 0', () => {
    expect(buildChainModel([]).mappedCount).toBe(0)
    expect(buildChainModel([rows[2]]).mappedCount).toBe(0)
  })

  it('两列垂直居中，左列按数据集、右列按元素', () => {
    const model = buildChainModel(rows)
    const layout = layoutChain(model, { columnX: 300, nodeHeight: 60, gap: 10, headerHeight: 40 })
    // 两列都是 2 个节点，等高，直接从头排
    expect(layout.positions['dataset:ds-1']).toEqual({ x: 0, y: 40 })
    expect(layout.positions['dataset:ds-2']).toEqual({ x: 0, y: 110 })
    expect(layout.positions['object:ot-a']).toEqual({ x: 300, y: 40 })
    expect(layout.positions['relation:lt-1']).toEqual({ x: 300, y: 110 })
    expect(layout.height).toBe(40 + 60 * 2 + 10)
  })

  it('矮列相对最高列居中', () => {
    const model = {
      nodes: [
        { id: 'dataset:a', kind: 'dataset' as const },
        { id: 'object:a', kind: 'object' as const },
        { id: 'object:b', kind: 'object' as const },
        { id: 'object:c', kind: 'object' as const },
      ],
      links: [],
      mappedCount: 3,
    }
    const layout = layoutChain(model, { columnX: 300, nodeHeight: 60, gap: 10, headerHeight: 40 })
    // 左列 1 个节点：相对 3 个节点的堆高（200）居中 → 40 + (200 - 60) / 2
    expect(layout.positions['dataset:a']).toEqual({ x: 0, y: 110 })
    expect(layout.positions['object:a']).toEqual({ x: 300, y: 40 })
    expect(layout.positions['object:c']).toEqual({ x: 300, y: 180 })
    expect(layout.height).toBe(240)
  })

  it('空模型高度只含表头', () => {
    expect(layoutChain({ nodes: [], links: [], mappedCount: 0 }, { columnX: 300, nodeHeight: 60, gap: 10, headerHeight: 40 }))
      .toEqual({ positions: {}, height: 40 })
  })

  it('节点点击路由', () => {
    expect(resolveChainNodeClick({ id: 'dataset:ds-1', kind: 'dataset' })).toEqual({ type: 'preview-dataset', id: 'ds-1' })
    expect(resolveChainNodeClick({ id: 'object:ot-a', kind: 'object' })).toEqual({ type: 'select-element', key: 'object:ot-a' })
    expect(resolveChainNodeClick({ id: 'relation:lt-1', kind: 'relation' })).toEqual({ type: 'select-element', key: 'relation:lt-1' })
    expect(resolveChainNodeClick({ id: 'x', kind: 'unknown' })).toBeNull()
    expect(resolveChainNodeClick(undefined)).toBeNull()
  })

  it('上下游取相连两端', () => {
    const model = buildChainModel(rows)
    expect([...collectNeighborhood('object:ot-a', model.links)]).toEqual(['object:ot-a', 'dataset:ds-1', 'dataset:ds-2'])
    expect([...collectNeighborhood('dataset:ds-2', model.links)].sort()).toEqual(['dataset:ds-2', 'object:ot-a', 'relation:lt-1'])
  })
})

// ---------- sessionStorage ----------

describe('会话状态', () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)) },
      removeItem: (key: string) => { values.delete(key) },
      clear: () => values.clear(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('视图 / 筛选 / 搜索词按本体隔离', () => {
    expect(readSessionView('ont-a')).toBe('list')
    writeSessionView('ont-a', 'panorama')
    expect(readSessionView('ont-a')).toBe('panorama')
    expect(readSessionView('ont-b')).toBe('list')

    writeSessionFilter('ont-a', 'issue')
    expect(readSessionFilter('ont-a')).toBe('issue')
    writeSessionFilter('ont-a', 'bogus' as never)
    expect(readSessionFilter('ont-a')).toBe('all')

    writeSessionSearch('ont-a', '设备')
    expect(readSessionSearch('ont-a')).toBe('设备')
    expect(readSessionSearch('ont-b')).toBe('')
  })

  it('存储不可用时退回默认值', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    })
    expect(readSessionView('ont-a')).toBe('list')
    expect(readSessionFilter('ont-a')).toBe('all')
    expect(readSessionSearch('ont-a')).toBe('')
    expect(() => writeSessionView('ont-a', 'list')).not.toThrow()
    expect(() => writeSessionFilter('ont-a', 'all')).not.toThrow()
    expect(() => writeSessionSearch('ont-a', '')).not.toThrow()
  })
})

// ---------- 引用集合 ----------

describe('referencedDatasetIds', () => {
  it('合并对象与关系的全部引用', () => {
    const ids = referencedDatasetIds(
      [objectMapping('ot-a', {}, 'map-1'), { ...objectMapping('ot-b', {}, 'map-2'), curatedDatasetId: null }],
      [{ ...linkMapping(), edgeDatasetId: 'ds-edge' }],
    )
    expect([...ids].sort()).toEqual(['ds-1', 'ds-2', 'ds-edge'])
  })
})

// baseRows 只用来保证上面的共享输入确实能构造出两行
it('共享输入构造出一对象一关系', () => {
  expect(baseRows.map((row) => row.key)).toEqual(['object:ot-a', 'relation:lt-1'])
})
