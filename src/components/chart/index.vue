<script setup lang="ts">
import { computed } from 'vue'
import VChart from 'vue-echarts'
import type { EChartsOption } from 'echarts'
import './setup'

/** echarts 统一入口：按需注册、自适应容器尺寸、默认 SVG 渲染。
 *  配色用 useChartTheme()，不要在页面里写死颜色。
 *  事件监听（@click 等）要落到图表实例上才有 echarts 参数，所以 attrs 直接透给它，
 *  不要挂在包裹 div 上。 */
defineOptions({ name: 'EChart', inheritAttrs: false })

const props = withDefaults(defineProps<{
  option: EChartsOption
  /** 容器高度，数字按 px */
  height?: number | string
  /** 大图（几百个节点以上）改用 canvas */
  renderer?: 'svg' | 'canvas'
  /** 读屏用的图表说明 */
  label?: string
}>(), {
  height: 240,
  renderer: 'svg',
  label: undefined,
})

const initOptions = computed(() => ({ renderer: props.renderer }))
const style = computed(() => ({ height: typeof props.height === 'number' ? `${props.height}px` : props.height }))
</script>

<template>
  <div :class="$style.chart" :style="style" role="img" :aria-label="label">
    <VChart v-bind="$attrs" :option="option" :init-options="initOptions" autoresize :class="$style.canvas" />
  </div>
</template>

<style module>
.chart {
  position: relative;
  width: 100%;
  min-width: 0;
}
.canvas {
  width: 100%;
  height: 100%;
}
</style>
