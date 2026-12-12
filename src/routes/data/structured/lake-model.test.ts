import { describe, expect, it } from 'vitest'
import type { CuratedDataset, DatasetOverviewItem, Pipeline } from '@/interfaces/data-integration/model'
import {
  buildCuratedRows,
  computeLakeInsights,
  curatedRowFromDataset,
  curatedStatusBadge,
  focusDatasetId,
  formatRowCount,
  normalizedTabQuery,
  pipelineQueryValue,
  qualityPercent,
  qualityTone,
  resolveLakeTab,
  switchTabQuery,
  withPipelineQuery,
  withoutDatasetQuery,
} from './lake-model'

function curated(id: number, patch: Partial<CuratedDataset> = {}): CuratedDataset {
  return {
    id, name: `成品${id}`, status: 'approved', row_count: 10, quality_score: 90, primary_key: 'id',
    producer_pipeline_id: null, output_key: null, has_review_evidence: true, created_at: null, updated_at: '2026-12-01T08:00:00Z',
    ...patch,
  }
}

function dataset(id: number, patch: Partial<DatasetOverviewItem> = {}): DatasetOverviewItem {
  return {
    id, name: `数据集${id}`, raw_name: `数据集${id}`, kind: 'structured', primary_key: '', source: 'manual', connection_name: '',
    version_count: 1, latest_version_no: 1, rowcount: 0, consumers: [], created_at: null, updated_at: null,
    ...patch,
  }
}

function pipeline(id: number, patch: Partial<Pipeline> = {}): Pipeline {
  return { id, name: `流水线${id}`, status: 'published', ...patch }
}

describe('标签与深链参数', () => {
  it('只有 tab=raw 是人工数据集，其余都是成品', () => {
    expect(resolveLakeTab({ tab: 'raw' })).toBe('raw')
    expect(resolveLakeTab({ tab: 'curated' })).toBe('curated')
    expect(resolveLakeTab({})).toBe('curated')
    expect(resolveLakeTab({ tab: 'sync' })).toBe('curated')
  })

  it('非法 tab 改写为 curated 并删掉 dataset，合法或缺省不改写', () => {
    expect(normalizedTabQuery({ tab: 'sync', dataset: '3', pipeline: '7' })).toEqual({ tab: 'curated', pipeline: '7' })
    expect(normalizedTabQuery({ tab: 'raw', dataset: '3' })).toBeNull()
    expect(normalizedTabQuery({ tab: 'curated' })).toBeNull()
    expect(normalizedTabQuery({ dataset: '3' })).toBeNull()
    expect(normalizedTabQuery({ tab: '' })).toBeNull()
  })

  it('切标签删 dataset、保留其他参数；关闭弹窗只删 dataset', () => {
    expect(switchTabQuery({ tab: 'curated', dataset: '3', pipeline: '7' }, 'raw')).toEqual({ tab: 'raw', pipeline: '7' })
    expect(withoutDatasetQuery({ tab: 'raw', dataset: '3' })).toEqual({ tab: 'raw' })
  })

  it('pipeline 筛选原样读写，空串时删掉参数', () => {
    expect(pipelineQueryValue({ pipeline: '清洗流水线' })).toBe('清洗流水线')
    expect(pipelineQueryValue({ pipeline: ['7', '8'] })).toBe('7')
    expect(pipelineQueryValue({})).toBe('')
    expect(withPipelineQuery({ tab: 'curated', dataset: '3' }, '7')).toEqual({ tab: 'curated', dataset: '3', pipeline: '7' })
    expect(withPipelineQuery({ tab: 'curated', pipeline: '7' }, '')).toEqual({ tab: 'curated' })
  })

  it('dataset 只认正整数', () => {
    expect(focusDatasetId({ dataset: '42' })).toBe(42)
    expect(focusDatasetId({ dataset: ['8', '9'] })).toBe(8)
    expect(focusDatasetId({ dataset: 'abc' })).toBeNull()
    expect(focusDatasetId({ dataset: '0' })).toBeNull()
    expect(focusDatasetId({})).toBeNull()
  })
})

