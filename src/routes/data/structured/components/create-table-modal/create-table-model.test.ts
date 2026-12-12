import { describe, expect, it } from 'vitest'
import type { DatasetImportJob } from '@/interfaces/data-integration/model'
import {
  buildCreateTablePayload,
  columnsFromJob,
  duplicateFieldKeys,
  emptyColumn,
  fileMetaText,
  formatBytes,
  importFailureText,
  importProgressLabel,
  importProgressPercent,
  pickImportFile,
  progressBarWidth,
  readyNotice,
  sampleHeader,
  sampleRowsFromJob,
  serverProgressOf,
  validateCreateTable,
  withoutExtension,
  type ColumnDraft,
} from './create-table-model'

function column(patch: Partial<ColumnDraft>): ColumnDraft {
  return { ...emptyColumn('c'), ...patch }
}

function job(patch: Partial<DatasetImportJob>): DatasetImportJob {
  return {
    job_id: 'j-1', status: 'ready', progress: null, phase: null, error: null, filename: 'a.csv', file_size: 10,
    sheet_name: null, rowcount: null, columns: [], preview_rows: [], result: null, created_at: null, updated_at: null,
    ...patch,
  }
}

describe('文件挑选', () => {
  it('只保留第一个 csv/xlsx/xls，多选时给忽略提示', () => {
    const picked = pickImportFile([{ name: 'a.pdf', size: 1 }, { name: '台账.XLSX', size: 2 }, { name: 'b.csv', size: 3 }])
    expect(picked.file?.name).toBe('台账.XLSX')
    expect(picked.ignoredNotice).toBe('一次只能保留一个表格，已选用「台账.XLSX」，其余 2 个文件已忽略')
    expect(pickImportFile([{ name: 'a.pdf', size: 1 }]).error).toBe('仅支持 CSV、XLSX 或 XLS 表格')
    expect(pickImportFile([{ name: 'a.csv', size: 201 * 1024 * 1024 }]).error).toBe('文件超过 200 MB，请压缩或拆分后再上传')
    expect(pickImportFile([{ name: 'a.csv', size: 1 }]).ignoredNotice).toBe('')
  })

  it('文件名、大小与元信息', () => {
    expect(withoutExtension('设备台账.xlsx')).toBe('设备台账')
    expect([formatBytes(512), formatBytes(2048), formatBytes(3 * 1024 * 1024)]).toEqual(['512 B', '2.0 KB', '3.0 MB'])
    expect(fileMetaText(2048, '', 0, 0)).toBe('2.0 KB · 正在等待后端解析')
    expect(fileMetaText(2048, 'Sheet1', 3, 40)).toBe('2.0 KB · 工作表「Sheet1」 · 3 列 · 40 行')
  })
})

describe('解析结果', () => {
  it('字段中文名取原始表头、标识留空，未知类型按文本；样例按列顺序转文本', () => {
    const ready = job({ columns: [{ name: '设备名称', type: 'string' }, { name: '数量', type: 'integer' }, { name: '扩展', type: 'weird' }], preview_rows: [{ 设备名称: 'A', 数量: 3, 扩展: { k: 1 } }] })
    let seed = 0
    expect(columnsFromJob(ready, () => `id-${++seed}`)).toEqual([
      { id: 'id-1', sourceKey: '设备名称', name: '', displayName: '设备名称', type: 'string', pk: false, nullable: true },
      { id: 'id-2', sourceKey: '数量', name: '', displayName: '数量', type: 'integer', pk: false, nullable: true },
      { id: 'id-3', sourceKey: '扩展', name: '', displayName: '扩展', type: 'string', pk: false, nullable: true },
    ])
    expect(sampleRowsFromJob(ready)).toEqual([['A', '3', '{"k":1}']])
    expect(readyNotice(job({ sheet_name: null, rowcount: 5 }))).toBe('后端已解析第一个工作表「第一个工作表」，共 5 行')
  })

  it('样例列头：已填标识写「中文名（标识）」，未填写待填写', () => {
    expect(sampleHeader({ name: 'device', displayName: '设备', sourceKey: '设备' })).toBe('设备（device）')
    expect(sampleHeader({ name: 'device', displayName: 'device', sourceKey: 'x' })).toBe('device')
    expect(sampleHeader({ name: '', displayName: '', sourceKey: '设备' })).toBe('设备（待填写字段标识）')
  })
})

