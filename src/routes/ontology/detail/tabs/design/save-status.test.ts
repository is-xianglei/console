import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http'
import { classifySaveError, saveErrorLabel, saveErrorTitle, saveStatusLabel } from './save-status'

describe('saveStatusLabel', () => {
  it('倒计时按整秒展示，最少 1 秒', () => {
    expect(saveStatusLabel('pending', 3)).toBe('3 秒后自动保存')
    expect(saveStatusLabel('pending', 1.4)).toBe('1 秒后自动保存')
    expect(saveStatusLabel('pending', 0)).toBe('1 秒后自动保存')
    expect(saveStatusLabel('pending', 9)).toBe('3 秒后自动保存')
  })

  it('保存中、已保存、失败各有文案', () => {
    expect(saveStatusLabel('saving', 3)).toBe('正在保存布局')
    expect(saveStatusLabel('saved', 3)).toBe('布局已保存')
    expect(saveStatusLabel('error', 3)).toBe('保存失败')
  })

  it('空闲态不出文案（拖动提示属于说明文字，不常驻状态条）', () => {
    expect(saveStatusLabel('idle', 3)).toBe('')
  })
})

describe('classifySaveError', () => {
  it('网络错误（status 0）自动重试且不丢弃', () => {
    const result = classifySaveError(new ApiError('网络不可用', 'network', 0))
    expect(result.status).toBeUndefined()
    expect(result.permanent).toBe(false)
    expect(result.discard).toBe(false)
    expect(result.reason).toBe('网络不可用')
  })

  it('409 视为瞬时错误，3 秒后自动重试', () => {
    const result = classifySaveError(new ApiError('其他会话已修改', 'conflict', 409))
    expect(result.permanent).toBe(false)
    expect(result.code).toBe('conflict')
  })

  it('5xx 自动重试，4xx 停在错误态', () => {
    expect(classifySaveError(new ApiError('服务异常', 'internal', 500)).permanent).toBe(false)
    expect(classifySaveError(new ApiError('无权保存', 'forbidden', 403)).permanent).toBe(true)
    expect(classifySaveError(new ApiError('参数错误', 'validation_failed', 400)).permanent).toBe(true)
  })

  it('422 的批次直接丢弃，避免污染之后的每次保存', () => {
    const result = classifySaveError(new ApiError('布局键不合法', 'validation_failed', 422))
    expect(result.discard).toBe(true)
    expect(result.permanent).toBe(true)
  })

  it('404 要求重拉当前发布', () => {
    const result = classifySaveError(new ApiError('版本不存在', 'version_not_found', 404))
    expect(result.reload).toBe(true)
    expect(result.permanent).toBe(true)
  })

  it('非 ApiError 归一成通用失败文案', () => {
    const result = classifySaveError(new TypeError('Failed to fetch'))
    expect(result.status).toBeUndefined()
    expect(result.reason).toBe('Failed to fetch')
    expect(result.permanent).toBe(false)
    expect(classifySaveError(undefined).reason).toBe('布局保存失败')
  })
})

describe('saveErrorLabel / saveErrorTitle', () => {
  it('版本不存在的 404：状态条提示发布版本已更新', () => {
    const error = classifySaveError(new ApiError('版本不存在或已删除', 'version_not_found', 404))
    expect(saveErrorLabel(error)).toBe('保存失败：发布版本已更新，已刷新')
    expect(saveErrorTitle(error)).toBe('保存失败（404）：版本不存在或已删除 · version_not_found')
  })

  it('其余失败显示原因，悬停带状态码', () => {
    const error = classifySaveError(new ApiError('无权限', 'forbidden', 403))
    expect(saveErrorLabel(error)).toBe('保存失败：无权限')
    expect(saveErrorTitle(error)).toBe('保存失败（403）：无权限 · forbidden')
    const offline = classifySaveError(new TypeError('Failed to fetch'))
    expect(saveErrorTitle(offline)).toBe('保存失败：Failed to fetch')
  })

  it('本体不存在的 404 不算发布更新', () => {
    const error = classifySaveError(new ApiError('本体不存在或已删除', 'ontology_not_found', 404))
    expect(saveErrorLabel(error)).toBe('保存失败：本体不存在或已删除')
  })
})
