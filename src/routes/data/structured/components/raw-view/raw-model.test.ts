import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http'
import {
  VERSION_FILE_ACCEPT,
  blockedLines,
  createdText,
  deleteBlockedFrom,
  deleteFailureText,
  pipelineStatusText,
  uploadFailureText,
  uploadVersionText,
} from './raw-model'

describe('人工数据集操作结果', () => {
  it('上传新版本：行数与列变化只在有时出现', () => {
    expect(uploadVersionText({ dataset_name: '台账', version_no: 3, rowcount: 12, columns_added: [], columns_removed: [] })).toBe('「台账」已更新至 v3（12 行）')
    expect(uploadVersionText({ dataset_name: '台账', version_no: 3, rowcount: null, columns_added: ['a', 'b'], columns_removed: ['c'] }))
      .toBe('「台账」已更新至 v3。注意，新增列：a、b；缺失列：c')
    expect(uploadFailureText(new ApiError('表头不一致', 'validation_failed', 422))).toBe('更新失败：表头不一致')
    expect(uploadFailureText(null)).toBe('更新失败：未知错误')
  })

  it('上传新版本只收表格与 JSON', () => {
    expect(VERSION_FILE_ACCEPT.split(',')).toEqual(['.csv', '.xlsx', '.xls', '.json'])
  })

  it('建表成功：导入与空表文案不同，空表没主键时补一句', () => {
    expect(createdText({ name: '台账', rowcount: 20, version_no: 1, primary_key: 'id', source: 'upload' })).toBe('「台账」已导入并创建，共 20 行，当前版本 v1')
    expect(createdText({ name: '台账', rowcount: 0, version_no: 1, primary_key: '', source: 'manual' })).toBe('「台账」已创建。空表已就绪，现在可以逐行录入（暂未声明主键，仅能新增行）')
    expect(createdText({ name: '台账', rowcount: 0, version_no: 1, primary_key: 'id', source: 'manual' })).toBe('「台账」已创建。空表已就绪，现在可以逐行录入')
  })
})

describe('删除', () => {
  it('409 带引用清单时弹「正在被使用」，其余为横幅', () => {
    const inUse = new ApiError('数据集被 1 条流水线、1 个本体映射引用', 'conflict', 409, {
      consumers: [{ id: 3, name: '清洗', status: 'published' }],
      mappings: [{ ontology_id: 1, ontology_name: '设备', mapping_id: 'm1', kind: 'object', name: '' }],
    })
    const blocked = deleteBlockedFrom(inUse)
    expect(blocked).not.toBeNull()
    expect(blockedLines(blocked!)).toEqual([
      { key: 'p-3', name: '清洗', meta: '（流水线 · 已发布）' },
      { key: 'm-m1-0', name: '本体映射', meta: '（本体映射）' },
    ])
    expect(deleteBlockedFrom(new ApiError('冲突', 'conflict', 409, {}))).toBeNull()
    expect(deleteBlockedFrom(new ApiError('无权', 'dataset_permission_denied', 403))).toBeNull()
  })

  it('403 直接显示后端文案，旧英文 Admin required 换成中文，空文案为未知错误', () => {
    expect(deleteFailureText(new ApiError('删除数据集需要管理员权限', 'dataset_permission_denied', 403))).toBe('删除失败：删除数据集需要管理员权限')
    expect(deleteFailureText(new ApiError('Admin required', 'HTTP_ERROR', 403))).toBe('删除失败：删除数据集需要管理员权限')
    expect(deleteFailureText(undefined)).toBe('删除失败：未知错误')
    expect(pipelineStatusText('draft')).toBe('草稿')
    expect(pipelineStatusText('archived')).toBe('archived')
  })
})
