import { describe, expect, it } from 'vitest'
import type { InstanceCatalog, LinkRow, ObjectRow, SchemaProperty } from '@/interfaces/ontology/model'
import {
  activityTotal,
  buildDataColumns,
  buildFilterChips,
  buildSourceSlices,
  buildTypeSlices,
  catalogInstanceTotals,
  cellValue,
  clampPageInput,
  compactFilters,
  coveragePercent,
  findSelectedType,
  formatTypeParam,
  hasMorePages,
  linkEndpointsLabel,
  pageCount,
  pageRange,
  parseTypeParam,
  resolveLegacyAction,
  resolveSelection,
  sameSelection,
  serializeFilters,
  splitProfileFields,
  toggleFilterValue,
} from './instance-browser'

function objectType(id: string, displayName: string, instanceCount: number) {
  return { id, name: id, display_name: displayName, properties: [], instance_count: instanceCount, associated_datasets: [] }
}

function linkType(id: string, displayName: string, instanceCount: number, sourceObjectTypeId = 'ot-a', targetObjectTypeId = 'ot-b') {
  return { id, name: id, display_name: displayName, source_object_type_id: sourceObjectTypeId, target_object_type_id: targetObjectTypeId, properties: [], instance_count: instanceCount, associated_datasets: [] }
}

function catalogOf(objects: ReturnType<typeof objectType>[], links: ReturnType<typeof linkType>[] = []): InstanceCatalog {
  return {
    release: { id: 101, version: 'v1', published_at: null },
    object_types: objects,
    link_types: links,
    legacy_projection: { object_instances: 0, link_instances: 0, total: 0, can_adopt: false, recommended_action: 'none', blocking_reasons: [] },
  }
}

describe('type 参数', () => {
  it('解析 object:<id> / link:<id>', () => {
    expect(parseTypeParam('object:ot-1')).toEqual({ kind: 'object', id: 'ot-1' })
    expect(parseTypeParam('link:lt:with:colon')).toEqual({ kind: 'link', id: 'lt:with:colon' })
  })

  it('格式不对返回 null', () => {
    expect(parseTypeParam('ot-1')).toBeNull()
    expect(parseTypeParam('action:x')).toBeNull()
    expect(parseTypeParam(['object:x'])).toBeNull()
    expect(parseTypeParam(undefined)).toBeNull()
  })

  it('往返一致', () => {
    expect(formatTypeParam({ kind: 'link', id: 'lt-1' })).toBe('link:lt-1')
    expect(sameSelection({ kind: 'link', id: 'a' }, { kind: 'link', id: 'a' })).toBe(true)
    expect(sameSelection({ kind: 'link', id: 'a' }, { kind: 'object', id: 'a' })).toBe(false)
    expect(sameSelection(null, null)).toBe(true)
  })
})

describe('resolveSelection', () => {
  const catalog = catalogOf([objectType('ot-empty', '空', 0), objectType('ot-a', '设备', 3)], [linkType('lt-1', '安装于', 2)])

  it('当前选中仍存在时保留', () => {
    expect(resolveSelection(catalog, { kind: 'link', id: 'lt-1' }, { kind: 'object', id: 'ot-a' })).toEqual({ kind: 'link', id: 'lt-1' })
  })

  it('其次用 URL 指定的类型', () => {
    expect(resolveSelection(catalog, null, { kind: 'object', id: 'ot-empty' })).toEqual({ kind: 'object', id: 'ot-empty' })
  })

  it('URL 指定的类型不存在时选第一个有实例的对象类型', () => {
    expect(resolveSelection(catalog, { kind: 'object', id: 'gone' }, { kind: 'object', id: 'missing' })).toEqual({ kind: 'object', id: 'ot-a' })
  })

  it('没有对象类型时退到关系类型；都没有返回 null', () => {
    expect(resolveSelection(catalogOf([], [linkType('lt-1', '安装于', 0)]), null, null)).toEqual({ kind: 'link', id: 'lt-1' })
    expect(resolveSelection(catalogOf([]), null, null)).toBeNull()
  })

  it('findSelectedType 按种类查找', () => {
    expect(findSelectedType(catalog, { kind: 'object', id: 'ot-a' })?.display_name).toBe('设备')
    expect(findSelectedType(catalog, { kind: 'link', id: 'ot-a' })).toBeNull()
  })
})

