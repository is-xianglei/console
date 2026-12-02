/**
 * 图数据库视图「可视化」Tab 的力导向图 option，交互照参考 panels/ForceGraph.tsx：
 * 节点按连接数放大、名称在节点下方；选中节点后无关节点淡化到 0.3，相关关系线加粗变紫、带箭头和关系名；
 * 悬停用 echarts 的 adjacency 聚焦，效果同参考的悬停高亮。布局交给 echarts graph force。
 */
import type { EChartsOption } from 'echarts'
import { baseAxisOption, type ChartTheme } from '@/components'
import { connectionCounts, forceNodeRadius, isAdjacent, type GraphSchema } from '../../graph-database'

/** 分类色板里的紫色槽：选中节点的关系线（参考用紫色）。 */
const ACCENT_SLOT = 6
/** 名称中心在节点边缘下方 14px（参考 y + radius + 14），名称行与上方垫行都取 28px。 */
const NAME_LINE = 28
const DIMMED = 0.3

export const FORCE_ZOOM_MIN = 0.1
export const FORCE_ZOOM_MAX = 3

/** 每次重排换一个 series id，echarts 丢掉旧布局重新模拟。 */
export function forceSeriesId(seed: number): string {
  return `schema-force-${seed}`
}

export interface ForceGraphOptionInput {
  theme: ChartTheme
  schema: GraphSchema
  selected: string | null
  seed: number
  /** 对象图标 → lucide 字形。 */
  glyphOf: (icon?: string) => string
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]!)
}

/** 富文本里花括号是语法，名称里的花括号换成全角。 */
function richSafe(value: string): string {
  return value.replace(/[{}]/g, (ch) => (ch === '{' ? '｛' : '｝'))
}

export function buildForceGraphOption(input: ForceGraphOptionInput): EChartsOption {
  const { theme, schema, selected, seed, glyphOf } = input
  const base = baseAxisOption(theme)
  const accent = theme.color(ACCENT_SLOT)
  // 图标画在彩色节点上，两种主题都用近白色。
  const glyphColor = theme.mode === 'dark' ? theme.text : theme.surface
  const counts = connectionCounts(schema.relationships)

  // 标签即节点 id：大写后同名的对象只画第一个，端点不在图里的关系（UNKNOWN）不画。
  const seen = new Set<string>()
  const nodes = schema.nodeLabels.filter((node) => {
    if (seen.has(node.label)) return false
    seen.add(node.label)
    return true
  })
  const links = schema.relationships.filter((relationship) => seen.has(relationship.fromLabel) && seen.has(relationship.toLabel))

  const nodeData = nodes.map((node) => {
    const connections = counts.get(node.label) ?? 0
    const radius = forceNodeRadius(connections)
    const isSelected = selected === node.label
    const opacity = !selected || isSelected || isAdjacent(schema.relationships, selected, node.label) ? 1 : DIMMED
    const text = `{gap| }\n{icon|${glyphOf(node.icon) || ' '}}\n{name|${richSafe(node.displayName)}}`
    return {
      id: node.label,
      name: node.label,
      symbolSize: radius * 2,
      itemStyle: {
        color: node.color || theme.color(0),
        opacity,
        borderColor: isSelected ? theme.text : theme.surface,
        borderWidth: isSelected ? 3 : 1,
      },
      // 图标居中、名称在下：上方垫一行与名称等高的空行，图标行正好落在节点中心。
      // 标签不响应鼠标，否则垫行和名称也算节点的悬停 / 拖拽范围。
      label: {
        show: true,
        silent: true,
        position: 'inside',
        formatter: () => text,
        opacity,
        color: theme.text,
        textBorderWidth: 0,
        rich: {
          gap: { height: NAME_LINE, lineHeight: NAME_LINE, textBorderWidth: 0 },
          icon: {
            height: radius * 2,
            lineHeight: radius * 2,
            fontFamily: 'lucide',
            fontSize: Math.round(radius * 0.8),
            color: glyphColor,
            textBorderWidth: 0,
          },
          name: { height: NAME_LINE, lineHeight: NAME_LINE, fontSize: 11, color: theme.text, textBorderWidth: 0 },
        },
      },
      displayName: node.displayName,
      connections,
    }
  })

  const strongLine = { color: accent, width: 2, opacity: 0.8 }
  const linkData = links.map((relationship) => {
    const highlighted = selected !== null && (relationship.fromLabel === selected || relationship.toLabel === selected)
    return {
      source: relationship.fromLabel,
      target: relationship.toLabel,
      symbol: highlighted ? ['none', 'arrow'] : ['none', 'none'],
      lineStyle: highlighted ? strongLine : { color: theme.muted, width: 1, opacity: DIMMED },
      label: { show: highlighted, formatter: () => relationship.displayName, fontSize: 10, color: theme.muted },
      emphasis: { lineStyle: strongLine, label: { show: true } },
    }
  })

  const option = {
    textStyle: base.textStyle,
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      // 参考悬停时在节点角上显示连接数徽章，这里放进悬停提示。
      formatter: (params: { dataType?: string; data?: { displayName?: string; connections?: number } }) => {
        if (params.dataType !== 'node') return ''
        return `${escapeHtml(params.data?.displayName ?? '')}<br/>${params.data?.connections ?? 0} 个关系连接`
      },
    },
    series: [
      {
        id: forceSeriesId(seed),
        type: 'graph',
        layout: 'force',
        force: { repulsion: 800, edgeLength: 160, gravity: 0.08, friction: 0.6, layoutAnimation: true },
        roam: true,
        draggable: true,
        scaleLimit: { min: FORCE_ZOOM_MIN, max: FORCE_ZOOM_MAX },
        symbol: 'circle',
        edgeSymbolSize: 8,
        data: nodeData,
        links: linkData,
        emphasis: {
          focus: 'adjacency',
          scale: false,
          itemStyle: { borderColor: theme.text, borderWidth: 2 },
          lineStyle: strongLine,
        },
        blur: {
          itemStyle: { opacity: DIMMED },
          lineStyle: { opacity: 0.1 },
          label: { opacity: DIMMED },
        },
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
      },
    ],
  }
  // graph series 的自定义负载（displayName / connections）超出内置类型，这里集中断言一次。
  return option as unknown as EChartsOption
}
