import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, requestUpload } from '../index'
import {
  approveReview,
  deleteCurated,
  exportCurated,
  getCurated,
  getReviewDiff,
  listCuratedPage,
  rejectReview,
  saveReviewEdits,
  startReview,
} from './curated'
import {
  commitImport,
  createTable,
  declareContract,
  deleteDataset,
  editRows,
  exportDataset,
  getImportJob,
  listCurated,
  listManualDatasets,
  listMigrations,
  previewManualDataset,
  startImport,
  startMigration,
  uploadVersion,
} from './datasets'
import { getPublicManualDataset, submitPublicChanges } from './public-sharing'
import { countPendingChanges, createShare, listShareChanges, listShares, reviewShareChange, revokeShare } from './sharing'

// 数据集成 http 层只负责拼路径、查询串与请求体：打桩 fetch / XMLHttpRequest，核对发出的请求与外壳解包。

interface Call {
  url: string
  method: string
  body: unknown
  headers: Record<string, string>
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
  const store = new Map<string, string>([['auth_token', 'tk']])
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
      headers: (init?.headers ?? {}) as Record<string, string>,
    })
    return responder(url)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('数据集', () => {
  it('人工数据集分页固定 source=manual，空搜索不带参数', async () => {
    responder = () => envelope({ items: [], total: 0, page: 2, page_size: 10 })
    await listManualDatasets({ search: '  台账 ', sort_by: 'created_at', page: 2, page_size: 10 })
    expect(lastCall().url.split('?')[0]).toBe('/api/datasets')
    expect(queryOf(lastCall().url)).toEqual({ source: 'manual', search: '台账', sort_by: 'created_at', page: '2', page_size: '10' })
    await listManualDatasets({ search: '  ', page: 1, page_size: 20 })
    expect(queryOf(lastCall().url)).toEqual({ source: 'manual', page: '1', page_size: '20' })
  })

  it('导入任务的查询与提交，任务 ID 做 URL 编码', async () => {
    await getImportJob('a b')
    expect(lastCall()).toMatchObject({ url: '/api/datasets/imports/a%20b', method: 'GET' })
    const payload = { name: '台账', columns: [{ name: 'id', source_key: '编号', display_name: '编号', type: 'string' as const, nullable: false }], primary_key: 'id' }
    await commitImport('job-1', payload)
    expect(lastCall()).toMatchObject({ url: '/api/datasets/imports/job-1/commit', method: 'POST', body: payload })
    await createTable(payload)
    expect(lastCall()).toMatchObject({ url: '/api/datasets/create-table', method: 'POST', body: payload })
  })

  it('上传新版本走 multipart 字段 file，不手动设 Content-Type', async () => {
    const file = new File(['a,b\n1,2'], 'v2.csv', { type: 'text/csv' })
    await uploadVersion(7, file)
    const call = lastCall()
    expect(call).toMatchObject({ url: '/api/datasets/7/upload', method: 'POST' })
    expect(call.body).toBeInstanceOf(FormData)
    expect((call.body as FormData).get('file')).toBeInstanceOf(File)
    expect(call.headers['Content-Type']).toBeUndefined()
    expect(call.headers.Authorization).toBe('Bearer tk')
  })

  it('主键、在线编辑、预览、删除的路径与请求体', async () => {
    await declareContract(7, 'a,b')
    expect(lastCall()).toMatchObject({ url: '/api/datasets/7/contract', method: 'PUT', body: { primary_key: 'a,b' } })
    const edits = { base_version_no: 3, updates: [{ key: { id: '1' }, values: { name: 'B' } }], inserts: [], deletes: [] }
    await editRows(7, edits)
    expect(lastCall()).toMatchObject({ url: '/api/datasets/7/rows/edit', method: 'POST', body: edits })
    await previewManualDataset(7, { limit: 50, offset: 100 })
    expect(lastCall().url.split('?')[0]).toBe('/api/datasets/7/preview')
    expect(queryOf(lastCall().url)).toEqual({ limit: '50', offset: '100' })
    await deleteDataset(7)
    expect(lastCall()).toMatchObject({ url: '/api/datasets/7', method: 'DELETE' })
  })

  it('在线编辑版本冲突与删除被引用：抛 ApiError，带后端文案与 details', async () => {
    responder = () => envelope(null, 409, { error_code: 'conflict', message: '数据已更新到 v4（你正在编辑的是 v3），请刷新后重新修改', details: { current_version_no: 4 } })
    await expect(editRows(7, { base_version_no: 3, updates: [], inserts: [{ values: {} }], deletes: [] })).rejects.toMatchObject({
      status: 409,
      message: '数据已更新到 v4（你正在编辑的是 v3），请刷新后重新修改',
      details: { current_version_no: 4 },
    })
    responder = () => envelope(null, 409, { error_code: 'conflict', message: '被引用', details: { consumers: [{ id: 1, name: 'p', status: 'draft' }], mappings: [] } })
    const error = await deleteDataset(7).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).details.consumers).toHaveLength(1)
  })

  it('导出用文件下载，带回服务端文件名', async () => {
    responder = () => new Response('a,b', { status: 200, headers: { 'Content-Disposition': "attachment; filename*=UTF-8''%E5%8F%B0%E8%B4%A6.csv" } })
    const result = await exportDataset(7, 'csv')
    expect(lastCall().url).toBe('/api/datasets/7/export?format=csv')
    expect(result.fileName).toBe('台账.csv')
  })
})

