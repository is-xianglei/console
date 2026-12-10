import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../index'
import { getDatasetsOverview } from './datasets'
import { decide } from './governance'
import { runAction, setAutonomyLevel, testFunction } from './editor'
import { getInstanceFacts, getStats, listObjects } from './instances'
import { getGraph } from './network'
import { createDomain, list, listDomains, removeDomain, updateDomain } from './ontologies'
import { createDraft, promote, trialPreflight } from './versions'
import { exportSentinelSkill, getBusinessModel, saveLayout, saveVersionWorkspace } from './workspace'

// 本体模块 http 层只负责拼路径、查询串与请求体：这里打桩 fetch，核对发出去的请求与外壳解包。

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

function queryOf(url: string): Record<string, string> {
  return Object.fromEntries(new URL(url, 'http://localhost').searchParams)
}

beforeEach(() => {
  calls = []
  responder = () => envelope(null)
  const store = new Map<string, string>([['auth_token', 'tk']])
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
    return responder(url)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('本体与版本', () => {
  it('列表只带有值的查询参数，名称去掉首尾空白', async () => {
    responder = () => envelope({ items: [], total: 0, page: 1, page_size: 100 })
    await list({ name: '  设备 ', page: 2, page_size: 100 })
    expect(lastCall().url.split('?')[0]).toBe('/api/ontologies')
    expect(queryOf(lastCall().url)).toEqual({ name: '设备', page: '2', page_size: '100' })
    await listDomains()
    expect(lastCall().url).toBe('/api/ontology-domains')
  })

  it('领域增删改的路径与请求体，删除在用领域抛 domain_in_use', async () => {
    await createDomain({ name: '能源', description: '场站' })
    expect(lastCall()).toMatchObject({ url: '/api/ontology-domains', method: 'POST', body: { name: '能源', description: '场站' } })
    await updateDomain(3, { name: '电力' })
    expect(lastCall()).toMatchObject({ url: '/api/ontology-domains/3', method: 'PUT', body: { name: '电力' } })
    responder = () => envelope(null, 409, { error_code: 'domain_in_use', message: '领域仍被本体使用', details: { ontology_count: 2 } })
    const error = await removeDomain(3).catch((reason: unknown) => reason)
    expect(lastCall()).toMatchObject({ url: '/api/ontology-domains/3', method: 'DELETE' })
    expect(error).toMatchObject({ code: 'domain_in_use', status: 409, details: { ontology_count: 2 } })
  })

  it('草稿、预检、发布的路径与请求体', async () => {
    await createDraft(1, 105)
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/versions/105/drafts', method: 'POST', body: { version_label: '', description: '' } })
    expect(lastCall().body).not.toHaveProperty('recovery_mode')
    await createDraft(1, 101, { recovery_mode: 'current_release_trial', expected_current_release_id: 108 })
    expect(lastCall()).toMatchObject({
      url: '/api/ontologies/1/versions/101/drafts',
      body: { recovery_mode: 'current_release_trial', expected_current_release_id: 108 },
    })
    await trialPreflight(1, 106)
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/versions/106/trial-preflight', method: 'POST' })
    await promote(1, 106, { trial_run_id: 7, impact_hash: 'ih', version_label: '告警升级' })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/versions/106/promote', body: { trial_run_id: 7, impact_hash: 'ih', version_label: '告警升级' } })
  })
})

describe('工作区', () => {
  it('保存工作区冲突时抛出带 current_revision 的 ApiError', async () => {
    responder = () => envelope(null, 409, { error_code: 'conflict', message: '草稿已被修改', details: { current_revision: '5:def' } })
    const payload = { base_revision: '4:abc', object_types: [], link_types: [], actions: [], functions: [] }
    const error = await saveVersionWorkspace(1, 106, payload).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'conflict', status: 409, details: { current_revision: '5:def' } })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/versions/106/workspace', method: 'PUT', body: payload })
  })

  it('布局写到 /layout，body 带 version_id 与 positions', async () => {
    await saveLayout(1, { version_id: 106, positions: { 'l1:ot-a': { x: 1, y: 2 } } })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/layout', method: 'PUT', body: { version_id: 106, positions: { 'l1:ot-a': { x: 1, y: 2 } } } })
  })

  it('业务模型可以是 null', async () => {
    await expect(getBusinessModel(3)).resolves.toBeNull()
    expect(lastCall().url).toBe('/api/ontologies/3/business-model')
  })

  it('哨兵 Skill 导出拿到 zip Blob 与服务端文件名，缺文件名时用哨兵 ID 兜底', async () => {
    responder = () => new Response('zip-bytes', { status: 200, headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="overheat.zip"' } })
    const result = await exportSentinelSkill(1, 'sen-overheat')
    expect(lastCall().url).toBe('/api/ontologies/1/sentinels/sen-overheat/skill')
    expect(result.file_name).toBe('overheat.zip')
    await expect(result.blob.text()).resolves.toBe('zip-bytes')

    responder = () => new Response('zip-bytes', { status: 200, headers: { 'content-type': 'application/zip' } })
    expect((await exportSentinelSkill(1, 'sen-overheat')).file_name).toBe('sen-overheat.zip')
  })
})

describe('实例浏览', () => {
  it('filters 序列化成 JSON 字符串，空取值的属性不传', async () => {
    await listObjects(1, { object_type_id: 'ot-device', page: 1, page_size: 20, keyword: ' 冲压 ', filters: { status: ['运行'], line: [] }, source: 'pipeline' })
    expect(lastCall().url.split('?')[0]).toBe('/api/ontologies/1/instances/objects')
    expect(queryOf(lastCall().url)).toEqual({
      object_type_id: 'ot-device', page: '1', page_size: '20', keyword: '冲压', source: 'pipeline', filters: JSON.stringify({ status: ['运行'] }),
    })
    await listObjects(1, { object_type_id: 'ot-device', filters: { line: [] } })
    expect(queryOf(lastCall().url)).toEqual({ object_type_id: 'ot-device' })
  })

  it('画像按对象或关系类型取，事实按 instance_key 取', async () => {
    await getStats(1, { link_type_id: 'lt-a' })
    expect(queryOf(lastCall().url)).toEqual({ link_type_id: 'lt-a' })
    responder = () => envelope([])
    await getInstanceFacts(1, 'oi_0123456789abcdef01234567', { limit: 5 })
    expect(lastCall().url).toBe('/api/ontologies/1/instances/oi_0123456789abcdef01234567/facts?limit=5')
  })
})

describe('运行与治理', () => {
  it('执行动作、测试函数、切换自治等级、裁决的请求体', async () => {
    await runAction(1, 'act-stop', { target_instance_id: 'oi_1', parameters: { reason: '巡检' } })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/actions/act-stop/run', method: 'POST', body: { target_instance_id: 'oi_1', parameters: { reason: '巡检' }, dry_run: false } })
    await testFunction(1, 'fn-health', { object_props: { run_hours: 10 } })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/functions/fn-health/test', body: { params: {}, object_props: { run_hours: 10 } } })
    await setAutonomyLevel(1, 'act-stop', { level: 'L2' })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/actions/act-stop/autonomy', method: 'PUT', body: { level: 'L2' } })
    await decide(1, 1000042, { decision: 'approved', reason: '已确认', release_id: 105 })
    expect(lastCall()).toMatchObject({ url: '/api/ontologies/1/action-logs/1000042/decision', method: 'POST', body: { decision: 'approved', reason: '已确认', release_id: 105 } })
  })
})

describe('本体网络与数据集', () => {
  it('网络图的本体 ID 用逗号拼接', async () => {
    await getGraph({ ontology_ids: [1, 2], level: 2, limit_per_type: 10, bridge_same_name: false, query: '  ' })
    expect(lastCall().url.split('?')[0]).toBe('/api/ontology-network/graph')
    expect(queryOf(lastCall().url)).toEqual({ ontology_ids: '1,2', level: '2', limit_per_type: '10', bridge_same_name: 'false' })
  })

  it('数据集总览不传页码时逐页取完，传了页码只取一页', async () => {
    const page = (start: number, count: number) => Array.from({ length: count }, (_, index) => ({ id: start + index }))
    responder = (url) => {
      const query = queryOf(url)
      return envelope({ items: query.page === '1' ? page(1, 200) : page(201, 50), total: 250, page: Number(query.page), page_size: 200 })
    }
    const all = await getDatasetsOverview()
    expect(all.items).toHaveLength(250)
    expect(calls.map((call) => queryOf(call.url))).toEqual([{ page: '1', page_size: '200' }, { page: '2', page_size: '200' }])

    calls = []
    await getDatasetsOverview({ page: 2, page_size: 50, source: 'upload' })
    expect(calls.map((call) => queryOf(call.url))).toEqual([{ page: '2', page_size: '50', source: 'upload' }])
  })
})
