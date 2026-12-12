// 成品数据集列表的纯逻辑：筛选下拉、前端二次过滤、清除筛选、空态、确认框与提示文案。

import type { ButtonProps } from '@nuxt/ui'
import type { CuratedStatusFilter } from '@/interfaces/data-integration/api'
import type { Pipeline, PipelineTask } from '@/interfaces/data-integration/model'
import { errorText } from '../../field-contract'
import { isPendingReview, type CuratedRow } from '../../lake-model'

export const CURATED_PAGE_SIZES = [10, 20, 50]
export const CURATED_DEFAULT_PAGE_SIZE = 10

/**
 * 提示条关闭按钮带上具体的无障碍名称（如「关闭错误提示」）。aria-label 是透传属性，
 * ButtonProps 的类型里没有，这里断言一下；颜色与样式同 UAlert 的缺省关闭按钮。
 */
export function alertClose(label: string): ButtonProps {
  return { color: 'neutral', variant: 'link', 'aria-label': label } as ButtonProps
}

/** 下拉里「全部」项的值：Select 不接受空串，状态里存空串。 */
export const FILTER_ALL = '__all__'

export interface FilterItem {
  label: string
  value: string
}

/** 流水线下拉：「全部已发布流水线」+ 已发布的流水线，值为 ID 字符串。 */
export function publishedPipelineItems(pipelines: readonly Pipeline[]): FilterItem[] {
  return [
    { label: '全部已发布流水线', value: FILTER_ALL },
    ...pipelines.filter((pipeline) => pipeline.status === 'published').map((pipeline) => ({ label: pipeline.name, value: String(pipeline.id) })),
  ]
}

/** 数据任务下拉：「全部数据任务」+ 任务名称，值为 ID 字符串（不写入地址）。 */
export function taskFilterItems(tasks: readonly Pick<PipelineTask, 'id' | 'name'>[]): FilterItem[] {
  return [
    { label: '全部数据任务', value: FILTER_ALL },
    ...tasks.map((task) => ({ label: task.name, value: String(task.id) })),
  ]
}

/** 下拉选回来的值转成任务 ID：「全部」与非法值为 null。 */
export function taskFilterOf(value: string): number | null {
  if (value === FILTER_ALL || !/^\d+$/.test(value)) return null
  return Number(value) || null
}

/** 选中任务关联的流水线 ID：任务列表里找不到时为 null（只按后端 task_id 过滤）。 */
export function taskPipelineId(taskId: number | null, tasks: readonly Pick<PipelineTask, 'id' | 'pipeline_id'>[]): number | null {
  if (!taskId) return null
  return tasks.find((task) => task.id === taskId)?.pipeline_id ?? null
}

export const STATUS_FILTER_ITEMS: readonly FilterItem[] = [
  { label: '全部审核状态', value: FILTER_ALL },
  { label: '待审核', value: 'pending_review' },
  { label: '已处理', value: 'reviewed' },
]

/** 下拉选回来的值转成状态：「全部」与未知值都是空串。 */
export function statusFilterOf(value: string): CuratedStatusFilter | '' {
  return value === 'pending_review' || value === 'reviewed' ? value : ''
}

/**
 * ?pipeline= 可以是流水线名称或 ID：在全部流水线（不只已发布）里按 ID 或名称找，归一成 ID 字符串；
 * 找不到时原样返回。请求后端时仍传地址里的原值。
 */
export function pipelineFilterKey(raw: string, pipelines: readonly Pipeline[]): string {
  if (!raw) return ''
  const pipeline = pipelines.find((candidate) => String(candidate.id) === raw || candidate.name === raw)
  return pipeline ? String(pipeline.id) : raw
}

/** 下拉只在归一后的 ID 属于已发布流水线时显示选中项，否则显示「全部」（此时筛选仍生效）。 */
export function pipelineSelectValue(key: string, pipelines: readonly Pipeline[]): string {
  return key && pipelines.some((pipeline) => pipeline.status === 'published' && String(pipeline.id) === key) ? key : FILTER_ALL
}

/**
 * 服务端筛选后前端再过一遍：选了流水线只留归属该流水线的行（孤儿行一定被滤掉）；选了数据任务只留归属该任务流水线的行；
 * 待审核只留待审核类状态，已处理排除待审核类状态。
 */
export function filterCuratedRows(
  rows: readonly CuratedRow[],
  filters: { pipelineKey: string; taskPipelineId?: number | null; status: CuratedStatusFilter | '' },
): CuratedRow[] {
  return rows.filter((row) => {
    if (filters.pipelineKey && (row.pipelineId == null || String(row.pipelineId) !== filters.pipelineKey)) return false
    if (filters.taskPipelineId && row.pipelineId !== filters.taskPipelineId) return false
    if (filters.status === 'pending_review' && !isPendingReview(row.status)) return false
    if (filters.status === 'reviewed' && isPendingReview(row.status)) return false
    return true
  })
}

/** 「来源流水线」链接：打开数据流水线并按流水线 ID 搜索（照参考，流水线页只在进入时读 ?search=）。 */
export function pipelineLink(pipelineId: number): { name: 'data-pipelines'; query: { search: string } } {
  return { name: 'data-pipelines', query: { search: String(pipelineId) } }
}

/** 「清除筛选」在地址有 pipeline、选了数据任务或审核状态时出现。 */
export function hasActiveFilters(pipelineRaw: string, status: string, taskId: number | null = null): boolean {
  return Boolean(pipelineRaw || status || taskId)
}

/** 表格空态：服务端返回 0 条时是「暂无成品数据集」，只是被前端二次过滤掉时是「没有匹配的数据集」。 */
export function curatedEmptyTitle(allCount: number): string {
  return allCount === 0 ? '暂无成品数据集' : '没有匹配的数据集'
}

/** 分页只在加载成功、服务端有数据、过滤后仍有行时显示。 */
export function showCuratedPagination(input: { loading: boolean; failed: boolean; total: number; shown: number }): boolean {
  return !input.loading && !input.failed && input.total > 0 && input.shown > 0
}

/** 「部分数据加载失败：…」的失败项，按「；」拼接。 */
export function loadFailureText(failures: ReadonlyArray<{ label: string; error: unknown } | null>): string {
  return failures
    .filter((item): item is { label: string; error: unknown } => item !== null)
    .map((item) => `${item.label}：${errorText(item.error, '加载失败')}`)
    .join('；')
}

export function deleteDescription(name: string): string {
  return `确认完整删除「${name}」？该数据集、全部历史版本、审核记录和行级审核修改都将被永久删除，且不可恢复。若已被流水线或本体映射引用，删除会被拦截。`
}

/** 删除失败的提示：后端文案原样显示（403 即「删除数据集需要管理员权限」），旧英文 Admin required 也换成中文。 */
export function deleteFailureText(error: unknown): string {
  const raw = errorText(error, '删除失败')
  return raw === 'Admin required' ? '删除数据集需要管理员权限' : raw
}

/** AgentOS 只拷最新已批准版本（参考拷最新版本，是缺陷），文案按实际行为写。 */
export function migrateDescription(name: string): string {
  return `确认把成品数据集「${name}」迁移到人工数据集？平台将在后台拷贝最新已审核通过版本的结构与全部行，生成「${name}（人工副本）」；源成品数据集与审核状态保持不变，完成后可在人工数据集页签在线维护。`
}

export function migrationNoticeText(name: string): string {
  return `已提交「${name}」的迁移任务，完成后副本将出现在人工数据集页签，可在“迁移任务”中查看进度`
}