describe('成品数据集', () => {
  it('不分页的全量列表走 /curated（原 /datasets/curated 已并入），返回数组', async () => {
    responder = () => envelope([{ id: 1 }])
    expect(await listCurated()).toEqual([{ id: 1 }])
    expect(lastCall()).toMatchObject({ url: '/api/curated', method: 'GET' })
  })

  it('分页列表固定 paginated=true，空的流水线与状态不带', async () => {
    responder = () => envelope({ items: [], total: 0, page: 2, page_size: 20 })
    await listCuratedPage({ pipeline: '清洗', status: 'reviewed', page: 2, page_size: 20 })
    expect(lastCall().url.split('?')[0]).toBe('/api/curated')
    expect(queryOf(lastCall().url)).toEqual({ paginated: 'true', pipeline: '清洗', status: 'reviewed', page: '2', page_size: '20' })
    await listCuratedPage({ pipeline: undefined, status: undefined, page: 1, page_size: 10 })
    expect(queryOf(lastCall().url)).toEqual({ paginated: 'true', page: '1', page_size: '10' })
    await getCurated(7)
    expect(lastCall()).toMatchObject({ url: '/api/curated/7', method: 'GET' })
  })

  it('审核视图带 limit / offset，review_id 只在指定时带', async () => {
    await getReviewDiff(7, { limit: 50, offset: 100 })
    expect(lastCall().url.split('?')[0]).toBe('/api/curated/7/review-diff')
    expect(queryOf(lastCall().url)).toEqual({ limit: '50', offset: '100' })
    await getReviewDiff(7, { limit: 20, offset: 0, review_id: 31 })
    expect(queryOf(lastCall().url)).toEqual({ limit: '20', offset: '0', review_id: '31' })
  })

  it('发起审核没有请求体；修正以 {edits} 整批提交', async () => {
    responder = () => envelope({ review_id: 31, status: 'pending', dataset_version_id: 31 })
    expect(await startReview(7)).toEqual({ review_id: 31, status: 'pending', dataset_version_id: 31 })
    expect(lastCall()).toMatchObject({ url: '/api/curated/7/reviews', method: 'POST', body: undefined })
    const edits = [{ row_pk: '["a","b"]', field_name: 'qty', old_value: '1', new_value: '2' }]
    responder = () => envelope({ saved: 1 })
    expect(await saveReviewEdits(31, edits)).toEqual({ saved: 1 })
    expect(lastCall()).toMatchObject({ url: '/api/curated/reviews/31/edits', method: 'POST', body: { edits } })
  })

  it('批准与驳回的 notes 是查询参数，空串也带上', async () => {
    responder = () => envelope({ review_id: 31, status: 'approved', mapping_dispatch: { status: 'queued', event_id: 9, event_status: 'review_pending', durable: true } })
    const approved = await approveReview(31)
    expect(approved.mapping_dispatch?.status).toBe('queued')
    expect(lastCall()).toMatchObject({ url: '/api/curated/reviews/31/approve?notes=', method: 'POST' })
    responder = () => envelope({ review_id: 31, status: 'rejected' })
    await rejectReview(31, '数据 有误')
    expect(lastCall()).toMatchObject({ url: '/api/curated/reviews/31/reject?notes=%E6%95%B0%E6%8D%AE%20%E6%9C%89%E8%AF%AF', method: 'POST' })
  })

  it('导出用文件下载；删除返回 {status, id}，被引用时 409 带 details', async () => {
    responder = () => new Response('a,b', { status: 200, headers: { 'Content-Disposition': "attachment; filename*=UTF-8''%E8%AE%A2%E5%8D%95.xlsx" } })
    const file = await exportCurated(7, 'xlsx')
    expect(lastCall().url).toBe('/api/curated/7/export?format=xlsx')
    expect(file.fileName).toBe('订单.xlsx')

    responder = () => envelope({ status: 'deleted', id: 7 })
    expect(await deleteCurated(7)).toEqual({ status: 'deleted', id: 7 })
    expect(lastCall()).toMatchObject({ url: '/api/curated/7', method: 'DELETE' })

    responder = () => envelope(null, 409, {
      error_code: 'in_use',
      message: '该数据集被 1 条流水线、0 个本体映射引用，请先解除依赖后再删除。',
      details: { pipelines: [{ id: 3, name: '清洗', status: 'published', domain: '通用' }], mappings: [] },
    })
    const error = await deleteCurated(7).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, code: 'in_use' })
    expect((error as ApiError).details.pipelines).toHaveLength(1)
  })
})

