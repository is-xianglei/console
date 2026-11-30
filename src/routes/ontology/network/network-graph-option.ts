/**
 * 本体网络画布的 ECharts graph option 构建（纯函数）。从 OpenOntology networkGraphOption.ts 搬来，
 * 颜色改为读 console 的 ChartTheme（亮 / 暗主题都能重绘），去掉了边渐变与节点投影。
 * - layout:'none'：坐标来自 clusterLayout → fitLayoutToViewport → relaxForClearance；
 * - 节点按本体着色，标签挂在节点下方：对象类型用胶囊、实例用小字，labelLayout.hideOverlap 防重叠；
 * - 悬停用原生 emphasis.focus='adjacency'；路径 / 推演高亮时让位给数据侧压暗。
 */
import type { EChartsOption } from 'echarts'
import { CHART_FONT, type ChartTheme } from '@/components/chart/theme'
import type { NetworkGraphEdge, NetworkGraphNode, NetworkOntologySection } from '@/interfaces/ontology/model'
import {
  declutterLabels,
  degreeMap,
  maxDegreeOf,
  networkViewBox,
  nodeSize,
  type NetworkViewBox,
  type Point,
  type ViewInsets,
} from './network-model'

/** 分析态高亮集合。 */
export interface NetworkCanvasHighlight {
  pathNodeIds?: Set<string>
  pathEdgeIds?: Set<string>
  changeNodeId?: string
  directImpactIds?: Set<string>
  indirectImpactIds?: Set<string>
  impactEdgeIds?: Set<string>
}

export function hasActiveAnalysis(highlight?: NetworkCanvasHighlight): boolean {
  if (!highlight) return false
  return (highlight.pathNodeIds?.size ?? 0) > 0
    || (highlight.directImpactIds?.size ?? 0) > 0
    || (highlight.indirectImpactIds?.size ?? 0) > 0
    || !!highlight.changeNodeId
}

function hexChannels(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? value.split('').map((ch) => ch + ch).join('') : value
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
}

/** 主题色 → rgba(alpha)。 */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexChannels(hex)
  return `rgba(${r},${g},${b},${Math.round(alpha * 1000) / 1000})`
}

/** 分类色板里的紫色槽：桥接边与「变更」高亮共用。 */
export const VIOLET_SLOT = 6

/** 路径与推演高亮色：路径蓝、变更紫、直接影响橙、间接影响红。 */
export function analysisColors(theme: ChartTheme) {
  return {
    path: theme.status.info,
    change: theme.color(VIOLET_SLOT),
    direct: theme.status.warning,
    indirect: theme.status.error,
  }
}

type NodeVisualState = 'path' | 'change' | 'direct' | 'indirect' | 'selected' | 'normal'

function resolveNodeState(id: string, highlight: NetworkCanvasHighlight | undefined, selectedNodeId: string | undefined): NodeVisualState {
  if (highlight?.pathNodeIds?.has(id)) return 'path'
  if (highlight?.changeNodeId === id) return 'change'
  if (highlight?.directImpactIds?.has(id)) return 'direct'
  if (highlight?.indirectImpactIds?.has(id)) return 'indirect'
  if (selectedNodeId === id) return 'selected'
  return 'normal'
}

/** 边的基准样式（线型 / 箭头 / 曲率 / 透明度），颜色由调用方按端点注入。 */
export function baseEdgeStyle(kind: NetworkGraphEdge['kind']): {
  width: number
  lineType: 'solid' | number[]
  arrow: boolean
  opacity: number
  curveness: number
} {
  switch (kind) {
    case 'relation':
      return { width: 1.6, lineType: 'solid', arrow: true, opacity: 0.75, curveness: 0.12 }
    case 'schema_relation':
      return { width: 1.8, lineType: 'solid', arrow: true, opacity: 0.85, curveness: 0.16 }
    case 'contains':
    case 'attribute':
      return { width: 1, lineType: [2, 4], arrow: false, opacity: 0.6, curveness: 0.1 }
    case 'bridge':
      return { width: 1.4, lineType: [6, 5], arrow: false, opacity: 0.75, curveness: 0 }
  }
}

export interface BuildNetworkGraphOptionInput {
  theme: ChartTheme
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  sections: Pick<NetworkOntologySection, 'id' | 'name'>[]
  /** 本体 → 分类色；不在映射里的本体用 theme.muted（其他）。 */
  colors: Map<string, string>
  highlight?: NetworkCanvasHighlight
  selectedNodeId?: string
  /** 视口像素坐标，layout:'none' 直读。 */
  positions?: Map<string, Point>
  /** 视图中心（数据坐标）。 */
  center?: [number, number]
  /** 缩放，默认 1（坐标已按画布尺寸归一化，1 即恰好铺满）。 */
  zoom?: number
  /** 必须与 fitLayoutToViewport 用的留白一致。 */
  viewInsets?: ViewInsets
  /** 画布像素尺寸。传入后在数据末尾放两个不绘制的角点，把外接框锁成视图盒，圆不会被拉成椭圆。 */
  viewSize?: { width: number; height: number }
}

