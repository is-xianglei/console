// 数据资产湖页面框架的纯逻辑：?tab= 规整、深链参数、总览 KPI、成品数据集行。

import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { CuratedDataset, DatasetOverviewItem, Pipeline } from '@/interfaces/data-integration/model'

export type LakeTab = 'curated' | 'raw'

export const LAKE_TABS: ReadonlyArray<{ value: LakeTab; label: string }> = [
  { value: 'curated', label: '成品数据集' },
  { value: 'raw', label: '人工数据集' },
]

function firstValue(value: LocationQuery[string] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw : null
}

/** 只有 tab=raw 是人工数据集，缺省或其他值都显示成品数据集。 */
export function resolveLakeTab(query: LocationQuery): LakeTab {
  return firstValue(query.tab) === 'raw' ? 'raw' : 'curated'
}

/**
 * tab 既不是 curated 也不是 raw（如 sync）时要改写的地址：tab=curated、删掉 dataset，其他参数保留；
 * 不需要改写时返回 null。
 */
export function normalizedTabQuery(query: LocationQuery): LocationQueryRaw | null {
  const raw = firstValue(query.tab)
  if (!raw || raw === 'curated' || raw === 'raw') return null
  const next: LocationQueryRaw = { ...query, tab: 'curated' }
  delete next.dataset
  return next
}

/** 切换标签：设 tab、删 dataset，其他参数（如 pipeline）保留。 */
export function switchTabQuery(query: LocationQuery, tab: LakeTab): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query, tab }
  delete next.dataset
  return next
}

/** 关闭深链打开的弹窗后删掉 dataset。 */
export function withoutDatasetQuery(query: LocationQuery): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  delete next.dataset
  return next
}

/** ?pipeline= 成品标签的流水线筛选：流水线 ID 或名称，原样保存；没有时为空串。 */
export function pipelineQueryValue(query: LocationQuery): string {
  return firstValue(query.pipeline) ?? ''
}

/** 改流水线筛选：有值时写入 pipeline，空串时删掉，其他参数保留。 */
export function withPipelineQuery(query: LocationQuery, value: string): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  if (value) next.pipeline = value
  else delete next.pipeline
  return next
}

