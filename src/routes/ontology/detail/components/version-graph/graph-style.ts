import type { StylesheetJson } from 'cytoscape'
import type { VersionGraphScheme } from './graph-model'

// cytoscape 画在 canvas 上，认不得 CSS 变量：挂载和切换主题时从容器读出令牌的实际色值，再生成样式表。
// 两套配色：versions 与 version-tree 的 VERSION_STAGE_COLOR 一一对应（五档）；evolution 照参考总览卡片（三档，发布版同色）。

export interface VersionGraphPalette {
  primary: string
  info: string
  warning: string
  violet: string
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
  violet: '#7c3aed',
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
  violet: '--status-think',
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

/** 历史版本弹窗的五档：当前发布 / 历史发布 / 草稿态 / 试跑态 / 已发布的分支。 */
function versionsRules(palette: VersionGraphPalette): StylesheetJson {
  const { primary, info, warning, violet, dim, surface, text } = palette
  return [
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
    // 历史发布：实心灰点，仍在主干上占位
    { selector: 'node.stage-release', style: { width: 20, height: 20, 'background-color': dim, 'border-color': surface } },
    // 草稿态：虚线空心圈；试跑态：实线圈 + 浅色填充；已发布的分支：紫色虚线小圈
    { selector: 'node.stage-draft', style: { 'border-color': info, 'border-style': 'dashed' } },
    { selector: 'node.stage-trial', style: { 'border-color': warning, 'background-color': mixColor(warning, surface, 0.14) } },
    {
      selector: 'node.stage-merged',
      style: { width: 16, height: 16, 'border-color': violet, 'border-style': 'dashed', 'background-color': mixColor(violet, surface, 0.12) },
    },
    // 分支边跟着目标版本的色调走；晋级（草稿 → 发布）用虚线
    { selector: 'edge.branch.to-draft', style: { 'line-color': mixColor(info, surface, 0.7) } },
    { selector: 'edge.branch.to-trial', style: { 'line-color': mixColor(warning, surface, 0.75) } },
    { selector: 'edge.branch.to-merged', style: { 'line-color': mixColor(violet, surface, 0.55) } },
    { selector: 'edge.merge', style: { 'line-style': 'dashed', 'line-dash-pattern': [5, 4], 'line-color': mixColor(violet, surface, 0.55) } },
  ]
}

/** 总览卡片的三档（照参考 VersionEvolutionCard）：草稿灰色虚线圈、试跑琥珀、发布主色；当前发布只多一个「当前」字样和稍深的填充。 */
function evolutionRules(palette: VersionGraphPalette): StylesheetJson {
  const { primary, warning, dim, surface, text } = palette
  return [
    { selector: 'node.evo-draft', style: { 'border-color': dim, 'border-width': 1.7, 'border-style': 'dashed' } },
    {
      selector: 'node.evo-trial',
      style: {
        'border-color': warning,
        'background-color': mixColor(warning, surface, 0.12),
        'underlay-color': warning,
        'underlay-opacity': 0.12,
        'underlay-padding': 4,
      },
    },
    {
      selector: 'node.evo-release',
      style: {
        width: 22,
        height: 22,
        'border-color': primary,
        'border-width': 2.2,
        'background-color': mixColor(primary, surface, 0.12),
        'underlay-color': primary,
        'underlay-opacity': 0.12,
        'underlay-padding': 4,
      },
    },
    {
      selector: 'node.evo-release.current',
      style: { 'background-color': mixColor(primary, surface, 0.24), color: text, 'font-weight': 600 },
    },
    // 连线只按种类着色：主干主色、分支琥珀、晋级主色虚线
    { selector: 'edge.main', style: { width: 2.5, 'line-color': primary } },
    { selector: 'edge.branch', style: { 'line-color': mixColor(warning, surface, 0.8) } },
    { selector: 'edge.merge', style: { width: 1.6, 'line-style': 'dashed', 'line-dash-pattern': [5, 4], 'line-color': mixColor(primary, surface, 0.7) } },
  ]
}

export function buildVersionGraphStyle(palette: VersionGraphPalette, scheme: VersionGraphScheme = 'versions'): StylesheetJson {
  const { primary, dim, surface, muted, line, font } = palette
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
    ...(scheme === 'evolution' ? evolutionRules(palette) : versionsRules(palette)),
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
        'underlay-opacity': 0,
        events: 'no',
      },
    },
    { selector: '.dimmed', style: { opacity: 0.28 } },
    { selector: '.hidden', style: { display: 'none' } },
  ]
}
