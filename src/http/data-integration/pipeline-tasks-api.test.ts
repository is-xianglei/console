import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listCuratedPage } from './curated'
import { previewManualDataset } from './datasets'
import {
  createPipelineTask,
  deletePipelineTask,
  getPipelineTask,
  getPipelineTaskRunAudit,
  getPipelineTaskStats,
  listAllPipelineTaskHistories,
  listPipelineTaskHistories,
  listPipelineTaskOptions,
  listPipelineTasks,
  listSelectablePipelines,
  togglePipelineTask,
  triggerPipelineTask,
  updatePipelineTask,
} from './pipeline-tasks'

// 数据任务池 http 层只负责拼路径、查询串与请求体：打桩 fetch，核对发出的请求与外壳解包。

interface Call {
  url: string
  method: string
  body: unknown
}

let calls: Call[] = []
let responder: (url: string) => Response = () => envelope(null)

function envelope(data: unknown, status = 200, error: Record<string, unknown> | null = null): Response {
  return new Response(JSON.stringify({ data, error, request_id: 'req-1' }), { status, headers: { 'content-type': 'application/json' } })
}

function lastCall(): Call {
  return calls[calls.length - 1]!
}

function pathOf(url: string): string {
  return url.split('?')[0]!
}

function queryOf(url: string): Record<string, string> {
  return Object.fromEntries(new URL(url, 'http://localhost').searchParams)
}

beforeEach(() => {
  calls = []
  responder = () => envelope(null)
  vi.stubGlobal('localStorage', { getItem: () => 'tk', setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
    })
    return responder(url)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const payload = {
  name: '订单入湖',
  description: '每天同步订单',
  pipeline_id: 3,
  write_mode: 'upsert' as const,
  soft_delete_column: '',
  cursor_column: 'updated_at',
  skip_empty: true,
  schedule_type: 'CRON' as const,
  cron_expression: '0 2 * * *',
  interval_seconds: 3600,
  enabled: true,
}

describe('任务列表、统计与候选', () => {
  it('统计、流水线筛选候选、可选流水线的路径', async () => {
    responder = () => envelope({ total: 0, recent_runs: [] })
    await expect(getPipelineTaskStats()).resolves.toEqual({ total: 0, recent_runs: [] })
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/stats', method: 'GET' })
    await listPipelineTaskOptions()
    expect(lastCall().url).toBe('/api/pipeline-tasks/pipeline-options')
    await listSelectablePipelines()
    expect(lastCall().url).toBe('/api/pipeline-tasks/selectable-pipelines')
  })

  it('分页列表：搜索去空白，enabled=false 要带，空值不带', async () => {
    responder = () => envelope({ total: 0, items: [], page: 1, page_size: 10 })
    await listPipelineTasks({ search: '  订单 ', enabled: false, pipeline_id: 3, page: 2, page_size: 20 })
    expect(pathOf(lastCall().url)).toBe('/api/pipeline-tasks')
    expect(queryOf(lastCall().url)).toEqual({ search: '订单', enabled: 'false', pipeline_id: '3', page: '2', page_size: '20' })
    await listPipelineTasks({ search: ' ', status: 'running', page: 1, page_size: 10 })
    expect(queryOf(lastCall().url)).toEqual({ status: 'running', page: '1', page_size: '10' })
  })
})

describe('增删改、启停与触发', () => {
  it('单条、新建、修改、删除的路径与请求体', async () => {
    await getPipelineTask(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/5', method: 'GET' })
    await createPipelineTask(payload)
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks', method: 'POST', body: payload })
    await updatePipelineTask(5, payload)
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/5', method: 'PUT', body: payload })
    responder = () => envelope({ status: 'ok' })
    await expect(deletePipelineTask(5)).resolves.toEqual({ status: 'ok' })
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/5', method: 'DELETE' })
  })

  it('启停与触发走查询串、没有请求体，false 也要带；触发不带 sync', async () => {
    await togglePipelineTask(5, false)
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/5/toggle?enabled=false', method: 'POST', body: undefined })
    await togglePipelineTask(5, true)
    expect(lastCall().url).toBe('/api/pipeline-tasks/5/toggle?enabled=true')
    responder = () => envelope({ status: 'triggered', task_id: 5 })
    await expect(triggerPipelineTask(5)).resolves.toEqual({ status: 'triggered', task_id: 5 })
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/5/trigger?full_refresh=false', method: 'POST', body: undefined })
    await triggerPipelineTask(5, true)
    expect(queryOf(lastCall().url)).toEqual({ full_refresh: 'true' })
  })

  it('执行中触发 409 抛出后端文案', async () => {
    responder = () => envelope(null, 409, { code: 'conflict', message: '任务正在执行，请稍后再试' })
    await expect(triggerPipelineTask(5)).rejects.toMatchObject({ status: 409, message: '任务正在执行，请稍后再试' })
  })
})

describe('执行记录与审计明细', () => {
  it('单任务执行记录带筛选与分页，空值不带', async () => {
    responder = () => envelope({ total: 0, items: [], page: 1, page_size: 10 })
    await listPipelineTaskHistories(5, {
      page: 1,
      page_size: 10,
      status: 'failed',
      trigger_type: 'manual',
      created_from: '2026-11-30T16:00:00.000Z',
      created_to: '2026-12-01T15:59:59.999Z',
    })
    expect(pathOf(lastCall().url)).toBe('/api/pipeline-tasks/5/histories')
    expect(queryOf(lastCall().url)).toEqual({
      page: '1',
      page_size: '10',
      status: 'failed',
      trigger_type: 'manual',
      created_from: '2026-11-30T16:00:00.000Z',
      created_to: '2026-12-01T15:59:59.999Z',
    })
    await listPipelineTaskHistories(5, { page: 2, page_size: 20 })
    expect(queryOf(lastCall().url)).toEqual({ page: '2', page_size: '20' })
  })

  it('全部执行记录多带搜索（去空白）与流水线', async () => {
    responder = () => envelope({ total: 0, items: [], page: 1, page_size: 10 })
    await listAllPipelineTaskHistories({ page: 1, page_size: 50, search: ' 订单 ', pipeline_id: 3, status: 'success' })
    expect(pathOf(lastCall().url)).toBe('/api/pipeline-tasks/histories')
    expect(queryOf(lastCall().url)).toEqual({ page: '1', page_size: '50', search: '订单', pipeline_id: '3', status: 'success' })
  })

  it('审计明细路径带任务与执行记录 ID', async () => {
    await getPipelineTaskRunAudit(5, 88)
    expect(lastCall()).toMatchObject({ url: '/api/pipeline-tasks/5/runs/88/audit', method: 'GET' })
  })
})

describe('联动的已有接口', () => {
  it('成品集分页预览走 GET /datasets/{id}/preview?limit&offset', async () => {
    await previewManualDataset(12, { offset: 20, limit: 10 })
    expect(pathOf(lastCall().url)).toBe('/api/datasets/12/preview')
    expect(queryOf(lastCall().url)).toEqual({ limit: '10', offset: '20' })
  })

  it('成品数据集分页带 task_id', async () => {
    responder = () => envelope({ items: [], total: 0, page: 1, page_size: 10 })
    await listCuratedPage({ task_id: 7, page: 1, page_size: 10 })
    expect(queryOf(lastCall().url)).toEqual({ paginated: 'true', task_id: '7', page: '1', page_size: '10' })
  })
})
