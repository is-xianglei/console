import { use } from 'echarts/core'
import { BarChart, GraphChart, LineChart, PieChart } from 'echarts/charts'
import {
  DatasetComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components'
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers'

/** 按需注册 echarts 模块。新图表类型要在这里补，不要在页面里各自 use()。
 *  SVG 渲染给常规统计图（文字清晰、导出友好）；Canvas 给大图（本体网络几百个节点）。 */
use([
  SVGRenderer,
  CanvasRenderer,
  BarChart,
  LineChart,
  PieChart,
  GraphChart,
  DatasetComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
])