/** ?dataset= 的数据集 ID；不是正整数时为 null。 */
export function focusDatasetId(query: LocationQuery): number | null {
  const raw = firstValue(query.dataset)
  if (!raw || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

// ============================================================
// 总览 KPI
// ============================================================

const PENDING_STATUSES = new Set(['pending_review', 'pending', 'in_review'])

export function isPendingReview(status: string | null | undefined): boolean {
  return PENDING_STATUSES.has(status ?? '')
}

export function isManualDataset(item: Pick<DatasetOverviewItem, 'source'>): boolean {
  return item.source === 'upload' || item.source === 'manual'
}

/**
 * 质量分换成百分数：AgentOS 存 0～100，参考存 0～1，两种都认（≤1 视为小数）。
 * 不是有限数字时为 null。
 */
export function qualityPercent(score: number | null | undefined): number | null {
  if (score == null) return null
  const value = Number(score)
  if (!Number.isFinite(value)) return null
  return value <= 1 ? value * 100 : value
}

export interface LakeInsight {
  key: 'total' | 'manual' | 'primary' | 'quality' | 'pending'
  label: string
  value: string
  /** 带数据的副标题；纯释义的副标题按「不要多余说明」去掉，这里为空。 */
  note: string
}

/** 5 张 KPI：成品列表 + 非成品数据集全量。数值不加千分位。 */
export function computeLakeInsights(curated: readonly CuratedDataset[], datasets: readonly DatasetOverviewItem[]): LakeInsight[] {
  const manual = datasets.filter(isManualDataset)
  const scored = curated
    .map((item) => qualityPercent(item.quality_score))
    .filter((score): score is number => score != null)
  const average = scored.length ? `${Math.round(scored.reduce((sum, score) => sum + score, 0) / scored.length)}%` : '—'
  return [
    { key: 'total', label: '数据集总数', value: String(curated.length + datasets.length), note: `成品 ${curated.length} · 人工 ${manual.length}` },
    { key: 'manual', label: '人工数据集', value: String(manual.length), note: '' },
    { key: 'primary', label: '已声明主键', value: String(manual.filter((item) => Boolean(item.primary_key)).length), note: '' },
    { key: 'quality', label: '平均质量分', value: average, note: scored.length ? `基于 ${scored.length} 个已评分成品` : '暂无已评分成品' },
    { key: 'pending', label: '待审核', value: String(curated.filter((item) => isPendingReview(item.status)).length), note: '' },
  ]
}

// ============================================================
// 成品数据集
// ============================================================

/** 没有来源流水线或流水线没填领域时的领域。 */
export const DEFAULT_DOMAIN = '通用'

export interface CuratedRow {
  id: number
  name: string
  pipelineId: number | null
  pipelineName: string
  /** 来源流水线的领域，缺省「通用」。 */
  domain: string
  rowCount: number | null
  /** 百分数，未评分为 null。 */
  quality: number | null
  status: string
  updatedAt: string | null
}

/** 一个成品数据集的列表行；没有流水线时是孤儿行。 */
export function curatedRow(item: CuratedDataset, pipeline?: Pipeline): CuratedRow {
  return {
    id: item.id,
    name: item.name,
    pipelineId: pipeline?.id ?? null,
    pipelineName: pipeline?.name ?? '—',
    domain: pipeline?.domain || DEFAULT_DOMAIN,
    rowCount: item.row_count ?? null,
    quality: qualityPercent(item.quality_score),
    status: item.status || 'pending_review',
    updatedAt: item.updated_at ?? null,
  }
}

/**
 * 以成品数据集为主视角关联来源流水线，归属依次按「产出流水线 → 流水线保存的目标成品 → 孤儿」判断，
 * 每个成品只出现一次；顺序也按这三轮排，不是接口返回的顺序。
 */
export function buildCuratedRows(curated: readonly CuratedDataset[], pipelines: readonly Pipeline[]): CuratedRow[] {
  const rows: CuratedRow[] = []
  const claimed = new Set<number>()
  const byId = new Map(curated.map((item) => [item.id, item]))
  const push = (item: CuratedDataset, pipeline?: Pipeline) => {
    claimed.add(item.id)
    rows.push(curatedRow(item, pipeline))
  }
  for (const pipeline of pipelines) {
    for (const item of curated) {
      if (!claimed.has(item.id) && item.producer_pipeline_id === pipeline.id) push(item, pipeline)
    }
  }
  for (const pipeline of pipelines) {
    for (const id of pipeline.target_curated_ids ?? []) {
      const item = byId.get(id)
      if (item && !claimed.has(item.id)) push(item, pipeline)
    }
  }
  for (const item of curated) {
    if (!claimed.has(item.id)) push(item)
  }
  return rows
}

/**
 * 深链的成品不在当前页时按 GET /curated/{id} 拼一行：只按产出流水线匹配，不看 target_curated_ids；
 * 匹配不到时保留 producer_pipeline_id，名称显示「—」。
 */
export function curatedRowFromDataset(item: CuratedDataset, pipelines: readonly Pipeline[]): CuratedRow {
  const pipeline = pipelines.find((candidate) => candidate.id === item.producer_pipeline_id)
  return { ...curatedRow(item, pipeline), pipelineId: pipeline?.id ?? item.producer_pipeline_id ?? null }
}

export type CuratedStatusColor = 'warning' | 'success' | 'error' | 'neutral'

/** 审核状态徽标：文案、颜色、图标；未知状态原样显示。 */
export function curatedStatusBadge(status: string): { label: string; color: CuratedStatusColor; icon: string } {
  if (isPendingReview(status)) return { label: '待审核', color: 'warning', icon: 'i-lucide-clock' }
  if (status === 'approved') return { label: '已审核', color: 'success', icon: 'i-lucide-circle-check' }
  if (status === 'rejected') return { label: '已拒绝', color: 'error', icon: 'i-lucide-triangle-alert' }
  return { label: status || '—', color: 'neutral', icon: 'i-lucide-clock' }
}

/** 质量分配色：≥90 成功色，≥70 警告色，其余错误色。 */
export function qualityTone(percent: number): 'success' | 'warning' | 'error' {
  if (percent >= 90) return 'success'
  if (percent >= 70) return 'warning'
  return 'error'
}

/** 行数带千分位。 */
export function formatRowCount(count: number | null | undefined): string {
  return count == null ? '—' : `${count.toLocaleString('zh-CN')} 行`
}
