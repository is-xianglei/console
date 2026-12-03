// 流水线文件资产（D3b）的纯逻辑：输出单元格里的 file_ref 识别、文件大小格式化、
// 后端相对地址 → 可请求路径 / 可复制的绝对地址、登录下载页地址、下载报错文案。
// 试运行弹窗、编辑向导的样本表与分页表、附件下载页共用。

import { API_BASE, ApiError } from '@/http/index'
import type { FileAssetShare, PipelineFileRef } from '@/interfaces/data-integration/model'
import { errorText } from '../structured/field-contract'

/** 后端返回的地址里的接口前缀（AgentOS 统一挂在 /api 下）；前端请求时换成 API_BASE。 */
export const BACKEND_API_PREFIX = '/api'

/** 一个单元格最多渲染的附件卡数（照参考试运行弹窗）。 */
export const MAX_FILE_REFS_PER_CELL = 4

/** 附件下载页的默认报错（照参考）。 */
export const FILE_DOWNLOAD_FALLBACK = '附件不存在、已过期，或当前账号无权访问。'

// ============================================================
// file_ref 识别
// ============================================================

/** $type 为 file_ref，且 id、name、download_url 都是字符串（照参考）。 */
export function isPipelineFileRef(value: unknown): value is PipelineFileRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Partial<PipelineFileRef>
  return item.$type === 'file_ref'
    && typeof item.id === 'string'
    && typeof item.name === 'string'
    && typeof item.download_url === 'string'
}

/** 递归找出单元格值里的全部文件引用，按 id 去重、保持出现顺序；命中的引用不再往里找。 */
export function fileRefsIn(value: unknown): PipelineFileRef[] {
  const refs: PipelineFileRef[] = []
  const seen = new Set<string>()
  const visit = (item: unknown) => {
    if (isPipelineFileRef(item)) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        refs.push(item)
      }
      return
    }
    if (Array.isArray(item)) item.forEach(visit)
    else if (item && typeof item === 'object') Object.values(item as Record<string, unknown>).forEach(visit)
  }
  visit(value)
  return refs
}

/** 一个单元格要渲染的附件卡：最多 MAX_FILE_REFS_PER_CELL 个；没有附件时为空数组，按普通文本显示。 */
export function cellFileRefs(value: unknown, limit = MAX_FILE_REFS_PER_CELL): PipelineFileRef[] {
  return fileRefsIn(value).slice(0, limit)
}

export function fileCellKey(rowIndex: number, column: string): string {
  return `${rowIndex}\u0000${column}`
}

/**
 * 一张表里含附件的单元格，键为 fileCellKey(行下标, 列名)，值为要渲染的附件卡；没有附件的格不出现。
 * 表格渲染时一次算好，避免每格在模板里重复递归。
 */
export function fileRefCells(
  rows: readonly Record<string, unknown>[],
  columns: readonly string[],
  limit = MAX_FILE_REFS_PER_CELL,
): Map<string, PipelineFileRef[]> {
  const cells = new Map<string, PipelineFileRef[]>()
  rows.forEach((row, rowIndex) => {
    for (const column of columns) {
      const refs = cellFileRefs(row?.[column], limit)
      if (refs.length) cells.set(fileCellKey(rowIndex, column), refs)
    }
  })
  return cells
}

/** 文件大小：非法值「未知大小」，不足 1024 为 B，其余保留 1 位小数的 KB / MB（照参考，没有 GB）。 */
export function formatFileSize(size: unknown): string {
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return '未知大小'
  if (size < 1024) return `${size} B`
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 ** 2).toFixed(1)} MB`
}

// ============================================================
// 地址
// ============================================================

/** 带协议的绝对地址（http:、https:、blob: 等）原样使用。 */
function hasProtocol(value: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(value)
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

/** /api/xxx → /xxx；不是后端接口地址时为 null。 */
export function backendApiPath(url: string): string | null {
  const raw = url.trim()
  if (raw === BACKEND_API_PREFIX) return ''
  if (raw.startsWith(`${BACKEND_API_PREFIX}/`) || raw.startsWith(`${BACKEND_API_PREFIX}?`)) return raw.slice(BACKEND_API_PREFIX.length)
  return null
}

/**
 * 下载用的接口路径（相对 API_BASE，交给 requestFile 拼前缀并带 Authorization）。
 * 只接受后端接口地址：/api/... 相对地址，或同源的绝对地址；其他来源返回 null，不把登录令牌发到别的域。
 */
export function fileRequestPath(url: string, origin: string): string | null {
  const raw = url.trim()
  if (!raw) return null
  if (!hasProtocol(raw)) return raw.startsWith('//') ? null : backendApiPath(raw)
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }
  if (parsed.origin !== origin) return null
  return backendApiPath(`${parsed.pathname}${parsed.search}`)
}

/**
 * 后端相对地址 → 可复制的绝对地址：带协议的不变；/api/... 换成 API_BASE（相对前缀时补当前 origin）；
 * 其余以 / 开头的补 origin。空地址抛错「附件地址为空」（照参考）。
 */
export function absoluteApiUrl(url: string, origin: string, apiBase: string = API_BASE): string {
  const raw = url.trim()
  if (!raw) throw new Error('附件地址为空')
  if (hasProtocol(raw)) return raw
  const apiPath = backendApiPath(raw)
  if (apiPath !== null) {
    const base = trimTrailingSlash(apiBase)
    const root = hasProtocol(base) ? base : `${origin}${base.startsWith('/') || !base ? base : `/${base}`}`
    return `${root}${apiPath}`
  }
  if (raw.startsWith('/')) return `${origin}${raw}`
  return new URL(raw, `${origin}/`).toString()
}

/** 控制台的部署前缀：BASE_URL「/」为空串，「/console/」或「console」为「/console」。 */
function appPrefix(baseUrl: string): string {
  const trimmed = trimTrailingSlash(baseUrl.trim())
  if (!trimmed) return ''
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/**
 * 登录后下载地址（history 路由）：{origin}{BASE_URL}file-assets/{id}/download。
 * 后端给的 authenticated_url 是相对路径 /file-assets/{id}/download，补上 origin 与部署前缀；带协议的原样使用；缺失时按 id 拼。
 */
export function authenticatedFileUrl(ref: Pick<PipelineFileRef, 'id' | 'authenticated_url'>, origin: string, baseUrl: string): string {
  const raw = ref.authenticated_url?.trim()
  if (raw && hasProtocol(raw)) return raw
  const prefix = `${origin}${appPrefix(baseUrl)}`
  if (raw && raw.startsWith('/') && !raw.startsWith('//')) return `${prefix}${raw}`
  return `${prefix}/file-assets/${encodeURIComponent(ref.id)}/download`
}

/** 生成匿名分享的返回里取 share_url；没有时抛错（照参考「服务端未返回匿名分享地址」）。 */
export function shareUrlOf(share: Pick<FileAssetShare, 'share_url'> | null | undefined): string {
  const url = share?.share_url
  if (typeof url !== 'string' || !url.trim()) throw new Error('服务端未返回匿名分享地址')
  return url
}

// ============================================================
// 附件下载页
// ============================================================

/** 下载页报错：取后端文案；没有文案的 403 等（ApiError 只有「HTTP 403」）落到默认文案（照参考）。 */
export function fileDownloadErrorText(error: unknown): string {
  if (error instanceof ApiError && /^HTTP \d+$/.test(error.message.trim())) return FILE_DOWNLOAD_FALLBACK
  return errorText(error, FILE_DOWNLOAD_FALLBACK)
}
