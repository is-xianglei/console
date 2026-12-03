import type { FileAssetShare, PipelineFileRef } from '@/interfaces/data-integration/model'
import { request, requestFile } from '../index'

// 流水线文件资产（/api/file-assets，D3b）：读规范 file_ref、带登录态下载、匿名分享的生成与吊销。
// 免登录的匿名下载（/api/public/file-assets/{token}/download）由浏览器直接打开，不经这里。

function assetPath(assetId: string): string {
  return `/file-assets/${encodeURIComponent(assetId)}`
}

/** 规范 file_ref（GET /file-assets/{id}）；不存在、已删除或已过期 404「附件不存在或已过期」。 */
export function getFileAsset(assetId: string): Promise<PipelineFileRef> {
  return request<PipelineFileRef>(assetPath(assetId))
}

/** 生成或取得匿名分享（POST /file-assets/{id}/share），返回 share_url；所有者或管理员，否则 403。 */
export function shareFileAsset(assetId: string): Promise<FileAssetShare> {
  return request<FileAssetShare>(`${assetPath(assetId)}/share`, { method: 'POST' })
}

/** 吊销匿名分享（DELETE /file-assets/{id}/share），旧地址立即失效。 */
export function revokeFileAssetShare(assetId: string): Promise<FileAssetShare> {
  return request<FileAssetShare>(`${assetPath(assetId)}/share`, { method: 'DELETE' })
}

/**
 * 带登录态下载（GET {API_BASE}{path}）。path 是 file_ref.download_url 去掉后端 /api 前缀后的接口路径
 * （由 file-asset-model 的 fileRequestPath 换算），鉴权头与其他接口一致；失败时解析统一外壳抛 ApiError。
 */
export function downloadFileAsset(path: string): Promise<{ blob: Blob; fileName: string | null }> {
  return requestFile(path)
}
