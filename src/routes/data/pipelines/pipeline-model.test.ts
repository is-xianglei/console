import { describe, expect, it } from 'vitest'
import type { Pipeline, PipelineOverview } from '@/interfaces/data-integration/model'
import {
  BOOTSTRAP_NO_PIPELINE_TEXT,
  EMPTY_FILTERS,
  N8N_EDITOR_NO_URL,
  N8N_EDITOR_NO_WORKFLOW,
  N8N_STATUS_FALLBACK,
  archiveDescription,
  bootstrapPipelineId,
  cloneDescription,
  defaultCreateEngine,
  enabledFilterOf,
  enabledLock,
  enabledTitle,
  engineFilterOf,
  formatRunDuration,
  hasActiveFilters,
  historyRunMeta,
  insertLocally,
  insertedDescription,
  isN8nReady,
  isPipelineEnabled,
  isPublished,
  lakeLink,
  lastRunMeta,
  linkedTaskStatus,
  moreTasksText,
  matchesFilters,
  mergePipeline,
  n8nEditorTarget,
  n8nUnavailableText,
  n8nWebUrl,
  n8nWorkflowId,
  overviewKpis,
  pipelineEngine,
  pipelineListParams,
  publishMeta,
  pythonCreatePayload,
  removeLocally,
  statusFilterOf,
  taskPoolLink,
  trendTotals,
  updateLocally,
  updatedDescription,
  withBootstrapWorkflowId,
  type PipelineFilters,
} from './pipeline-model'

function pipeline(id: number, patch: Partial<Pipeline> = {}): Pipeline {
  return { id, name: `流水线${id}`, status: 'draft', enabled: false, definition: { engine: 'python', python: {} }, task_count: 0, ...patch }
}

function filters(patch: Partial<PipelineFilters> = {}): PipelineFilters {
  return { ...EMPTY_FILTERS, ...patch }
}

describe('引擎与发布状态', () => {
  it('引擎看 definition.engine，缺 definition 时看顶层 engine，其余算未知', () => {
    expect(pipelineEngine(pipeline(1))).toBe('python')
    expect(pipelineEngine({ definition: { engine: 'n8n' }, engine: null })).toBe('n8n')
    expect(pipelineEngine({ definition: null, engine: 'python' })).toBe('python')
    expect(pipelineEngine({ definition: { engine: 'canvas' }, engine: 'canvas' })).toBe('unknown')
    expect(pipelineEngine({ definition: null, engine: null })).toBe('unknown')
  })

  it('只有 published 算已发布，旧状态值都按未发布显示', () => {
    expect(isPublished({ status: 'published' })).toBe(true)
    for (const status of ['draft', 'editing', 'running', 'failed', '']) expect(isPublished({ status })).toBe(false)
    expect(publishMeta({ status: 'published' })).toMatchObject({ label: '已发布', title: '已发布：契约与编排封版，可被任务池挂接' })
    expect(publishMeta({ status: 'editing' })).toMatchObject({ label: '未发布', title: '未发布：可自由修改；发布后才能被任务池使用' })
  })
})

describe('启用开关', () => {
  it('enabled 缺省按 true', () => {
    expect(isPipelineEnabled({})).toBe(true)
    expect(isPipelineEnabled({ enabled: false })).toBe(false)
  })

  it('有关联任务优先锁定，锁定原因照参考原文', () => {
    const lock = enabledLock(pipeline(1, { name: '订单', status: 'published', enabled: true, task_count: 2 }))
    expect(lock).toEqual({
      kind: 'tasks',
      reason: '流水线「订单」已被 2 个数据任务关联。为避免影响任务调度，请先在数据任务池删除或改绑关联任务，解除关联后再更改启用状态。',
    })
  })

  it('未启用的草稿不能打开；已启用的旧草稿可以关掉；已发布不锁', () => {
    expect(enabledLock(pipeline(1))).toEqual({ kind: 'unpublished', reason: '只有已发布的流水线才能启用，请先在编辑向导中完成发布' })
    expect(enabledLock(pipeline(1, { enabled: true }))).toBeNull()
    expect(enabledLock(pipeline(1, { enabled: undefined }))).toBeNull()
    expect(enabledLock(pipeline(1, { status: 'published' }))).toBeNull()
  })

  it('悬停提示：锁定时是原因，否则说明开关含义', () => {
    expect(enabledTitle(pipeline(1))).toBe('只有已发布的流水线才能启用，请先在编辑向导中完成发布')
    expect(enabledTitle(pipeline(1, { status: 'published', enabled: true }))).toBe('已启用：任务池调度与联动触发会执行该流水线')
    expect(enabledTitle(pipeline(1, { status: 'published' }))).toBe('未启用：任务池调度与联动触发将跳过（仍可手动执行试运行）')
  })

  it('跳转地址：任务池按 pipeline_id，资产湖按流水线名称', () => {
    expect(taskPoolLink(7)).toBe('/data/pipelines/sync-tasks?pipeline_id=7')
    expect(lakeLink('订单 清洗')).toEqual({ path: '/data/structured', query: { pipeline: '订单 清洗' } })
  })

  it('关联任务气泡：状态映射（其余都算空闲）与「还有 N 个」', () => {
    expect(linkedTaskStatus('running')).toEqual({ label: '运行中', tone: 'info' })
    expect(linkedTaskStatus('success')).toEqual({ label: '上次成功', tone: 'success' })
    expect(linkedTaskStatus('failed')).toEqual({ label: '上次失败', tone: 'error' })
    expect(linkedTaskStatus('idle').label).toBe('空闲')
    expect(linkedTaskStatus('weird').label).toBe('空闲')
    expect(moreTasksText(8, 5)).toBe('还有 3 个')
    expect(moreTasksText(5, 5)).toBe('')
  })
})

