<script setup lang="ts">
import { computed } from 'vue'
import type { PipelineOverview } from '@/interfaces/data-integration/model'
import KpiGrid from '../../../components/kpi-grid/index.vue'
import { overviewKpis } from '../../pipeline-model'

/**
 * 流水线运行概况：4～5 张 KPI，数据来自列表响应的 overview（全量口径，不受筛选影响），卡片不可点击。
 * 设了色调的卡只有数值大于 0 才着色；最近执行失败着色时带角标脉冲。卡片样式与数据任务池共用 KpiGrid。
 */
defineOptions({ name: 'PipelineOverviewBar' })

const props = defineProps<{
  overview: PipelineOverview
}>()

const cards = computed(() => overviewKpis(props.overview))
</script>

<template>
  <KpiGrid :cards="cards" label="流水线运行概况" />
</template>
