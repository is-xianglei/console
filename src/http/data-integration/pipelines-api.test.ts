import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listPipelines } from './datasets'
import {
  archivePipeline,
  bootstrapN8nPipeline,
  cancelScript,
  clonePipeline,
  createPipeline,
  dryRunPipeline,
  executeScript,
  getDryRunRows,
  getPipeline,
  getPipelineRun,
  getStewardStatus,
  listPipelinePage,
  listPipelineRuns,
  listScriptVersions,
  publishPipeline,
  saveScript,
  setPipelineEnabled,
  updatePipeline,
  validateDefinitions,
} from './pipelines'

// 流水线 http 层只负责拼路径、查询串与请求体：打桩 fetch，核对发出的请求与外壳解包。

interface Call {
  url: string
  method: string
  body: unknown
  signal: AbortSignal | null | undefined
}

let calls: Call[] = []
let responder: (url: string) => Response = () => envelope(null)

function envelope(data: unknown, status = 200, error: Record<string, unknown> | null = null): Response {
  return new Response(JSON.stringify({ data, error, request_id: 'req-1' }), { status, headers: { 'content-type': 'application/json' } })
}

function lastCall(): Call {
  return calls[calls.length - 1]!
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
      signal: init?.signal,
    })
    return responder(url)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('流水线列表与增删改', () => {
  it('分页列表固定 paginated=true，搜索去空白，enabled=false 也要带上', async () => {
    responder = () => envelope({ items: [], total: 0, page: 1, page_size: 10, overview: null })
    await listPipelinePage({ search: '  订单 ', engine: 'python', status: 'draft', enabled: false, page: 2, page_size: 10 })
    expect(lastCall().url.split('?')[0]).toBe('/api/pipelines')
    expect(queryOf(lastCall().url)).toEqual({
      search: '订单', engine: 'python', status: 'draft', enabled: 'false', page: '2', page_size: '10', paginated: 'true',
    })
    await listPipelinePage({ search: ' ', page: 1, page_size: 20 })
    expect(queryOf(lastCall().url)).toEqual({ page: '1', page_size: '20', paginated: 'true' })
  })

  it('不分页的流水线数组仍走 GET /pipelines，不带任何参数', async () => {
    responder = () => envelope([{ id: 1, name: 'p', status: 'published' }])
    const result = await listPipelines()
    expect(lastCall().url).toBe('/api/pipelines')
    expect(result).toEqual([{ id: 1, name: 'p', status: 'published' }])
  })

  it('单条、新建、修改、归档、克隆的路径与请求体', async () => {
    await getPipeline(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5', method: 'GET' })
    const payload = { name: '订单', description: '', definition: { engine: 'python', nodes: [], edges: [], python: {} } }
    await createPipeline(payload)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines', method: 'POST', body: payload })
    await updatePipeline(5, { name: '订单2', description: 'd' })
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5', method: 'PUT', body: { name: '订单2', description: 'd' } })
    await archivePipeline(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5', method: 'DELETE' })
    await clonePipeline(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/clone', method: 'POST' })
  })

  it('发布缺省 enable=false，启停传 enabled', async () => {
    await publishPipeline(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/publish', method: 'POST', body: { enable: false } })
    await setPipelineEnabled(5, true)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/enabled', method: 'PATCH', body: { enabled: true } })
  })

  it('接口报错抛出后端文案', async () => {
    responder = () => envelope(null, 400, { code: 'validation_failed', message: '只有已发布的流水线才能启用。请先在编辑向导中完成发布。' })
    await expect(setPipelineEnabled(5, true)).rejects.toMatchObject({ status: 400, message: '只有已发布的流水线才能启用。请先在编辑向导中完成发布。' })
  })
})

describe('试运行、校验与运行记录', () => {
  it('试运行缺省 max_rows=100，分页取行编码 dry_run_id', async () => {
    await dryRunPipeline(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/dry-run?max_rows=100', method: 'POST' })
    await getDryRunRows(5, 'a b', { output_index: 0, page: 3, page_size: 50 })
    expect(lastCall().url.split('?')[0]).toBe('/api/pipelines/5/dry-run/a%20b/rows')
    expect(queryOf(lastCall().url)).toEqual({ output_index: '0', page: '3', page_size: '50' })
  })

  it('字段契约校验：dry_run_id 走查询串，契约放请求体', async () => {
    const defs = [{ source_key: 'id', field_key: 'id', field_name: '编号', field_type: 'integer', is_primary_key: true, nullable: false }]
    await validateDefinitions(5, 'uuid-1', defs)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/validate-definitions?dry_run_id=uuid-1', method: 'POST', body: { column_definitions: defs } })
  })

  it('运行列表与单次运行', async () => {
    responder = () => envelope([])
    await listPipelineRuns(5)
    expect(lastCall().url).toBe('/api/pipelines/5/runs')
    await listPipelineRuns(5, 20)
    expect(lastCall().url).toBe('/api/pipelines/5/runs?limit=20')
    await getPipelineRun(9)
    expect(lastCall().url).toBe('/api/pipelines/runs/9')
  })
})

describe('Python 脚本与 n8n 状态', () => {
  it('执行带 AbortSignal，取消、保存、历史版本的路径与请求体', async () => {
    const controller = new AbortController()
    await executeScript(5, 'result = []', controller.signal)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/script/execute', method: 'POST', body: { script: 'result = []' } })
    expect(lastCall().signal).toBe(controller.signal)
    await cancelScript(5)
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/script/cancel', method: 'POST' })
    await saveScript(5, 'result = []')
    expect(lastCall()).toMatchObject({ url: '/api/pipelines/5/script', method: 'PUT', body: { script: 'result = []' } })
    responder = () => envelope({ items: [] })
    await expect(listScriptVersions(5)).resolves.toEqual({ items: [] })
    expect(lastCall().url).toBe('/api/pipelines/5/script/versions')
  })

  it('n8n 状态读 GET /steward/status', async () => {
    responder = () => envelope({ n8n: { configured: false, enabled: true, api_url: '' }, python: { configured: true }, llmReady: false, pipelineCounts: {} })
    const status = await getStewardStatus()
    expect(lastCall().url).toBe('/api/steward/status')
    expect(status.n8n.configured).toBe(false)
  })

  it('n8n 骨架工作流走 POST /steward/pipelines/bootstrap，返回 record', async () => {
    responder = () => envelope({ record: { id: 3, name: '订单', n8nWorkflowId: 'wf1', pipelineId: 12 } }, 201)
    const result = await bootstrapN8nPipeline({ name: '订单', description: '' })
    expect(lastCall()).toMatchObject({ url: '/api/steward/pipelines/bootstrap', method: 'POST', body: { name: '订单', description: '' } })
    expect(result.record.pipelineId).toBe(12)
    responder = () => envelope(null, 400, { message: '已存在同名受管流水线「订单」，请换一个名称。' })
    await expect(bootstrapN8nPipeline({ name: '订单', description: '' })).rejects.toThrow('已存在同名受管流水线「订单」，请换一个名称。')
  })
})