describe('linkEndpointsLabel', () => {
  it('用对象类型显示名拼「源 → 目标」，找不到时用 ID', () => {
    const catalog = catalogOf([objectType('ot-a', '产线', 1)])
    expect(linkEndpointsLabel(catalog, { source_object_type_id: 'ot-a', target_object_type_id: 'ot-x' })).toBe('产线 → ot-x')
  })
})

describe('过滤条件', () => {
  it('序列化稳定：键排序、剔除空数组', () => {
    expect(serializeFilters({ b: [1], a: ['x'], c: [] })).toBe('{"a":["x"],"b":[1]}')
    expect(serializeFilters({})).toBe('')
    expect(serializeFilters({ a: [] })).toBe('')
  })

  it('compactFilters 去掉空键，全空时返回 undefined', () => {
    expect(compactFilters({ a: [], b: [true] })).toEqual({ b: [true] })
    expect(compactFilters({ a: [] })).toBeUndefined()
  })

  it('toggle：追加、取消、清空后删键，不改原对象', () => {
    const original = { status: ['运行'] }
    const added = toggleFilterValue(original, 'status', '停机')
    expect(added).toEqual({ status: ['运行', '停机'] })
    expect(original).toEqual({ status: ['运行'] })
    expect(toggleFilterValue(added, 'status', '运行')).toEqual({ status: ['停机'] })
    expect(toggleFilterValue(original, 'status', '运行')).toEqual({})
  })

  it('chips：来源在前，属性按名排序，标签用列显示名', () => {
    const chips = buildFilterChips({ status: ['运行'], critical: [true] }, 'pipeline', [{ name: 'status', label: '状态' }])
    expect(chips.map((chip) => chip.label)).toEqual(['来源 = 管道灌入', 'critical = 是', '状态 = 运行'])
    expect(chips[2]).toMatchObject({ kind: 'property', name: 'status', value: '运行' })
    expect(buildFilterChips({}, null, [])).toEqual([])
  })
})

describe('buildDataColumns', () => {
  const properties: SchemaProperty[] = [
    { id: 'p-note', name: 'note', display_name: '备注', type: 'string' },
    { id: 'p-health', name: 'health', display_name: '健康分', type: 'number', source: 'computed' },
    { id: 'p-name', name: 'name', display_name: '名称', type: 'string', required: true },
    { id: 'p-code', name: 'code', display_name: '编码', type: 'string', required: true },
    { id: 'p-status', name: 'status', type: 'string' },
  ]

  it('对象表：主键 → 必填 → 普通 → 派生，同档保持建模顺序', () => {
    const columns = buildDataColumns(properties, 'code', [], 'object')
    expect(columns.map((column) => column.name)).toEqual(['code', 'name', 'note', 'status', 'health'])
    expect(columns[0]).toMatchObject({ primary: true, label: '编码' })
    expect(columns[3]!.label).toBe('status')
    expect(columns[4]!.computed).toBe(true)
  })

  it('主键可以用属性 ID 指定', () => {
    expect(buildDataColumns(properties, 'p-note', [], 'object')[0]!.name).toBe('note')
  })

  it('对象表不把实例里的遗留键当列', () => {
    const rows: ObjectRow[] = [{ id: '1', object_type_id: 'ot', properties: { legacy: 1 }, computed: {}, created_at: '', updated_at: '' }]
    expect(buildDataColumns([], null, rows, 'object')).toEqual([])
  })

  it('关系表补上运行字段，且没有主键', () => {
    const rows: LinkRow[] = [
      { id: 'l1', link_type_id: 'lt', source_object_id: 'a', target_object_id: 'b', properties: { weight: 1, extra: 'x' } },
      { id: 'l2', link_type_id: 'lt', source_object_id: 'a', target_object_id: 'c', properties: { extra: 'y' } },
    ]
    const columns = buildDataColumns([{ id: 'p-weight', name: 'weight', required: true }], 'weight', rows, 'link')
    expect(columns.map((column) => [column.name, Boolean(column.primary), Boolean(column.runtime)])).toEqual([
      ['weight', false, false],
      ['extra', false, true],
    ])
  })

  it('派生列优先取 computed，缺失时回落到 properties', () => {
    const row: ObjectRow = { id: '1', object_type_id: 'ot', properties: { health: 50, note: 'n' }, computed: { health: 80 }, created_at: '', updated_at: '' }
    expect(cellValue(row, { name: 'health', label: '健康分', computed: true })).toBe(80)
    expect(cellValue({ ...row, computed: {} }, { name: 'health', label: '健康分', computed: true })).toBe(50)
    expect(cellValue(row, { name: 'note', label: '备注' })).toBe('n')
  })
})

