import { computed } from 'vue'
import { useConsoleStore } from '@/stores/console'

/** 分类色 8 槽，固定顺序取用，不循环生成第 9 色（超出的归入"其他"）。
 *  顺序与色值来自 dataviz 参考调色板，已对 console 面板底色（亮 #ffffff / 暗 #1d1d1f）
 *  跑过色盲分离度与亮度带校验。亮色下 2/3/4/5 槽对白底对比度不足 3:1，
 *  所以图表必须带图例、tooltip 或直接标签，不能只靠颜色区分。 */
const SERIES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
} as const

/** 图表框架色：与 index.css 的 --ui-* / --bg-* 令牌同值。echarts 不认 CSS 变量，只能写死再按主题切换。 */
const CHROME = {
  light: {
    surface: '#ffffff',
    text: '#1d1d1f',
    muted: '#636366',
    grid: '#e8e8ed',
    axis: '#c7c7cc',
    tooltipBg: '#ffffff',
    tooltipBorder: '#e0e0e0',
  },
  dark: {
    surface: '#1d1d1f',
    text: '#f5f5f7',
    muted: '#a1a1a6',
    grid: '#2c2c2e',
    axis: '#48484a',
    tooltipBg: '#2a2a2c',
    tooltipBorder: '#38383a',
  },
} as const

/** 状态色沿用 index.css 的 --status-*，只表达成功/告警/失败，不拿来当第 N 个系列色。 */
const STATUS = {
  light: { success: '#1b7a32', warning: '#b25000', error: '#d70015', info: '#5856d6' },
  dark: { success: '#30d158', warning: '#ffd60a', error: '#ff453a', info: '#7d7aff' },
} as const

export type ChartMode = 'light' | 'dark'

export interface ChartTheme {
  mode: ChartMode
  series: readonly string[]
  surface: string
  text: string
  muted: string
  grid: string
  axis: string
  tooltipBg: string
  tooltipBorder: string
  status: { success: string; warning: string; error: string; info: string }
  /** 第 i 个分类色；超过 8 个时由调用方先归并成"其他"，这里只兜底取最后一槽。 */
  color: (index: number) => string
}

export function buildChartTheme(mode: ChartMode): ChartTheme {
  const series = SERIES[mode]
  return {
    mode,
    series,
    ...CHROME[mode],
    status: STATUS[mode],
    color: (index) => series[Math.min(Math.max(index, 0), series.length - 1)]!,
  }
}

/** 跟随 console 主题切换的图表配色。在 option 的 computed 里读它，主题一变图表随之重绘。 */
export function useChartTheme() {
  const store = useConsoleStore()
  return computed(() => buildChartTheme(store.state.theme))
}

/** 图表文字与页面同一套系统字体栈（canvas 读不到 CSS 变量，这里写死）。 */
export const CHART_FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', MiSans, sans-serif"

/** 通用坐标轴/提示框样式，页面在此基础上合并自己的 series。 */
export function baseAxisOption(theme: ChartTheme) {
  return {
    textStyle: { fontFamily: CHART_FONT, color: theme.muted, fontSize: 12 },
    tooltip: {
      backgroundColor: theme.tooltipBg,
      borderColor: theme.tooltipBorder,
      borderWidth: 1,
      padding: [6, 10],
      textStyle: { color: theme.text, fontSize: 12 },
      extraCssText: 'box-shadow:none;border-radius:8px;',
    },
    legend: {
      textStyle: { color: theme.muted, fontSize: 12 },
      itemWidth: 10,
      itemHeight: 10,
      icon: 'roundRect',
    },
    grid: { left: 8, right: 8, top: 28, bottom: 4, containLabel: true },
  }
}

export function categoryAxis(theme: ChartTheme, data: string[]) {
  return {
    type: 'category' as const,
    data,
    axisLine: { lineStyle: { color: theme.axis } },
    axisTick: { show: false },
    axisLabel: { color: theme.muted, fontSize: 12 },
  }
}

export function valueAxis(theme: ChartTheme) {
  return {
    type: 'value' as const,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: theme.muted, fontSize: 12 },
    splitLine: { lineStyle: { color: theme.grid } },
    minInterval: 1,
  }
}
