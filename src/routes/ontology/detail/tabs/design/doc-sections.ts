// 业务文档弹窗的目录模型（照 OpenOntology structureDocSections.ts）：
// 按 Markdown 标题切节，感知代码围栏，``` / ~~~ 里的 # 行不当标题。

export interface DocSection {
  /** 弹窗内唯一的小节 id（目录跳转与滚动高亮用）。 */
  id: string
  /** 标题级别 1-6；首个标题之前的导语为 0。 */
  level: number
  title: string
  /** 本节 Markdown 原文（含标题行）。 */
  markdown: string
}

const FENCE_LINE = /^\s{0,3}(```|~~~)/
const HEADING_LINE = /^(#{1,6})\s+(.+?)\s*#*\s*$/

export function splitMarkdownSections(text: string): DocSection[] {
  const lines = String(text || '').split(/\r?\n/)
  const sections: DocSection[] = []
  let current: { level: number; title: string; lines: string[] } = { level: 0, title: '', lines: [] }
  let fence: string | null = null

  const flush = () => {
    if (!current.lines.some((line) => line.trim())) return
    sections.push({
      id: `doc-section-${sections.length}`,
      level: current.level,
      title: current.title,
      markdown: current.lines.join('\n').trim(),
    })
  }

  for (const line of lines) {
    const fenceMatch = line.match(FENCE_LINE)
    if (fenceMatch) {
      // 同种围栏成对开合，开栏期间任何行都不视为标题
      if (!fence) fence = fenceMatch[1]
      else if (fence === fenceMatch[1]) fence = null
      current.lines.push(line)
      continue
    }
    if (!fence) {
      const heading = line.match(HEADING_LINE)
      if (heading) {
        flush()
        current = { level: heading[1].length, title: heading[2].trim(), lines: [line] }
        continue
      }
    }
    current.lines.push(line)
  }
  flush()
  return sections
}

/** 目录只列真实标题小节，导语不进目录。 */
export function tocSections(sections: DocSection[]): DocSection[] {
  return sections.filter((section) => section.level >= 1)
}

/**
 * 滚动高亮：取最后一个顶部已越过阈值线的小节。
 * offsets 是各小节顶部相对滚动容器顶部的距离（按文档顺序）。
 */
export function activeSectionAt(offsets: Array<{ id: string; top: number }>, threshold = 96): string | null {
  let current: string | null = null
  for (const item of offsets) {
    if (item.top <= threshold) current = item.id
    else break
  }
  return current
}