describe('总览 KPI', () => {
  it('总数含全部非成品数据集，人工只算 upload / manual，已声明主键只看人工', () => {
    const insights = computeLakeInsights(
      [curated(1, { quality_score: 90, status: 'pending_review' }), curated(2, { quality_score: 81 }), curated(3, { quality_score: null, status: 'rejected' })],
      [dataset(11, { source: 'upload', primary_key: 'id' }), dataset(12, { source: 'manual' }), dataset(13, { source: 'sync', primary_key: 'k' })],
    )
    expect(insights.map((item) => [item.label, item.value, item.note])).toEqual([
      ['数据集总数', '6', '成品 3 · 人工 2'],
      ['人工数据集', '2', ''],
      ['已声明主键', '1', ''],
      ['平均质量分', '86%', '基于 2 个已评分成品'],
      ['待审核', '1', ''],
    ])
  })

  it('没有评分时平均质量分为 —；0～1 的小数分也换成百分数', () => {
    expect(computeLakeInsights([curated(1, { quality_score: null })], [])[3]).toMatchObject({ value: '—', note: '暂无已评分成品' })
    expect(computeLakeInsights([curated(1, { quality_score: 0.915 })], [])[3].value).toBe('92%')
    expect(qualityPercent(Number.NaN)).toBeNull()
  })
})

describe('成品数据集行', () => {
  it('归属按 产出流水线 → 目标成品 → 孤儿 判断，每个成品只出现一次', () => {
    const rows = buildCuratedRows(
      [curated(1, { producer_pipeline_id: 5 }), curated(2), curated(3)],
      [pipeline(5, { target_curated_ids: [1] }), pipeline(6, { target_curated_ids: [2, 1] })],
    )
    expect(rows.map((row) => [row.id, row.pipelineName])).toEqual([[1, '流水线5'], [2, '流水线6'], [3, '—']])
    expect(rows[2].pipelineId).toBeNull()
  })

  it('领域取流水线的 domain，缺省与孤儿行为「通用」；顺序按归属轮次而不是接口顺序', () => {
    const rows = buildCuratedRows(
      [curated(1), curated(2, { producer_pipeline_id: 6 }), curated(3, { producer_pipeline_id: 5 })],
      [pipeline(5, { domain: '设备' }), pipeline(6, { domain: '' })],
    )
    expect(rows.map((row) => [row.id, row.domain])).toEqual([[3, '设备'], [2, '通用'], [1, '通用']])
  })

  it('深链拼行只按产出流水线匹配，匹配不到时保留 producer_pipeline_id、名称为 —', () => {
    const pipelines = [pipeline(5, { target_curated_ids: [9], domain: '设备' })]
    expect(curatedRowFromDataset(curated(9), pipelines)).toMatchObject({ pipelineId: null, pipelineName: '—', domain: '通用' })
    expect(curatedRowFromDataset(curated(9, { producer_pipeline_id: 5 }), pipelines)).toMatchObject({ pipelineId: 5, pipelineName: '流水线5', domain: '设备' })
    expect(curatedRowFromDataset(curated(9, { producer_pipeline_id: 7, status: '' as never }), pipelines))
      .toMatchObject({ pipelineId: 7, pipelineName: '—', status: 'pending_review' })
  })

  it('状态徽标、质量配色与行数', () => {
    expect(curatedStatusBadge('pending')).toMatchObject({ label: '待审核', color: 'warning' })
    expect(curatedStatusBadge('approved')).toMatchObject({ label: '已审核', color: 'success' })
    expect(curatedStatusBadge('rejected')).toMatchObject({ label: '已拒绝', color: 'error' })
    expect([qualityTone(95), qualityTone(75), qualityTone(40)]).toEqual(['success', 'warning', 'error'])
    expect(formatRowCount(12345)).toBe('12,345 行')
    expect(formatRowCount(null)).toBe('—')
    expect(curatedStatusBadge('archived')).toMatchObject({ label: 'archived', color: 'neutral', icon: 'i-lucide-clock' })
  })
})
