import type { StylesheetJson } from 'cytoscape'

// cytoscape 画在 canvas 上，认不得 CSS 变量：挂载和切换主题时从容器读出令牌的实际色值，再生成样式表。
// 四种色调与 version-tree 的 VERSION_TONE_COLOR 一一对应（当前发布 / 草稿 / 试跑 / 已归档）。

export interface VersionGraphPalette {
  primary: string
  info: string
  warning: string
  dim: string
  surface: string
  text: string
  muted: string
  line: string
  font: string
}

const FALLBACK: VersionGraphPalette = {
  primary: '#0f766e',
  info: '#2563eb',
  warning: '#d97706',
  dim: '#5f6870',
  surface: '#ffffff',
  text: '#111315',
  muted: '#626970',
  line: '#aeb4b9',
  font: 'sans-serif',
}

const TOKENS: Record<Exclude<keyof VersionGraphPalette, 'font'>, string> = {
  primary: '--ui-primary',
  info: '--status-info',
  warning: '--status-warning',
  dim: '--text-dim',
  surface: '--bg-panel',
  text: '--text-primary',
  muted: '--text-muted',
  line: '--ui-border-accented',
}

export function readPalette(element: Element): VersionGraphPalette {
  const style = getComputedStyle(element)
  const palette = { ...FALLBACK, font: style.fontFamily || FALLBACK.font }
  for (const [key, token] of Object.entries(TOKENS) as Array<[keyof typeof TOKENS, string]>) {
    const value = style.getPropertyValue(token).trim()
    if (value) palette[key] = value
  }
  return palette
}

function parseHex(color: string): [number, number, number] | null {
  const match = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color.trim())
  if (!match) return null
  const hex = match[1].length === 3 ? match[1].replace(/./g, (char) => char + char) : match[1]
  return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number]
}

/** 按 weight 把 color 混进 base（0 = base，1 = color）。解析不了时原样返回 color。 */
export function mixColor(color: string, base: string, weight: number): string {
  const from = parseHex(color)
  const to = parseHex(base)
  if (!from || !to) return color
  const mixed = from.map((channel, index) => Math.round(channel * weight + to[index] * (1 - weight)))
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

export function buildVersionGraphStyle(palette: VersionGraphPalette): StylesheetJson {
  const { primary, info, warning, dim, surface, text, muted, line, font } = palette
  return [
    {
      selector: 'node',
      style: {
        shape: 'ellipse',
        width: 18,
        height: 18,
        'background-color': surface,
        'border-width': 2,
        'border-color': dim,
        label: 'data(label)',
        color: muted,
        'font-family': font,
        'font-size': 12,
        'text-valign': 'bottom',
        'text-halign': 'center',
        'text-margin-y': 6,
        'overlay-opacity': 0,
        'underlay-shape': 'ellipse',
        'underlay-opacity': 0,
        'underlay-padding': 5,
      },
    },
    // 当前发布：最大的圆，浅色填充 + 主色描边 + 一圈光晕
    {
      selector: 'node.stage-current',
      style: {
        width: 26,
        height: 26,
        'background-color': mixColor(primary, surface, 0.16),
        'border-width': 2.5,
        'border-color': primary,
        color: text,
        'font-weight': 600,
        'underlay-color': primary,
        'underlay-opacity': 0.12,
        'underlay-padding': 6,
      },
    },
    // 已归档的发布版：实心灰点，仍在主干上占位
    {
      selector: 'node.stage-release',
      style: { width: 20, height: 20, 'background-color': dim, 'border-color': surface },
    },
    // 草稿：虚线空心圈；试跑：实线空心圈 + 浅色填充；已晋级的草稿：灰色虚线小圈
    { selector: 'node.stage-draft', style: { 'border-color': info, 'border-style': 'dashed' } },
    { selector: 'node.stage-trial', style: { 'border-color': warning, 'background-color': mixColor(warning, surface, 0.14) } },
    { selector: 'node.stage-merged', style: { width: 16, height: 16, 'border-color': dim, 'border-style': 'dashed' } },
    {
      selector: 'node.hovered',
      style: { 'underlay-color': muted, 'underlay-opacity': 0.14 },
    },
    {
      selector: 'node.selected',
      style: { 'underlay-color': primary, 'underlay-opacity': 0.26, 'underlay-padding': 5 },
    },
    {
      selector: 'node.tag',
      style: {
        width: 1,
        height: 1,
        'background-opacity': 0,
        'border-width': 0,
        color: primary,
        'font-size': 12,
        'font-weight': 600,
        'text-valign': 'center',
        'text-margin-y': 0,
        events: 'no',
      },
    },
    {
      selector: 'edge',
      style: {
        width: 2,
        'line-color': line,
        'curve-style': 'unbundled-bezier',
        'edge-distances': 'node-position',
        'control-point-distances': (edge) => edge.data('cpd') as number[],
        'control-point-weights': (edge) => edge.data('cpw') as number[],
        'overlay-opacity': 0,
        events: 'no',
      },
    },
    // 分支边跟着目标版本的色调走；晋级（草稿 → 发布）用虚线
    { selector: 'edge.branch.to-draft', style: { 'line-color': mixColor(info, surface, 0.7) } },
    { selector: 'edge.branch.to-trial', style: { 'line-color': mixColor(warning, surface, 0.75) } },
    { selector: 'edge.branch.to-merged', style: { 'line-color': mixColor(dim, surface, 0.45) } },
    { selector: 'edge.merge', style: { 'line-style': 'dashed', 'line-dash-pattern': [5, 4], 'line-color': mixColor(dim, surface, 0.55) } },
    { selector: '.dimmed', style: { opacity: 0.28 } },
    { selector: '.hidden', style: { display: 'none' } },
  ]
}