describe('运行状态与耗时', () => {
  it('列表列：已知状态有图标文案，空值与未知值为 null（显示从未运行）', () => {
    expect(lastRunMeta('success')).toMatchObject({ label: '成功', tone: 'success' })
    expect(lastRunMeta('running')).toMatchObject({ label: '运行中', spin: true })
    expect(lastRunMeta('pending')?.label).toBe('排队中')
    expect(lastRunMeta('cancelled')?.label).toBe('已取消')
    expect(lastRunMeta(null)).toBeNull()
    expect(lastRunMeta('weird')).toBeNull()
  })

  it('历史抽屉：running 叫执行中，未知原样，空值为未知', () => {
    expect(historyRunMeta('running').label).toBe('执行中')
    expect(historyRunMeta('failed').label).toBe('失败')
    expect(historyRunMeta('weird').label).toBe('weird')
    expect(historyRunMeta('').label).toBe('未知')
  })

  it('耗时分档：ms / 一位小数秒 / 分秒；缺值或为负是 -', () => {
    const start = '2026-12-01T00:00:00Z'
    expect(formatRunDuration(start, '2026-12-01T00:00:00.450Z')).toBe('450ms')
    expect(formatRunDuration(start, '2026-12-01T00:00:12.340Z')).toBe('12.3s')
    expect(formatRunDuration(start, '2026-12-01T00:02:05Z')).toBe('2m5s')
    expect(formatRunDuration(start, null)).toBe('-')
    expect(formatRunDuration('2026-12-01T00:00:10Z', start)).toBe('-')
  })
})

describe('筛选、本地插入与更新', () => {
  it('下拉值转筛选，未知值为空串；请求参数空值不传', () => {
    expect(engineFilterOf('python')).toBe('python')
    expect(engineFilterOf('__all__')).toBe('')
    expect(statusFilterOf('draft')).toBe('draft')
    expect(enabledFilterOf('disabled')).toBe('disabled')
    expect(pipelineListParams(filters({ enabled: 'disabled' }), 2, 10)).toEqual({
      search: undefined, engine: undefined, status: undefined, enabled: false, page: 2, page_size: 10,
    })
    expect(hasActiveFilters(filters())).toBe(false)
    expect(hasActiveFilters(filters({ search: 'x' }))).toBe(true)
  })

  it('本地筛选：搜索比名称和 ID，状态两态，启用缺省为真', () => {
    const row = pipeline(42, { name: 'Order Clean', status: 'editing', enabled: undefined })
    expect(matchesFilters(row, filters({ search: 'order' }))).toBe(true)
    expect(matchesFilters(row, filters({ search: '42' }))).toBe(true)
    expect(matchesFilters(row, filters({ search: 'xyz' }))).toBe(false)
    expect(matchesFilters(row, filters({ status: 'draft' }))).toBe(true)
    expect(matchesFilters(row, filters({ status: 'published' }))).toBe(false)
    expect(matchesFilters(row, filters({ enabled: 'enabled' }))).toBe(true)
    expect(matchesFilters(row, filters({ engine: 'n8n' }))).toBe(false)
  })

  it('新建插入：第 1 页插到最前并截断，别的页只加总数，不符合筛选不动', () => {
    const state = { items: [pipeline(1), pipeline(2)], total: 2 }
    const inserted = insertLocally(state, pipeline(3), { filters: filters(), page: 1, pageSize: 2 })
    expect(inserted.items.map((item) => item.id)).toEqual([3, 1])
    expect(inserted).toMatchObject({ total: 3, shown: true })
    expect(insertLocally(state, pipeline(3), { filters: filters(), page: 2, pageSize: 2 })).toMatchObject({ total: 3, shown: false, items: state.items })
    expect(insertLocally(state, pipeline(3), { filters: filters({ status: 'published' }), page: 1, pageSize: 2 })).toMatchObject({ total: 2, shown: false })
    expect(insertedDescription('订单', true)).toBe('「订单」已加入当前列表。')
    expect(insertedDescription('订单', false)).toBe('「订单」已创建，可调整筛选或返回第一页查看。')
  })

  it('编辑后合并：definition.n8n 深合并；不再符合筛选时移除并减总数', () => {
    const current = pipeline(1, { definition: { engine: 'n8n', n8n: { workflow_id: 'w1', n8n_workflow_id: 'w1' } } })
    const merged = mergePipeline(current, { id: 1, definition: { engine: 'n8n', n8n: { webhook_path: 'p' } } })
    expect(merged.definition?.n8n).toEqual({ workflow_id: 'w1', n8n_workflow_id: 'w1', webhook_path: 'p' })
    expect(mergePipeline(current, { id: 1, name: '新' }).definition).toBe(current.definition)

    const state = { items: [pipeline(1), pipeline(2)], total: 5 }
    const kept = updateLocally(state, { ...pipeline(1), name: '改名' }, filters())
    expect(kept).toMatchObject({ total: 5, remains: true })
    expect(kept?.items[0]?.name).toBe('改名')
    const removed = updateLocally(state, { ...pipeline(1), status: 'published' }, filters({ status: 'draft' }))
    expect(removed).toMatchObject({ total: 4, remains: false })
    expect(removed?.items.map((item) => item.id)).toEqual([2])
    expect(updateLocally(state, pipeline(9), filters())).toBeNull()
    expect(updatedDescription('订单', true)).toBe('「订单」的信息已局部更新。')
    expect(updatedDescription('订单', false)).toBe('「订单」已更新，并因当前筛选条件从列表中移除。')
    expect(removeLocally(state, 2)).toEqual({ items: [state.items[0]], total: 4 })
  })
})

