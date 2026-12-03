import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadFileAsset, getFileAsset, revokeFileAssetShare, shareFileAsset } from './file-assets'

// 文件资产 http 层：打桩 fetch，核对路径、方法、鉴权头与外壳解包。

interface Call {
  url: string
  method: string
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

beforeEach(() => {
  calls = []
  responder = () => envelope(null)
  vi.stubGlobal('localStorage', { getItem: () => 'tk', setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string> })
    return responder(url)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('文件资产接口', () => {
  it('读 file_ref、生成与吊销分享，资产 ID 编码进路径', async () => {
    responder = () => envelope({ $type: 'file_ref', id: 'a b', name: 'x.pdf', size: 1, download_url: '/api/file-assets/a%20b/download' })
    await expect(getFileAsset('a b')).resolves.toMatchObject({ name: 'x.pdf' })
    expect(lastCall()).toMatchObject({ url: '/api/file-assets/a%20b', method: 'GET' })

    responder = () => envelope({ asset_id: 'a', share_url: '/api/public/file-assets/tk/download' })
    await expect(shareFileAsset('a')).resolves.toMatchObject({ share_url: '/api/public/file-assets/tk/download' })
    expect(lastCall()).toMatchObject({ url: '/api/file-assets/a/share', method: 'POST' })

    responder = () => envelope({ asset_id: 'a', share_url: null, status: 'revoked' })
    await revokeFileAssetShare('a')
    expect(lastCall()).toMatchObject({ url: '/api/file-assets/a/share', method: 'DELETE' })
  })

  it('下载带 Authorization，拿回 blob 与响应头文件名；失败抛后端文案', async () => {
    responder = () => new Response('pdf-bytes', { status: 200, headers: { 'Content-Disposition': "attachment; filename*=UTF-8''%E6%8A%A5%E5%91%8A.pdf" } })
    const result = await downloadFileAsset('/file-assets/a/download')
    expect(lastCall()).toMatchObject({ url: '/api/file-assets/a/download', method: 'GET' })
    expect(lastCall().headers.Authorization).toBe('Bearer tk')
    expect(result.fileName).toBe('报告.pdf')
    expect(await result.blob.text()).toBe('pdf-bytes')

    responder = () => envelope(null, 404, { message: '附件不存在或已过期' })
    await expect(downloadFileAsset('/file-assets/a/download')).rejects.toThrow('附件不存在或已过期')
  })
})
