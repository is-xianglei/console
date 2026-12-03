import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http/index'
import type { PipelineFileRef } from '@/interfaces/data-integration/model'
import {
  FILE_DOWNLOAD_FALLBACK,
  MAX_FILE_REFS_PER_CELL,
  absoluteApiUrl,
  authenticatedFileUrl,
  backendApiPath,
  cellFileRefs,
  fileCellKey,
  fileDownloadErrorText,
  fileRefCells,
  fileRefsIn,
  fileRequestPath,
  formatFileSize,
  isPipelineFileRef,
  shareUrlOf,
} from './file-asset-model'

function ref(id: string, patch: Partial<PipelineFileRef> = {}): PipelineFileRef {
  return {
    $type: 'file_ref',
    id,
    name: `${id}.pdf`,
    size: 2048,
    content_type: 'application/pdf',
    sha256: 'abc',
    download_url: `/api/file-assets/${id}/download`,
    authenticated_url: `/file-assets/${id}/download`,
    share_url: null,
    ...patch,
  }
}

describe('file_ref 识别', () => {
  it('$type 为 file_ref 且 id、name、download_url 都是字符串才算', () => {
    expect(isPipelineFileRef(ref('a'))).toBe(true)
    expect(isPipelineFileRef({ $type: 'file_ref', id: 'a', name: 'x' })).toBe(false)
    expect(isPipelineFileRef({ $type: 'file_ref', id: 1, name: 'x', download_url: '/api/x' })).toBe(false)
    expect(isPipelineFileRef({ $type: 'file', id: 'a', name: 'x', download_url: '/api/x' })).toBe(false)
    expect(isPipelineFileRef(null)).toBe(false)
    expect(isPipelineFileRef('file_ref')).toBe(false)
    expect(isPipelineFileRef([ref('a')])).toBe(false)
  })

  it('递归找出数组与对象里的引用，按 id 去重并保持顺序', () => {
    const value = {
      main: ref('a'),
      list: [ref('b'), { nested: [ref('a', { name: '重复.pdf' }), ref('c')] }],
      text: 'hello',
      count: 3,
    }
    expect(fileRefsIn(value).map((item) => item.id)).toEqual(['a', 'b', 'c'])
    expect(fileRefsIn(value)[0]!.name).toBe('a.pdf')
    expect(fileRefsIn(ref('x')).map((item) => item.id)).toEqual(['x'])
    expect(fileRefsIn(null)).toEqual([])
    expect(fileRefsIn('{"$type":"file_ref"}')).toEqual([])
  })

  it('命中的引用不再往里找', () => {
    const outer = { ...ref('outer'), extra: ref('inner') }
    expect(fileRefsIn(outer).map((item) => item.id)).toEqual(['outer'])
  })

  it('单元格最多 4 个附件卡', () => {
    const many = Array.from({ length: 6 }, (_, index) => ref(`f${index}`))
    expect(MAX_FILE_REFS_PER_CELL).toBe(4)
    expect(cellFileRefs(many).map((item) => item.id)).toEqual(['f0', 'f1', 'f2', 'f3'])
    expect(cellFileRefs(many, 2)).toHaveLength(2)
    expect(cellFileRefs('文本')).toEqual([])
  })

  it('整表只记录含附件的单元格', () => {
    const rows = [
      { name: '甲', file: ref('a') },
      { name: '乙', file: null, files: [ref('b'), ref('c')] },
    ]
    const cells = fileRefCells(rows, ['name', 'file', 'files'])
    expect([...cells.keys()]).toEqual([fileCellKey(0, 'file'), fileCellKey(1, 'files')])
    expect(cells.get(fileCellKey(1, 'files'))!.map((item) => item.id)).toEqual(['b', 'c'])
    expect(cells.has(fileCellKey(0, 'name'))).toBe(false)
    expect(fileCellKey(1, 'a')).not.toBe(fileCellKey(11, ''))
  })
})

describe('文件大小', () => {
  it('非法值未知大小，B / KB / MB 保留 1 位小数', () => {
    expect(formatFileSize(undefined)).toBe('未知大小')
    expect(formatFileSize(Number.NaN)).toBe('未知大小')
    expect(formatFileSize(-1)).toBe('未知大小')
    expect(formatFileSize('12')).toBe('未知大小')
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(1023)).toBe('1023 B')
    expect(formatFileSize(1024)).toBe('1.0 KB')
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB')
    expect(formatFileSize(5 * 1024 ** 3)).toBe('5120.0 MB')
  })
})

