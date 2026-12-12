import * as fileAssetsApi from '@/http/data-integration/file-assets'
import type { PipelineFileRef } from '@/interfaces/data-integration/model'
import { absoluteApiUrl, authenticatedFileUrl, fileRequestPath, shareUrlOf } from './file-asset-model'

// 文件资产的浏览器侧操作（下载保存、复制地址）：附件操作卡与附件下载页共用。地址换算等纯逻辑在 file-asset-model。

/** 用 <a download> 把 blob 存成文件。 */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/** 带登录态下载附件并保存；文件名优先用 file_ref.name（照参考），其次响应头。 */
export async function downloadPipelineFile(file: Pick<PipelineFileRef, 'name' | 'download_url'>): Promise<void> {
  const path = fileRequestPath(file.download_url, window.location.origin)
  if (path === null) throw new Error('附件地址无效')
  const { blob, fileName } = await fileAssetsApi.downloadFileAsset(path)
  saveBlob(blob, file.name || fileName || 'attachment')
}

/** 写剪贴板：先用 Clipboard API，失败再退到 execCommand('copy')；都失败时抛错。 */
export async function writeClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    if (!ok) throw new Error('copy failed')
  }
}

/** 登录后下载地址（控制台 history 路由的绝对地址）。 */
export function authenticatedDownloadUrl(file: Pick<PipelineFileRef, 'id' | 'authenticated_url'>): string {
  return authenticatedFileUrl(file, window.location.origin, import.meta.env.BASE_URL)
}

/** 每次都向服务端要当前的匿名分享地址（忽略行里可能已吊销或轮换的旧 share_url，照参考），返回绝对地址。 */
export async function ensureAnonymousUrl(file: Pick<PipelineFileRef, 'id'>): Promise<string> {
  const share = await fileAssetsApi.shareFileAsset(file.id)
  return absoluteApiUrl(shareUrlOf(share), window.location.origin)
}
