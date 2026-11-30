import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY, applyTheme, readThemePreference, saveThemePreference } from './theme-preference'

function stubStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void data.set(key, value)),
  })
  return data
}

function stubSystemLight(light: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: light })))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('readThemePreference', () => {
  it('优先用上次保存的选择', () => {
    stubStorage({ [THEME_STORAGE_KEY]: 'light' })
    stubSystemLight(false)
    expect(readThemePreference()).toBe('light')
  })

  it('没保存过时跟随系统偏好', () => {
    stubStorage()
    stubSystemLight(true)
    expect(readThemePreference()).toBe('light')
  })

  it('保存的值无效时忽略它', () => {
    stubStorage({ [THEME_STORAGE_KEY]: 'sepia' })
    stubSystemLight(false)
    expect(readThemePreference()).toBe('dark')
  })

  it('存储读取抛错时退回系统偏好', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied') } })
    stubSystemLight(true)
    expect(readThemePreference()).toBe('light')
  })

  it('什么都没有时默认深色', () => {
    expect(readThemePreference()).toBe('dark')
  })
})

describe('saveThemePreference', () => {
  it('写入存储', () => {
    const data = stubStorage()
    saveThemePreference('light')
    expect(data.get(THEME_STORAGE_KEY)).toBe('light')
  })

  it('写入抛错时不影响调用方', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('quota') } })
    expect(() => saveThemePreference('dark')).not.toThrow()
  })
})

describe('applyTheme', () => {
  it('同步 data-theme 与 .dark 类', () => {
    const classes = new Set<string>()
    const root = {
      setAttribute: vi.fn(),
      classList: { toggle: (name: string, on: boolean) => void (on ? classes.add(name) : classes.delete(name)) },
    }
    vi.stubGlobal('document', { documentElement: root })
    applyTheme('light')
    expect(root.setAttribute).toHaveBeenCalledWith('data-theme', 'light')
    expect(classes.has('dark')).toBe(false)
    applyTheme('dark')
    expect(classes.has('dark')).toBe(true)
  })

  it('没有 document 时什么也不做', () => {
    expect(() => applyTheme('dark')).not.toThrow()
  })
})
