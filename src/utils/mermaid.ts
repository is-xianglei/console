import type { Mermaid, MermaidConfig } from 'mermaid'

export interface DiagramPalette {
  dark: boolean
  background: string
  surface: string
  text: string
  border: string
  accent: string
  font: string
}

let library: Promise<Mermaid> | undefined
let queue: Promise<unknown> = Promise.resolve()
let sequence = 0

function loadMermaid() {
  library ??= import('mermaid').then((module) => module.default).catch((error) => {
    library = undefined
    throw error
  })
  return library
}

/** 全局配置和渲染串行执行，避免多条消息同时渲染时串用主题、重复生成 ID。 */
export function renderMermaid(source: string, palette: DiagramPalette, isCurrent: () => boolean): Promise<string | null> {
  const run = async () => {
    if (!isCurrent()) return null
    const mermaid = await loadMermaid()
    if (!isCurrent()) return null
    const config: MermaidConfig = {
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      htmlLabels: false,
      theme: 'base',
      fontFamily: palette.font,
      themeVariables: {
        darkMode: palette.dark,
        background: palette.background,
        primaryColor: palette.surface,
        secondaryColor: palette.surface,
        tertiaryColor: palette.background,
        primaryTextColor: palette.text,
        secondaryTextColor: palette.text,
        tertiaryTextColor: palette.text,
        primaryBorderColor: palette.border,
        lineColor: palette.accent,
        textColor: palette.text,
        fontFamily: palette.font,
      },
      // 消息中的配置指令不能放宽安全约束，也不能注入自定义主题 CSS。
      secure: ['secure', 'securityLevel', 'startOnLoad', 'suppressErrorRendering', 'maxTextSize', 'maxEdges', 'theme', 'themeVariables', 'themeCSS', 'htmlLabels', 'dompurifyConfig'],
    }
    mermaid.initialize(config)
    const { svg } = await mermaid.render(`message-mermaid-${++sequence}`, source)
    return isCurrent() ? svg : null
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}
