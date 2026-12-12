import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http'
import type { Pipeline } from '@/interfaces/data-integration/model'
import type { CuratedRow } from '../../lake-model'
import {
  FILTER_ALL,
  STATUS_FILTER_ITEMS,
  alertClose,
  curatedEmptyTitle,
  deleteDescription,
  deleteFailureText,
  filterCuratedRows,
  hasActiveFilters,
  loadFailureText,
  migrateDescription,
  migrationNoticeText,
  pipelineFilterKey,
  pipelineLink,
  pipelineSelectValue,
  publishedPipelineItems,
  showCuratedPagination,
  statusFilterOf,
  taskFilterItems,
  taskFilterOf,
  taskPipelineId,
} from './curated-model'

function pipeline(id: number, patch: Partial<Pipeline> = {}): Pipeline {
  return { id, name: `流水线${id}`, status: 'published', ...patch }
}

function row(id: number, patch: Partial<CuratedRow> = {}): CuratedRow {
  return { id, name: `成品${id}`, pipelineId: null, pipelineName: '—', domain: '通用', rowCount: 1, quality: null, status: 'approved', updatedAt: null, ...patch }
}

const PIPELINES = [pipeline(5, { name: '清洗' }), pipeline(6, { name: '草稿流水线', status: 'draft' })]

describe('筛选下拉', () => {
  it('流水线下拉只列已发布的，值为 ID 字符串；状态下拉固定三项', () => {
    expect(publishedPipelineItems(PIPELINES)).toEqual([
      { label: '全部已发布流水线', value: FILTER_ALL },
      { label: '清洗', value: '5' },
    ])
    expect(STATUS_FILTER_ITEMS.map((item) => item.label)).toEqual(['全部审核状态', '待审核', '已处理'])
    expect(statusFilterOf('pending_review')).toBe('pending_review')
    expect(statusFilterOf('reviewed')).toBe('reviewed')
    expect(statusFilterOf(FILTER_ALL)).toBe('')
  })

  it('?pipeline= 可传名称或 ID，在全部流水线里归一成 ID，找不到时原样保留', () => {
    expect(pipelineFilterKey('清洗', PIPELINES)).toBe('5')
    expect(pipelineFilterKey('5', PIPELINES)).toBe('5')
    expect(pipelineFilterKey('草稿流水线', PIPELINES)).toBe('6')
    expect(pipelineFilterKey('不存在', PIPELINES)).toBe('不存在')
    expect(pipelineFilterKey('', PIPELINES)).toBe('')
  })

  it('下拉只在归一后的 ID 属于已发布流水线时显示选中项，否则显示「全部」', () => {
    expect(pipelineSelectValue('5', PIPELINES)).toBe('5')
    expect(pipelineSelectValue('6', PIPELINES)).toBe(FILTER_ALL)
    expect(pipelineSelectValue('不存在', PIPELINES)).toBe(FILTER_ALL)
    expect(pipelineSelectValue('', PIPELINES)).toBe(FILTER_ALL)
  })

  it('来源流水线链接跳数据流水线并按 ID 搜索', () => {
    expect(pipelineLink(5)).toEqual({ name: 'data-pipelines', query: { search: '5' } })
  })

  it('清除筛选在地址有 pipeline、选了数据任务或审核状态时出现', () => {
    expect(hasActiveFilters('', '')).toBe(false)
    expect(hasActiveFilters('清洗', '')).toBe(true)
    expect(hasActiveFilters('', 'reviewed')).toBe(true)
    expect(hasActiveFilters('', '', 7)).toBe(true)
    expect(hasActiveFilters('', '', null)).toBe(false)
  })

  it('数据任务下拉：「全部数据任务」+ 任务名，值转回 ID', () => {
    expect(taskFilterItems([{ id: 7, name: '订单入湖' }])).toEqual([
      { label: '全部数据任务', value: FILTER_ALL },
      { label: '订单入湖', value: '7' },
    ])
    expect(taskFilterOf('7')).toBe(7)
    expect(taskFilterOf(FILTER_ALL)).toBeNull()
    expect(taskFilterOf('abc')).toBeNull()
  })

  it('选中任务关联的流水线：找不到为 null', () => {
    const tasks = [{ id: 7, pipeline_id: 5 }, { id: 8, pipeline_id: 6 }]
    expect(taskPipelineId(7, tasks)).toBe(5)
    expect(taskPipelineId(9, tasks)).toBeNull()
    expect(taskPipelineId(null, tasks)).toBeNull()
  })
})