/** 不绘制的视图盒角点，点击和 tooltip 都要跳过。 */
export const NETWORK_VIEW_PIN_ID_PREFIX = 'view-pin:'

export function isNetworkViewPin(id: string | undefined | null): boolean {
  return typeof id === 'string' && id.startsWith(NETWORK_VIEW_PIN_ID_PREFIX)
}

function viewPinData(box: NetworkViewBox) {
  return [{ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y + box.h }].map((point, index) => ({
    id: `${NETWORK_VIEW_PIN_ID_PREFIX}${index}`,
    name: `${NETWORK_VIEW_PIN_ID_PREFIX}${index}`,
    x: point.x,
    y: point.y,
    symbol: 'none' as const,
    symbolSize: 0,
    label: { show: false },
    tooltip: { show: false },
    itemStyle: { opacity: 0 },
  }))
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** tooltip 走 innerHTML，业务数据里的标签要转义。 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]!)
}

const KIND_NAMES: Record<NetworkGraphNode['kind'], string> = { object_type: '对象类型', instance: '实例', property: '属性' }

export function nodeKindName(node: Pick<NetworkGraphNode, 'kind'>): string {
  return KIND_NAMES[node.kind]
}

/** 构建完整的 graph series option；同一输入永远得到同一输出。 */
export function buildNetworkGraphOption(input: BuildNetworkGraphOptionInput): EChartsOption {
  const { theme, nodes, edges, sections, colors, highlight, selectedNodeId, positions, center, zoom, viewSize } = input
  const insets = input.viewInsets ?? { top: 10, right: 10, bottom: 10, left: 10 }
  const analysisActive = hasActiveAnalysis(highlight)
  const accent = analysisColors(theme)
  const colorOf = (ontologyId: string | undefined) => (ontologyId && colors.get(ontologyId)) || theme.muted

  const degrees = degreeMap(edges)
  const maxDegree = maxDegreeOf(edges)
  // 有坐标时自己算一遍标签占位：ECharts 的 hideOverlap 在 layout:'none' 的 graph 上不稳定生效。
  const visibleLabels = positions ? declutterLabels(nodes, edges, positions) : null
  const categories = sections.map((section) => ({ name: section.name }))
  const categoryIndex = new Map(sections.map((section, index) => [section.id, index]))

  // 对象类型排前：labelLayout.hideOverlap 按数据顺序占位，类型标签优先显示。
  const orderedNodes = [
    ...nodes.filter((node) => node.kind === 'object_type'),
    ...nodes.filter((node) => node.kind !== 'object_type'),
  ]

  const nodeStateStyle: Record<Exclude<NodeVisualState, 'normal'>, { borderColor: string; borderWidth: number; borderType?: 'dashed' }> = {
    path: { borderColor: accent.path, borderWidth: 3 },
    change: { borderColor: accent.change, borderWidth: 3.4 },
    direct: { borderColor: accent.direct, borderWidth: 3 },
    indirect: { borderColor: accent.indirect, borderWidth: 2.4, borderType: 'dashed' },
    selected: { borderColor: theme.text, borderWidth: 2.6 },
  }

  const nodeData = orderedNodes.map((node) => {
    const isType = node.kind === 'object_type'
    const state = resolveNodeState(node.id, highlight, selectedNodeId)
    // 分析态下没参与的节点压暗；选中节点不算参与，但仍要能看清是哪个。
    const dimmed = analysisActive && (state === 'normal' || state === 'selected')
    const border = state === 'normal'
      // 常态用画布底色描边，彩色节点叠在浅色边上时仍有轮廓。
      ? { borderColor: theme.surface, borderWidth: isType ? 2 : 1.4 }
      : nodeStateStyle[state]
    const position = positions?.get(node.id)
    return {
      id: node.id,
      name: node.id,
      x: position?.x,
      y: position?.y,
      category: categoryIndex.get(node.ontologyId) ?? 0,
      symbolSize: nodeSize(node, degrees.get(node.id) || 0, maxDegree),
      itemStyle: {
        color: colorOf(node.ontologyId),
        borderColor: border.borderColor,
        borderWidth: border.borderWidth,
        borderType: ('borderType' in border && border.borderType) || 'solid',
        opacity: dimmed ? 0.12 : 1,
      },
      label: {
        show: visibleLabels ? visibleLabels.has(node.id) : true,
        formatter: node.label,
        position: 'bottom',
        distance: isType ? 6 : 4,
        fontSize: isType ? 12 : 10,
        fontWeight: isType ? 600 : 400,
        color: isType ? theme.text : theme.muted,
        opacity: dimmed ? 0.2 : 1,
        ...(isType
          ? { backgroundColor: theme.tooltipBg, borderColor: theme.tooltipBorder, borderWidth: 1, borderRadius: 999, padding: [3, 8] }
          : { backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0, padding: [0, 1] }),
      },
      // 标签被防重叠隐藏的节点，悬停时仍要能看到名称。
      emphasis: { label: { show: true } },
      // tooltip 用的自定义负载。
      nodeLabel: node.label,
      nodeKindName: isType ? KIND_NAMES.object_type : node.kind === 'property' ? KIND_NAMES.property : node.objectTypeLabel || KIND_NAMES.instance,
      nodeOntologyName: node.ontologyName,
    }
  })

  const ontologyOfNode = new Map(nodes.map((node) => [node.id, node.ontologyId]))
  const linkData = edges.map((edge) => {
    const style = baseEdgeStyle(edge.kind)
    let width = style.width
    let opacity = style.opacity
    let color: string
    if (edge.kind === 'relation' || edge.kind === 'schema_relation') color = colorOf(ontologyOfNode.get(edge.source) ?? edge.ontologyId)
    else if (edge.kind === 'bridge') color = theme.color(VIOLET_SLOT)
    else color = theme.axis

    if (highlight?.pathEdgeIds?.has(edge.id)) {
      width = 3.2
      opacity = 1
      color = accent.path
    } else if (highlight?.impactEdgeIds?.has(edge.id)) {
      width = 2.6
      opacity = 0.95
      color = accent.direct
    } else if (analysisActive) {
      opacity = 0.06
    }

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      symbol: style.arrow ? ['none', 'arrow'] : ['none', 'none'],
      lineStyle: { width, opacity, type: style.lineType, curveness: style.curveness, color },
      label: {
        show: false,
        formatter: edge.label,
        fontSize: 10,
        color: theme.muted,
        backgroundColor: theme.tooltipBg,
        borderColor: theme.tooltipBorder,
        borderWidth: 1,
        borderRadius: 999,
        padding: [2, 6],
      },
      emphasis: {
        lineStyle: { width: width + 0.9, opacity: 1 },
        label: { show: edge.kind === 'relation' || edge.kind === 'schema_relation' || edge.kind === 'bridge' },
      },
      edgeLabel: edge.label,
    }
  })

  const option = {
    textStyle: { fontFamily: CHART_FONT, color: theme.muted, fontSize: 12 },
    tooltip: {
      backgroundColor: theme.tooltipBg,
      borderColor: theme.tooltipBorder,
      borderWidth: 1,
      padding: [6, 10],
      textStyle: { color: theme.text, fontSize: 12 },
      extraCssText: 'box-shadow:none;border-radius:8px;',
      formatter: (params: { dataType?: string; data?: Record<string, unknown> }) => {
        const data = params.data ?? {}
        if (isNetworkViewPin(typeof data.id === 'string' ? data.id : null)) return ''
        if (params.dataType === 'edge') return escapeHtml(String(data.edgeLabel ?? ''))
        return `${escapeHtml(String(data.nodeLabel ?? ''))}<br/>${escapeHtml(String(data.nodeOntologyName ?? ''))} · ${escapeHtml(String(data.nodeKindName ?? ''))}`
      },
    },
    series: [
      {
        type: 'graph',
        layout: 'none',
        zoom: zoom ?? 1,
        ...(center ? { center } : {}),
        roam: true,
        draggable: true,
        categories,
        data: [...nodeData, ...(viewSize ? viewPinData(networkViewBox(viewSize.width, viewSize.height, insets)) : [])],
        links: linkData,
        emphasis: {
          focus: analysisActive ? 'none' : 'adjacency',
          itemStyle: { borderColor: theme.text, borderWidth: 2.2 },
        },
        blur: {
          itemStyle: { opacity: 0.15 },
          lineStyle: { opacity: 0.08 },
          label: { opacity: 0.15 },
        },
        scaleLimit: { min: 0.04, max: 4 },
        symbol: 'circle',
        symbolKeepAspect: true,
        edgeSymbolSize: 6.5,
        labelLayout: { hideOverlap: true },
        // 留白必须与 networkViewBox 一致：角点把外接框锁成这个盒子，两轴缩放才都是 1。
        top: insets.top,
        bottom: insets.bottom,
        left: insets.left,
        right: insets.right,
      },
    ],
  }
  // graph series 的自定义负载字段超出内置类型，这里集中断言一次。
  return option as unknown as EChartsOption
}
