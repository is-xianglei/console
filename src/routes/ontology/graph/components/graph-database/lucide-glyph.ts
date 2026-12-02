const DEFAULT_ICON = 'box'
const glyphs = new Map<string, string>()

function readGlyph(name: string): string {
  if (typeof document === 'undefined' || !/^[a-z0-9-]+$/.test(name)) return ''
  const probe = document.createElement('i')
  probe.className = `icon-${name}`
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  const content = getComputedStyle(probe, '::before').content
  probe.remove()
  if (!content || content === 'none' || content === 'normal') return ''
  return content.replace(/^["']|["']$/g, '')
}

/**
 * echarts 节点里放不了 UIcon：从全局 lucide 字体样式（main.ts 引入的 lucide.css）读出图标字形，
 * 节点标签用 lucide 字体画。对象图标是 i-lucide-* 名称；读不到时退回 box（参考的兜底也是箱子）。
 */
export function lucideGlyph(icon?: string): string {
  const name = (icon || DEFAULT_ICON).replace(/^i-lucide-/, '')
  let glyph = glyphs.get(name)
  if (glyph === undefined) {
    glyph = readGlyph(name)
    glyphs.set(name, glyph)
  }
  return glyph || (name === DEFAULT_ICON ? '' : lucideGlyph(DEFAULT_ICON))
}