describe('前端二次过滤', () => {
  const rows = [
    row(1, { pipelineId: 5, status: 'pending_review' }),
    row(2, { pipelineId: 5, status: 'approved' }),
    row(3, { pipelineId: 6, status: 'rejected' }),
    row(4, { status: 'in_review' }),
  ]

  it('选了流水线只留归属它的行，孤儿行一定被滤掉；找不到的流水线滤掉全部', () => {
    expect(filterCuratedRows(rows, { pipelineKey: '5', status: '' }).map((item) => item.id)).toEqual([1, 2])
    expect(filterCuratedRows(rows, { pipelineKey: '不存在', status: '' })).toEqual([])
    expect(filterCuratedRows(rows, { pipelineKey: '', status: '' })).toHaveLength(4)
  })

  it('选了数据任务只留归属该任务流水线的行', () => {
    expect(filterCuratedRows(rows, { pipelineKey: '', taskPipelineId: 6, status: '' }).map((item) => item.id)).toEqual([3])
    expect(filterCuratedRows(rows, { pipelineKey: '5', taskPipelineId: 6, status: '' })).toEqual([])
    expect(filterCuratedRows(rows, { pipelineKey: '', taskPipelineId: null, status: '' })).toHaveLength(4)
  })

  it('待审核只留待审核类状态，已处理排除待审核类状态', () => {
    expect(filterCuratedRows(rows, { pipelineKey: '', status: 'pending_review' }).map((item) => item.id)).toEqual([1, 4])
    expect(filterCuratedRows(rows, { pipelineKey: '', status: 'reviewed' }).map((item) => item.id)).toEqual([2, 3])
    expect(filterCuratedRows(rows, { pipelineKey: '5', status: 'reviewed' }).map((item) => item.id)).toEqual([2])
  })
})

describe('空态、分页与加载失败', () => {
  it('服务端 0 条是「暂无成品数据集」，被前端滤空是「没有匹配的数据集」', () => {
    expect(curatedEmptyTitle(0)).toBe('暂无成品数据集')
    expect(curatedEmptyTitle(3)).toBe('没有匹配的数据集')
  })

  it('分页只在加载成功、有数据、过滤后仍有行时显示', () => {
    expect(showCuratedPagination({ loading: false, failed: false, total: 12, shown: 10 })).toBe(true)
    expect(showCuratedPagination({ loading: true, failed: false, total: 12, shown: 10 })).toBe(false)
    expect(showCuratedPagination({ loading: false, failed: true, total: 12, shown: 10 })).toBe(false)
    expect(showCuratedPagination({ loading: false, failed: false, total: 0, shown: 0 })).toBe(false)
    expect(showCuratedPagination({ loading: false, failed: false, total: 12, shown: 0 })).toBe(false)
  })

  it('失败项按「；」拼接，没有后端文案时写「加载失败」', () => {
    expect(loadFailureText([
      { label: '流水线', error: new ApiError('网络请求失败', 'NETWORK_ERROR', 0) },
      null,
      { label: '成品数据集', error: null },
    ])).toBe('流水线：网络请求失败；成品数据集：加载失败')
    expect(loadFailureText([null, null])).toBe('')
  })
})

describe('删除与迁移', () => {
  it('确认框与成功条文案', () => {
    expect(deleteDescription('订单')).toBe('确认完整删除「订单」？该数据集、全部历史版本、审核记录和行级审核修改都将被永久删除，且不可恢复。若已被流水线或本体映射引用，删除会被拦截。')
    expect(migrateDescription('订单')).toContain('生成「订单（人工副本）」')
    expect(migrateDescription('订单')).toContain('最新已审核通过版本')
    expect(migrationNoticeText('订单')).toBe('已提交「订单」的迁移任务，完成后副本将出现在人工数据集页签，可在“迁移任务”中查看进度')
  })

  it('删除失败：后端文案原样显示，in_use 显示引用数，旧英文 Admin required 换成中文，没有文案时为「删除失败」', () => {
    const inUse = new ApiError('该数据集被 1 条流水线、2 个本体映射引用，请先解除依赖后再删除。', 'in_use', 409, { pipelines: [{ id: 1 }], mappings: [{}, {}] })
    expect(deleteFailureText(inUse)).toBe('该数据集被 1 条流水线、2 个本体映射引用，请先解除依赖后再删除。')
    expect(deleteFailureText(new ApiError('删除数据集需要管理员权限', 'forbidden', 403))).toBe('删除数据集需要管理员权限')
    expect(deleteFailureText(new ApiError('Admin required', 'HTTP_ERROR', 403))).toBe('删除数据集需要管理员权限')
    expect(deleteFailureText(undefined)).toBe('删除失败')
  })

  it('提示条关闭按钮带无障碍名称', () => {
    expect(alertClose('关闭错误提示')).toMatchObject({ 'aria-label': '关闭错误提示', variant: 'link' })
  })
})