describe('校验与请求体', () => {
  const base = { hasFile: false, blankMode: true, status: null, name: '设备台账' }

  it('按顺序校验，遇到第一个错误就停', () => {
    expect(validateCreateTable({ ...base, blankMode: false, columns: [] })).toBe('请上传一个表格，或选择直接定义空表')
    expect(validateCreateTable({ ...base, hasFile: true, blankMode: false, status: 'parsing', columns: [] })).toBe('请等待后端完成表格解析')
    expect(validateCreateTable({ ...base, name: '  ', columns: [] })).toBe('请填写数据集名称')
    expect(validateCreateTable({ ...base, columns: [column({})] })).toBe('至少需要定义一列')
    expect(validateCreateTable({ ...base, columns: [column({ displayName: '名称' })] })).toBe('请为「名称」填写字段标识')
    expect(validateCreateTable({ ...base, hasFile: true, status: 'failed', columns: [column({ sourceKey: '原表头' })] })).toBe('请为「原表头」填写字段标识')
    expect(validateCreateTable({ ...base, hasFile: true, status: 'ready', columns: [column({})] })).toBe('请为「第 1 列」填写字段标识')
    expect(validateCreateTable({ ...base, columns: [column({ name: 'Device' })] })).toBe('字段标识「Device」不合法：必须以小写字母开头，且只能包含小写字母、数字和下划线')
    expect(validateCreateTable({ ...base, columns: [column({ name: 'a' }), column({ name: 'a ' })] })).toBe('字段标识「a」重复')
    expect(validateCreateTable({ ...base, columns: [column({ name: 'a' }), column({})] })).toBe('')
  })

  it('重复标识实时标红', () => {
    expect([...duplicateFieldKeys([column({ name: 'a' }), column({ name: ' a' }), column({ name: 'b' }), column({ name: '' }), column({ name: '' })])]).toEqual(['a'])
  })

  it('请求体：原始表头与中文名缺省为标识，主键列不可空，主键按列顺序拼接；空表只交填过的列', () => {
    const payload = buildCreateTablePayload(' 设备台账 ', [
      column({ name: 'device_id', displayName: '编号', pk: true, nullable: true }),
      column({ name: 'name', displayName: '', nullable: false, type: 'string' }),
      column({}),
      column({ name: 'site', pk: true }),
    ], false)
    expect(payload).toEqual({
      name: '设备台账',
      columns: [
        { name: 'device_id', source_key: 'device_id', display_name: '编号', type: 'string', nullable: false },
        { name: 'name', source_key: 'name', display_name: 'name', type: 'string', nullable: false },
        { name: 'site', source_key: 'site', display_name: 'site', type: 'string', nullable: false },
      ],
      primary_key: 'device_id,site',
    })
    const fromFile = buildCreateTablePayload('a', [column({ sourceKey: '设备名称', name: 'device', displayName: '设备名称' })], true)
    expect(fromFile.columns[0]).toMatchObject({ source_key: '设备名称', name: 'device' })
  })
})

describe('导入进度', () => {
  it('上传占 45%，解析占后 55%，导入直接用服务端进度', () => {
    expect(importProgressPercent('uploading', 'inspection', 50, 0)).toBe(23)
    expect(importProgressPercent('parsing', 'inspection', 100, 35)).toBe(64)
    expect(importProgressPercent('ready', 'inspection', 100, 100)).toBe(100)
    expect(importProgressPercent('importing', 'import', 100, 40)).toBe(40)
    expect(progressBarWidth('queued', 0)).toBe(2)
    expect(progressBarWidth('failed', 10)).toBe(100)
  })

  it('服务端进度缺省按状态取，文字优先后端 phase', () => {
    expect(serverProgressOf({ status: 'parsing', progress: null })).toBe(35)
    expect(serverProgressOf({ status: 'importing', progress: 140 })).toBe(100)
    expect(importProgressLabel('uploading', '', 30)).toBe('正在上传文件 30%')
    expect(importProgressLabel('parsing', '正在解析全部数据行', 100)).toBe('正在解析全部数据行')
    expect(importProgressLabel('queued', '', 100)).toBe('文件上传完成，等待后台解析')
    expect(importProgressLabel(null, '', 0)).toBe('等待处理')
  })

  it('失败文案：导入阶段追加可直接重提的说明', () => {
    expect(importFailureText({ error: null }, 'inspection')).toBe('表格解析失败')
    expect(importFailureText({ error: '主键重复' }, 'import')).toBe('主键重复（修正字段设置后可直接重新导入，无需重新上传文件）')
  })
})