describe('pageRange', () => {
  it('计算显示区间', () => {
    expect(pageRange(1, 20, 45)).toEqual({ start: 1, end: 20 })
    expect(pageRange(3, 20, 45)).toEqual({ start: 41, end: 45 })
    expect(pageRange(1, 20, 0)).toEqual({ start: 0, end: 0 })
  })
})

describe('分页', () => {
  it('总页数至少 1 页', () => {
    expect(pageCount(0, 20)).toBe(1)
    expect(pageCount(20, 20)).toBe(1)
    expect(pageCount(21, 20)).toBe(2)
  })

  it('页码输入夹到 1～总页数，不是数字时返回 null', () => {
    expect(clampPageInput(' 3 ', 5)).toBe(3)
    expect(clampPageInput('0', 5)).toBe(1)
    expect(clampPageInput('-2', 5)).toBe(1)
    expect(clampPageInput('99', 5)).toBe(5)
    expect(clampPageInput('2.7', 5)).toBe(2)
    expect(clampPageInput('abc', 5)).toBeNull()
    expect(clampPageInput('', 5)).toBeNull()
  })
})

describe('概览数据桶', () => {
  it('类型分布只取有实例的类型并倒序', () => {
    const catalog = catalogOf([objectType('ot-a', '设备', 3), objectType('ot-b', '空', 0)], [linkType('lt-1', '安装于', 5)])
    expect(buildTypeSlices(catalog).map((slice) => [slice.label, slice.count, slice.selection?.kind])).toEqual([
      ['安装于', 5, 'link'],
      ['设备', 3, 'object'],
    ])
  })

  it('类型超过 8 类时只取前 8 类，其余不显示', () => {
    const objects = Array.from({ length: 10 }, (_, index) => objectType(`ot-${index}`, `类型${index}`, 100 - index))
    const slices = buildTypeSlices(catalogOf(objects))
    expect(slices).toHaveLength(8)
    expect(slices.map((slice) => slice.count)).toEqual([100, 99, 98, 97, 96, 95, 94, 93])
    expect(slices.every((slice) => slice.selection.kind === 'object')).toBe(true)
  })

  it('来源构成剔除 0、倒序、转中文', () => {
    expect(buildSourceSlices({ manual: 2, pipeline: 10, import: 0 })).toEqual([
      { key: 'pipeline', source: 'pipeline', label: '管道灌入', count: 10 },
      { key: 'manual', source: 'manual', label: '手工录入', count: 2 },
    ])
    expect(buildSourceSlices(undefined)).toEqual([])
  })

  it('来源全部列出，不合并成「其他」', () => {
    const bySource = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`s${index}`, index + 1]))
    const slices = buildSourceSlices({ ...bySource, empty: 0 })
    expect(slices).toHaveLength(10)
    expect(slices[0]).toMatchObject({ source: 's9', count: 10 })
    expect(slices.some((item) => item.source === 'empty')).toBe(false)
  })

  it('近 7 天活跃合计命中、错误、成功、失败', () => {
    expect(activityTotal([
      { date: '2026-01-01', firings: { fired: 3, error: 1 }, action_runs: { success: 2, failed: 1 } },
      { date: '2026-01-02', firings: { fired: 1, error: 0 }, action_runs: { success: 0, failed: 0 } },
    ])).toBe(8)
    expect(activityTotal(null)).toBe(0)
  })
})