describe('地址换算', () => {
  const origin = 'https://console.example.com'

  it('后端 /api 地址取出接口路径，其他地址为 null', () => {
    expect(backendApiPath('/api/file-assets/a/download')).toBe('/file-assets/a/download')
    expect(backendApiPath('/api?x=1')).toBe('?x=1')
    expect(backendApiPath('/api')).toBe('')
    expect(backendApiPath('/apix/file')).toBeNull()
    expect(backendApiPath('/file-assets/a/download')).toBeNull()
  })

  it('下载路径：只接受 /api 相对地址或同源绝对地址', () => {
    expect(fileRequestPath('/api/file-assets/a/download', origin)).toBe('/file-assets/a/download')
    expect(fileRequestPath(`${origin}/api/file-assets/a/download?x=1`, origin)).toBe('/file-assets/a/download?x=1')
    expect(fileRequestPath('https://evil.example.com/api/file-assets/a/download', origin)).toBeNull()
    expect(fileRequestPath('//evil.example.com/api/x', origin)).toBeNull()
    expect(fileRequestPath('/file-assets/a/download', origin)).toBeNull()
    expect(fileRequestPath('  ', origin)).toBeNull()
  })

  it('绝对地址：/api 换成 API 前缀（相对前缀补 origin），带协议的不变', () => {
    expect(absoluteApiUrl('/api/public/file-assets/tk/download', origin)).toBe(`${origin}/api/public/file-assets/tk/download`)
    expect(absoluteApiUrl('/api/public/file-assets/tk/download', origin, '/console-api/')).toBe(`${origin}/console-api/public/file-assets/tk/download`)
    expect(absoluteApiUrl('/api/public/x', origin, 'https://api.example.com/api')).toBe('https://api.example.com/api/public/x')
    expect(absoluteApiUrl('https://files.example.com/a', origin)).toBe('https://files.example.com/a')
    expect(absoluteApiUrl('/other/path', origin)).toBe(`${origin}/other/path`)
    expect(absoluteApiUrl('relative/path', origin)).toBe(`${origin}/relative/path`)
    expect(() => absoluteApiUrl('  ', origin)).toThrow('附件地址为空')
  })

  it('登录下载地址：相对路径补 origin 与部署前缀，缺失时按 id 拼', () => {
    const file = ref('a b')
    expect(authenticatedFileUrl({ id: 'a', authenticated_url: '/file-assets/a/download' }, origin, '/')).toBe(`${origin}/file-assets/a/download`)
    expect(authenticatedFileUrl({ id: 'a', authenticated_url: '/file-assets/a/download' }, origin, '/console/')).toBe(`${origin}/console/file-assets/a/download`)
    expect(authenticatedFileUrl({ id: 'a', authenticated_url: 'https://x.example.com/f' }, origin, '/')).toBe('https://x.example.com/f')
    expect(authenticatedFileUrl({ id: file.id, authenticated_url: null }, origin, 'console')).toBe(`${origin}/console/file-assets/a%20b/download`)
    expect(authenticatedFileUrl({ id: 'a', authenticated_url: '//evil.example.com/x' }, origin, '/')).toBe(`${origin}/file-assets/a/download`)
  })

  it('分享地址：取 share_url，没有时报错', () => {
    expect(shareUrlOf({ share_url: '/api/public/file-assets/tk/download' })).toBe('/api/public/file-assets/tk/download')
    expect(() => shareUrlOf({ share_url: null })).toThrow('服务端未返回匿名分享地址')
    expect(() => shareUrlOf(null)).toThrow('服务端未返回匿名分享地址')
  })
})

describe('附件下载页报错', () => {
  it('取后端文案；只有状态码的错误落到默认文案', () => {
    expect(fileDownloadErrorText(new ApiError('附件不存在或已过期', 'HTTP_ERROR', 404))).toBe('附件不存在或已过期')
    expect(fileDownloadErrorText(new ApiError('HTTP 403', 'HTTP_ERROR', 403))).toBe(FILE_DOWNLOAD_FALLBACK)
    expect(fileDownloadErrorText(new Error('附件地址无效'))).toBe('附件地址无效')
    expect(fileDownloadErrorText('x')).toBe(FILE_DOWNLOAD_FALLBACK)
    expect(FILE_DOWNLOAD_FALLBACK).toBe('附件不存在、已过期，或当前账号无权访问。')
  })
})