describe('迁移到人工数据集', () => {
  it('提交带 curated_dataset_id；任务列表带 limit', async () => {
    responder = () => envelope({ job_id: 'u-1', status: 'queued', progress: 5 })
    expect(await startMigration(7)).toMatchObject({ job_id: 'u-1', status: 'queued' })
    expect(lastCall()).toMatchObject({ url: '/api/datasets/migrations', method: 'POST', body: { curated_dataset_id: 7 } })
    responder = () => envelope([])
    expect(await listMigrations()).toEqual([])
    expect(lastCall()).toMatchObject({ url: '/api/datasets/migrations?limit=20', method: 'GET' })
  })

  it('没有已批准版本时抛后端文案', async () => {
    responder = () => envelope(null, 409, { error_code: 'conflict', message: '该成品数据集尚无已审核通过的版本，不能迁移' })
    await expect(startMigration(7)).rejects.toMatchObject({ status: 409, message: '该成品数据集尚无已审核通过的版本，不能迁移' })
  })
})

describe('分享与审批', () => {
  it('分享链接的增查停', async () => {
    await createShare(5, { permission: 'edit', label: ' 供应商 ', expires_in_days: null })
    expect(lastCall()).toMatchObject({ url: '/api/manual-dataset-sharing/5/shares', method: 'POST', body: { permission: 'edit', label: ' 供应商 ', expires_in_days: null } })
    responder = () => envelope([])
    await listShares(5)
    expect(lastCall()).toMatchObject({ url: '/api/manual-dataset-sharing/5/shares', method: 'GET' })
    await revokeShare(9)
    expect(lastCall()).toMatchObject({ url: '/api/manual-dataset-sharing/shares/9', method: 'DELETE' })
  })

  it('审批任务分页、待审批数与审批', async () => {
    responder = () => envelope({ items: [], total: 3, page: 1, page_size: 1 })
    await listShareChanges({ status: 'approved', search: ' 台账 ', page: 2, page_size: 20 })
    expect(lastCall().url.split('?')[0]).toBe('/api/manual-dataset-sharing/changes')
    expect(queryOf(lastCall().url)).toEqual({ status: 'approved', search: '台账', page: '2', page_size: '20' })
    expect(await countPendingChanges()).toBe(3)
    expect(queryOf(lastCall().url)).toEqual({ status: 'pending', page: '1', page_size: '1' })
    await reviewShareChange(11, { decision: 'reject', comment: '格式不对' })
    expect(lastCall()).toMatchObject({ url: '/api/manual-dataset-sharing/changes/11/review', method: 'POST', body: { decision: 'reject', comment: '格式不对' } })
  })
})