describe('画像字段', () => {
  it('按种类拆分，剔除没有数据的字段', () => {
    const result = splitProfileFields({
      release: { id: 101, version: 'v1', published_at: null },
      kind: 'object',
      total: 3,
      truncated: false,
      created_daily: [],
      fields: [
        { name: 'status', label: '状态', kind: 'category', coverage: 1, values: [{ value: '运行', count: 2 }] },
        { name: 'empty', label: '空', kind: 'category', coverage: 0, values: [] },
        { name: 'hours', label: '运行小时', kind: 'number', coverage: 1, histogram: [{ from: 0, to: 1, count: 1 }] },
        { name: 'hours2', label: '无数据', kind: 'number', coverage: 0 },
        { name: 'since', label: '投产日期', kind: 'date', coverage: 1, min: '2020-01-01', max: '2024-01-01' },
        { name: 'memo', label: '备注', kind: 'text', coverage: 1, distinct: 30 },
      ],
    })
    expect(result.categories.map((field) => field.name)).toEqual(['status'])
    expect(result.numbers.map((field) => field.name)).toEqual(['hours'])
    expect(result.dates.map((field) => field.name)).toEqual(['since'])
    expect(splitProfileFields(null)).toEqual({ categories: [], numbers: [], dates: [] })
  })

  it('覆盖率取整并夹在 0~100%', () => {
    expect(coveragePercent(0.456)).toBe('46%')
    expect(coveragePercent(1.2)).toBe('100%')
  })

  it('不足一页即没有更多', () => {
    expect(hasMorePages(20, 20)).toBe(true)
    expect(hasMorePages(7, 20)).toBe(false)
  })
})

describe('汇总条', () => {
  it('对象、关系实例分别累加', () => {
    const catalog = catalogOf([objectType('a', 'A', 3), objectType('b', 'B', 4)], [linkType('l', 'L', 5)])
    expect(catalogInstanceTotals(catalog)).toEqual({ objects: 7, links: 5 })
    expect(catalogInstanceTotals(catalogOf([]))).toEqual({ objects: 0, links: 0 })
  })

})

describe('resolveLegacyAction', () => {
  it('能归属且是管理员时给归属，建议发布草稿时给查看数据映射，其余不给', () => {
    expect(resolveLegacyAction({ can_adopt: true, recommended_action: 'adopt_legacy' }, true)).toBe('adopt')
    expect(resolveLegacyAction({ can_adopt: false, recommended_action: 'publish_draft' }, true)).toBe('open-mapping')
    expect(resolveLegacyAction({ can_adopt: false, recommended_action: 'manual_review' }, true)).toBeNull()
    expect(resolveLegacyAction({ can_adopt: false, recommended_action: 'none' }, true)).toBeNull()
    expect(resolveLegacyAction(null, true)).toBeNull()
  })

  it('不是管理员时不给归属，但建议发布草稿时仍给查看数据映射', () => {
    expect(resolveLegacyAction({ can_adopt: true, recommended_action: 'adopt_legacy' }, false)).toBeNull()
    expect(resolveLegacyAction({ can_adopt: true, recommended_action: 'publish_draft' }, false)).toBe('open-mapping')
  })
})
