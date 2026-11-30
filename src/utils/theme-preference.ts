export type ThemeMode = 'dark' | 'light'

/** 与 index.html 首屏脚本共用的存储键：刷新后沿用上次的明暗选择，避免先闪一下深色。 */
export const THEME_STORAGE_KEY = 'console-theme'

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'dark' || value === 'light'
}

/** 上次手动选过的主题；没选过时跟随系统偏好，再不行用深色。存储不可用（隐私模式、单测环境）时不抛错。 */
export function readThemePreference(): ThemeMode {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_STORAGE_KEY)
    if (isThemeMode(saved)) return saved
  } catch {
    // 存储被禁用时退回系统偏好
  }
  try {
    if (globalThis.matchMedia?.('(prefers-color-scheme: light)').matches) return 'light'
  } catch {
    // 无 matchMedia 的环境
  }
  return 'dark'
}

export function saveThemePreference(theme: ThemeMode) {
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // 存不下只影响下次刷新的默认值
  }
}

/** 把主题落到 <html> 上：data-theme 驱动项目令牌，.dark 驱动 Nuxt UI 的 dark: 变体。 */
export function applyTheme(theme: ThemeMode) {
  const root = globalThis.document?.documentElement
  if (!root) return
  root.setAttribute('data-theme', theme)
  root.classList.toggle('dark', theme === 'dark')
}