describe('公开分享', () => {
  it('不带 Authorization，自己拆外壳', async () => {
    const payload = { dataset: { id: 1 }, share: { permission: 'view' }, changes: [] }
    responder = () => envelope(payload)
    const result = await getPublicManualDataset('t/k', { offset: 50, limit: 50 })
    expect(result).toEqual(payload)
    expect(lastCall().url.split('?')[0]).toBe('/api/public/manual-datasets/t%2Fk')
    expect(queryOf(lastCall().url)).toEqual({ offset: '50', limit: '50' })
    expect(lastCall().headers).not.toHaveProperty('Authorization')
  })

  it('提交修改带 JSON 头；失败时抛后端文案，无文案时给兜底', async () => {
    responder = () => envelope(null, 409, { error_code: 'conflict', message: '已有一份修改正在审批，请等待审批完成后再提交' })
    const edits = { base_version_no: 1, updates: [], inserts: [{ values: { id: '1' } }], deletes: [] }
    await expect(submitPublicChanges('tk', edits)).rejects.toMatchObject({ status: 409, message: '已有一份修改正在审批，请等待审批完成后再提交' })
    expect(lastCall()).toMatchObject({ url: '/api/public/manual-datasets/tk/changes', method: 'POST', body: edits })
    expect(lastCall().headers).toEqual({ 'Content-Type': 'application/json' })
    responder = () => new Response('<html>', { status: 502 })
    await expect(getPublicManualDataset('tk', { offset: 0, limit: 50 })).rejects.toMatchObject({ status: 502, message: '请求失败，请稍后重试' })
  })
})

// ===== 带进度的上传（XMLHttpRequest） =====

class FakeXhr {
  static last: FakeXhr | null = null
  method = ''
  url = ''
  headers: Record<string, string> = {}
  status = 0
  responseText = ''
  sent: unknown = null
  aborted = false
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null

  constructor() {
    FakeXhr.last = this
  }

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }

  send(body: unknown) {
    this.sent = body
  }

  abort() {
    this.aborted = true
    this.onabort?.()
  }

  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent)
  }

  finish(status: number, body: unknown) {
    this.status = status
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body)
    this.onload?.()
  }
}

describe('requestUpload', () => {
  beforeEach(() => {
    FakeXhr.last = null
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
  })

  it('带鉴权头、回报进度、拆外壳', async () => {
    const progress: number[] = []
    const promise = startImport(new File(['x'], '台账.csv'), { onProgress: (percent) => progress.push(percent) })
    const xhr = FakeXhr.last!
    expect(xhr).toMatchObject({ method: 'POST', url: '/api/datasets/imports', headers: { Authorization: 'Bearer tk' } })
    expect((xhr.sent as FormData).get('file')).toBeInstanceOf(File)
    xhr.progress(1, 3)
    xhr.progress(3, 3)
    xhr.finish(202, { data: { job_id: 'j1', status: 'queued' }, error: null, request_id: 'r' })
    await expect(promise).resolves.toEqual({ job_id: 'j1', status: 'queued' })
    expect(progress).toEqual([33, 100])
  })

  it('业务错误抛 ApiError，非 JSON 保留状态码，网络错误 status 0', async () => {
    const failed = requestUpload('/x', new FormData())
    FakeXhr.last!.finish(503, { data: null, error: { error_code: 'task_queue_unavailable', message: '后台任务通道不可用' }, request_id: 'r' })
    await expect(failed).rejects.toMatchObject({ status: 503, code: 'task_queue_unavailable', message: '后台任务通道不可用' })

    const html = requestUpload('/x', new FormData())
    FakeXhr.last!.finish(413, '<html>too large</html>')
    await expect(html).rejects.toMatchObject({ status: 413, message: 'HTTP 413' })

    const offline = requestUpload('/x', new FormData())
    FakeXhr.last!.onerror?.()
    await expect(offline).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' })
  })

  it('中止后 reject AbortError', async () => {
    const controller = new AbortController()
    const promise = requestUpload('/x', new FormData(), { signal: controller.signal })
    controller.abort()
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(FakeXhr.last!.aborted).toBe(true)
    await expect(requestUpload('/x', new FormData(), { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
