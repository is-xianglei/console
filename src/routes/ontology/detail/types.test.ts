import { describe, expect, it } from 'vitest'
import { exportFileName, headerVersionLabel, safeDownloadName, takeVersionsLink } from './types'

describe('headerVersionLabel', () => {
  it('依次取当前发布版本、本体版本号，都没有时显示 v0', () => {
    expect(headerVersionLabel({ current_release_version: 'v3', version: 'v4' })).toBe('v3')
    expect(headerVersionLabel({ current_release_version: null, version: 'v1' })).toBe('v1')
    expect(headerVersionLabel({ current_release_version: null, version: '' })).toBe('v0')
  })
})

describe('exportFileName', () => {
  it('本体名和版本号拼成文件名，没有版本号时用 draft', () => {
    expect(exportFileName('设备运维', 'v2')).toBe('设备运维_v2.json')
    expect(exportFileName('设备运维', '')).toBe('设备运维_draft.json')
    expect(exportFileName('设备运维', null)).toBe('设备运维_draft.json')
  })

  it('非法字符换成下划线，去掉控制字符，清理后为空时用 ontology', () => {
    expect(safeDownloadName(' a/b\\c:d*e?f"g<h>i|j ')).toBe('a_b_c_d_e_f_g_h_i_j')
    expect(safeDownloadName('名\n称\t')).toBe('名称')
    expect(safeDownloadName('   ')).toBe('ontology')
  })
})

describe('takeVersionsLink', () => {
  it('?tab=versions 打开弹窗，去掉 tab 和 version，其余参数保留', () => {
    expect(takeVersionsLink({ tab: 'versions', version: '12', type: 'object:device' })).toEqual({
      focusVersionId: 12,
      rest: { type: 'object:device' },
    })
  })

  it('没带版本或版本不合法时不定位', () => {
    expect(takeVersionsLink({ tab: 'versions' })).toEqual({ focusVersionId: null, rest: {} })
    expect(takeVersionsLink({ tab: 'versions', version: 'abc' })?.focusVersionId).toBeNull()
    expect(takeVersionsLink({ tab: 'versions', version: '0' })?.focusVersionId).toBeNull()
  })

  it('其他标签不是历史版本入口', () => {
    expect(takeVersionsLink({ tab: 'governance' })).toBeNull()
    expect(takeVersionsLink({})).toBeNull()
  })
})
