import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getArtifactSha256, lookupArtifact, uploadArtifact } from './artifact'

class FakeXhr {
  static last: FakeXhr | null = null
  method = ''
  url = ''
  headers: Record<string, string> = {}
  status = 0
  responseText = ''
  sent: unknown = null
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
    this.onabort?.()
  }

  finish(status: number, body: unknown) {
    this.status = status
    this.responseText = JSON.stringify(body)
    this.onload?.()
  }
}

describe('附件上传接口', () => {
  beforeEach(() => {
    FakeXhr.last = null
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    vi.stubGlobal('localStorage', { getItem: () => 'test-token' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POST /artifacts 并以 file 字段上传，返回附件元数据', async () => {
    const promise = uploadArtifact({ file: new File(['report'], 'report.pdf') })
    const xhr = FakeXhr.last!
    expect(xhr).toMatchObject({
      method: 'POST',
      url: '/api/artifacts',
      headers: { Authorization: 'Bearer test-token' },
    })
    expect((xhr.sent as FormData).get('file')).toBeInstanceOf(File)

    const artifact = {
      id: 'artifact-1',
      filename: 'report.pdf',
      content_type: 'application/pdf',
      size: 6,
      sha256: 'abc123',
      created_at: '2026-12-11T10:20:30.000000+00:00',
    }
    xhr.finish(200, { data: artifact, error: null, request_id: 'request-1' })
    await expect(promise).resolves.toEqual(artifact)
  })

  it('按文件原始字节计算 SHA-256', async () => {
    const file = new File(['abc'], 'example.txt')
    await expect(getArtifactSha256(file)).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })

  it('POST /artifacts/lookup 并提交 SHA-256 与文件字节数', async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ data: null, error: null, request_id: 'request-lookup' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)

    await expect(lookupArtifact({
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      size: 3,
    })).resolves.toBeNull()

    expect(fetchMock).toHaveBeenCalledWith('/api/artifacts/lookup', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        size: 3,
      }),
      headers: expect.objectContaining({
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      }),
    }))
  })

  it('查重命中时返回已有附件对象', async () => {
    const artifact = {
      id: 'existing-artifact',
      filename: 'existing.txt',
      content_type: 'text/plain',
      size: 3,
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      created_at: '2026-12-11T10:20:30.000000+00:00',
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ data: artifact, error: null, request_id: 'request-lookup' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )))

    await expect(lookupArtifact({ sha256: artifact.sha256, size: artifact.size })).resolves.toEqual(artifact)
  })
})
