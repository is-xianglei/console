<script setup lang="ts">
import { computed } from 'vue'
import VChart from 'vue-echarts'
import type { ECElementEvent, EChartsOption } from 'echarts'
import '@/components/chart/setup'

/**
 * 可点击的图表。公共 EChart 的根节点是包裹 div，@click 会落到 DOM 上而到不了 vue-echarts，
 * 拿不到被点的数据项；这里直接用 VChart 把点击转成「第几个系列的第几项」。
 * 公共组件修好事件透传后可以换回 EChart。
 */
defineOptions({ name: 'InteractiveChart' })

const props = withDefaults(defineProps<{
  option: EChartsOption
  height?: number | string
  /** 读屏用的图表说明 */
  label?: string
}>(), {
  height: 240,
  label: undefined,
})

const emit = defineEmits<{
  select: [target: { seriesIndex: number; dataIndex: number }]
}>()

const initOptions = { renderer: 'svg' as const }
const style = computed(() => ({ height: typeof props.height === 'number' ? `${props.height}px` : props.height }))

function onClick(params: ECElementEvent) {
  if (params.componentType !== 'series' || typeof params.dataIndex !== 'number') return
  emit('select', { seriesIndex: params.seriesIndex ?? 0, dataIndex: params.dataIndex })
}
</script>

<template>
  <div :class="$style.chart" :style="style" role="img" :aria-label="label">
    <VChart :option="option" :init-options="initOptions" autoresize :class="$style.canvas" @click="onClick" />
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