describe('确认框与 KPI', () => {
  it('归档与克隆文案照参考，克隆按引擎换说法', () => {
    expect(archiveDescription('订单')).toBe('确认归档流水线「订单」？系统会停用该流水线，并保留发布版本、运行记录和资产湖产物用于审计。')
    expect(cloneDescription(pipeline(1, { name: '订单' }))).toBe('确认克隆流水线「订单」？系统将复制其 Python 脚本与字段契约，生成未发布、未启用的草稿副本，名称在原名称后追加「_复制」尾缀（重名自动递增）。')
    expect(cloneDescription(pipeline(1, { name: '订单', definition: { engine: 'n8n' } }))).toContain('复制其 n8n 工作流编排与字段契约')
  })

  it('近 7 日：成功不为负、失败不超过运行数（公式照参考）', () => {
    expect(trendTotals([{ date: 'd1', runs: 3, errors: 1 }, { date: 'd2', runs: 1, errors: 3 }])).toEqual({ success: 2, failed: 2, total: 4 })
    expect(trendTotals([])).toEqual({ success: 0, failed: 0, total: 0 })
  })

  it('没有 trend_7d 时 4 张卡；有时 5 张，最近失败大于 0 才着色并脉冲', () => {
    const base: PipelineOverview = { total: 3, published: 0, enabled: 1, latest_failed: 0 }
    expect(overviewKpis(base).map((card) => card.label)).toEqual(['流水线总数', '已发布', '已启用', '最近执行失败'])
    expect(overviewKpis(base).find((card) => card.key === 'published')?.active).toBe(false)
    expect(overviewKpis(base).every((card) => card.note === '')).toBe(true)
    const cards = overviewKpis({ ...base, latest_failed: 2, trend_7d: [{ date: 'd', runs: 5, errors: 2 }] })
    expect(cards).toHaveLength(5)
    expect(cards.find((card) => card.key === 'failed')).toMatchObject({ active: true, pulse: true })
    expect(cards.find((card) => card.key === 'trend')).toMatchObject({ value: 5, note: '成功 3 · 失败 2' })
  })
})

