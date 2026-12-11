import type {
  LookupArtifactRequest,
  LookupArtifactResponse,
  UploadArtifactRequest,
  UploadArtifactResponse,
} from '../interfaces/artifact/api'
import { request, requestUpload, type UploadOptions } from './index'

// Web Crypto 需要完整文件缓冲区；排队计算避免同时为多份大附件分配整份副本。
let artifactDigestQueue: Promise<void> = Promise.resolve()

function throwIfAborted(signal?: AbortSignal) {
  if (!signal?.aborted) return
  throw Object.assign(new Error('附件处理已取消'), { name: 'AbortError' })
}

/** 对文件原始字节计算 SHA-256，供上传前查重使用。 */
export function getArtifactSha256(file: File, signal?: AbortSignal): Promise<string> {
  const digest = artifactDigestQueue.then(async () => {
    throwIfAborted(signal)
    if (!globalThis.crypto?.subtle) throw new Error('当前环境不支持附件查重')
    const bytes = await file.arrayBuffer()
    throwIfAborted(signal)
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    throwIfAborted(signal)
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  })
  artifactDigestQueue = digest.then(() => undefined, () => undefined)
  return digest
}

/** 上传前按 SHA-256 和字节数查询当前用户、工作区已有的附件。 */
export function lookupArtifact(
  payload: LookupArtifactRequest,
  options: Pick<UploadOptions, 'signal'> = {},
): Promise<LookupArtifactResponse> {
  return request<LookupArtifactResponse>('/artifacts/lookup', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal: options.signal,
  })
}

/** 上传会话附件（POST /api/artifacts，multipart 字段 file）。 */
export function uploadArtifact(
  payload: UploadArtifactRequest,
  options: Pick<UploadOptions, 'onProgress' | 'signal'> = {},
): Promise<UploadArtifactResponse> {
  const form = new FormData()
  form.append('file', payload.file)
  return requestUpload<UploadArtifactResponse>('/artifacts', form, options)
}