describe('新建弹窗', () => {
  it('n8n 可用 = 已配置 + 已启用 + 探活没有明确失败', () => {
    expect(isN8nReady(null)).toBe(false)
    expect(isN8nReady({ configured: true, enabled: true, api_url: 'x' })).toBe(true)
    expect(isN8nReady({ configured: true, enabled: true, api_url: 'x', reachable: false })).toBe(false)
    expect(isN8nReady(N8N_STATUS_FALLBACK)).toBe(false)
  })

  it('不可用提示按顺序判断', () => {
    expect(n8nUnavailableText(null)).toBe('正在检查 n8n 配置状态…')
    expect(n8nUnavailableText({ configured: false, enabled: true, api_url: '' })).toBe('启动配置缺少 n8n 地址或 API Key，请联系管理员在部署环境补齐 N8N_* 并重启平台。')
    expect(n8nUnavailableText({ configured: true, enabled: false, api_url: 'x' })).toBe('n8n 集成当前处于停用状态。')
    expect(n8nUnavailableText({ configured: true, enabled: true, api_url: 'x', reachable: false, error: '超时' })).toBe('n8n 当前不可达：超时')
    expect(n8nUnavailableText({ configured: true, enabled: true, api_url: 'x', reachable: false })).toBe('n8n 当前不可达。')
    expect(n8nUnavailableText({ configured: true, enabled: true, api_url: 'x', reachable: true })).toBe('')
  })

  it('默认引擎：n8n 可用选 n8n，否则 Python；Python 请求体名称去空白', () => {
    expect(defaultCreateEngine(null)).toBe('python')
    expect(defaultCreateEngine({ configured: true, enabled: true, api_url: 'x' })).toBe('n8n')
    expect(pythonCreatePayload('  订单 ', 'd')).toEqual({ name: '订单', description: 'd', definition: { engine: 'python', nodes: [], edges: [], python: {} } })
  })
})

describe('n8n 新建与编排', () => {
  const n8nPipeline = (n8n: Record<string, unknown> | undefined) => pipeline(9, { definition: { engine: 'n8n', nodes: [], edges: [], n8n } })

  it('bootstrap 没有平台流水线 ID 时报参考原文', () => {
    expect(bootstrapPipelineId({ pipelineId: 12 })).toBe(12)
    expect(() => bootstrapPipelineId({ pipelineId: null })).toThrow(BOOTSTRAP_NO_PIPELINE_TEXT)
    expect(() => bootstrapPipelineId(undefined)).toThrow('n8n 流水线已创建，但未生成平台流水线记录。')
  })

  it('新行的工作流 ID 写进 workflow_id，GET 已带时不覆盖', () => {
    const merged = withBootstrapWorkflowId(n8nPipeline({ webhook_path: 'ob-x' }), { n8nWorkflowId: 'wf1' })
    expect(merged.definition?.n8n).toEqual({ webhook_path: 'ob-x', workflow_id: 'wf1' })
    expect(merged.definition?.engine).toBe('n8n')
    expect(merged.definition?.n8n?.n8n_workflow_id).toBeUndefined()
    const kept = n8nPipeline({ workflow_id: 'wf0' })
    expect(withBootstrapWorkflowId(kept, { n8nWorkflowId: 'wf1' })).toBe(kept)
    const noRecordId = n8nPipeline(undefined)
    expect(withBootstrapWorkflowId(noRecordId, { n8nWorkflowId: null })).toBe(noRecordId)
  })

  it('工作流 ID 只读 workflow_id（参考读 n8n_workflow_id 是缺陷）', () => {
    expect(n8nWorkflowId(n8nPipeline({ workflow_id: ' wf1 ' }))).toBe('wf1')
    expect(n8nWorkflowId(n8nPipeline({ workflow_id: 42 }))).toBe('42')
    expect(n8nWorkflowId(n8nPipeline({ n8n_workflow_id: 'legacy' }))).toBe('')
    expect(n8nWorkflowId(pipeline(1))).toBe('')
  })

  it('n8n 编辑器地址：api_url 去掉 /api 及之后与末尾斜杠', () => {
    expect(n8nWebUrl('http://n8n:5678/api/v1')).toBe('http://n8n:5678')
    expect(n8nWebUrl('https://flow.example.com/n8n/api/v1/')).toBe('https://flow.example.com/n8n')
    expect(n8nWebUrl('http://n8n:5678/api')).toBe('http://n8n:5678')
    expect(n8nWebUrl('http://api.example.com/')).toBe('http://api.example.com')
    expect(n8nWebUrl('')).toBe('')
    expect(n8nWebUrl(undefined)).toBe('')
  })

  it('编排地址；缺工作流 ID 优先提示，其次缺 n8n 地址', () => {
    const status = { api_url: 'http://n8n:5678/api/v1' }
    expect(n8nEditorTarget(n8nPipeline({ workflow_id: 'wf1' }), status)).toEqual({ ok: true, url: 'http://n8n:5678/workflow/wf1' })
    expect(n8nEditorTarget(n8nPipeline({}), status)).toEqual({ ok: false, message: N8N_EDITOR_NO_WORKFLOW })
    expect(n8nEditorTarget(n8nPipeline({}), null)).toEqual({ ok: false, message: N8N_EDITOR_NO_WORKFLOW })
    expect(n8nEditorTarget(n8nPipeline({ workflow_id: 'wf1' }), null)).toEqual({ ok: false, message: N8N_EDITOR_NO_URL })
    expect(n8nEditorTarget(n8nPipeline({ workflow_id: 'wf1' }), N8N_STATUS_FALLBACK)).toEqual({ ok: false, message: N8N_EDITOR_NO_URL })
  })
})
