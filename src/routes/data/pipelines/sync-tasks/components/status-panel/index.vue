<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { computed } from 'vue'
import { EChart, baseAxisOption, useChartTheme } from '@/components'
import type { PipelineTaskStats } from '@/interfaces/data-integration/model'
import {
  RECENT_RUN_LIMIT,
  TREND_COLORS,
  feedTime,
  recentRunMeta,
  recentRunTail,
  statusSlices,
  trendChartData,
} from '../../task-model'

/**
 * 任务池右侧栏（宽屏才显示）：状态分布环图、近 7 日执行堆叠柱、最近执行记录（最多 30 条）。
 * 数据都来自 GET /pipeline-tasks/stats，跟随列表的自动刷新。系列配色照参考，坐标轴与网格线跟随站点主题。
 */
defineOptions({ name: 'TaskStatusPanel' })

const props = defineProps<{
  stats: PipelineTaskStats | null
}>()

const theme = useChartTheme()
const slices = computed(() => statusSlices(props.stats))
const trend = computed(() => trendChartData(props.stats?.trend_7d))
const recentRuns = computed(() => (props.stats?.recent_runs ?? []).slice(0, RECENT_RUN_LIMIT))
const updateOptions = { notMerge: true }

const pieOption = computed<EChartsOption>(() => ({
  tooltip: { show: false },
  series: [{
    type: 'pie',
    radius: ['60%', '80%'],
    center: ['50%', '50%'],
    avoidLabelOverlap: false,
    itemStyle: { borderColor: theme.value.surface, borderWidth: 2, borderRadius: 3 },
    label: { show: false },
    labelLine: { show: false },
    emphasis: { disabled: true },
    data: slices.value.filter((slice) => slice.value > 0).map((slice) => ({ name: slice.name, value: slice.value, itemStyle: { color: slice.color } })),
    animationType: 'scale',
    animationDuration: 600,
  }],
}))

const trendOption = computed<EChartsOption>(() => {
  const base = baseAxisOption(theme.value)
  return {
    textStyle: base.textStyle,
    grid: { left: 24, right: 6, top: 14, bottom: 24 },
    xAxis: {
      type: 'category',
      data: trend.value.days,
      boundaryGap: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: theme.value.muted, fontSize: 9, margin: 8 },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: theme.value.axis, fontSize: 9 },
      splitLine: { lineStyle: { color: theme.value.grid } },
    },
    tooltip: { ...base.tooltip, trigger: 'axis', confine: true },
    series: [
      {
        name: '成功',
        type: 'bar',
        stack: 'executions',
        data: trend.value.successes,
        barMaxWidth: 18,
        itemStyle: { color: TREND_COLORS.success, borderRadius: [4, 4, 0, 0] },
        emphasis: { focus: 'series' },
      },
      {
        name: '失败',
        type: 'bar',
        stack: 'executions',
        data: trend.value.failures,
        barMaxWidth: 18,
        itemStyle: { color: TREND_COLORS.failed, borderRadius: [4, 4, 0, 0] },
        emphasis: { focus: 'series' },
      },
    ],
  }
})
</script>

<template>
  <div :class="$style.panel">
    <section :class="[$style.card, $style.statusCard]">
      <h3 :class="$style.title"><span :class="$style.titleDot" aria-hidden="true" />状态分布</h3>
      <div :class="$style.status">
        <div :class="$style.donut">
          <EChart :option="pieOption" :height="96" label="任务状态分布" :update-options="updateOptions" />
          <div :class="$style.donutCenter" aria-hidden="true">
            <span :class="$style.donutTotal">{{ stats?.total ?? 0 }}</span>
            <span :class="$style.donutLabel">总任务</span>
          </div>
        </div>
        <ul :class="$style.legend">
          <li v-for="slice in slices" :key="slice.key">
            <span :class="$style.legendName"><span :class="$style.legendDot" :style="{ background: slice.color }" />{{ slice.name }}</span>
            <span :class="$style.legendValue">{{ slice.value }}</span>
          </li>
        </ul>
      </div>
    </section>

    <section :class="[$style.card, $style.trendCard]">
      <div :class="$style.trendHead">
        <h3 :class="$style.title"><span :class="$style.titleDot" aria-hidden="true" />近 7 日执行</h3>
        <div :class="$style.trendSummary" aria-label="近 7 日执行结果汇总">
          <span><span :class="$style.square" data-tone="success" aria-hidden="true" />成功 {{ trend.successTotal }}</span>
          <span><span :class="$style.square" data-tone="error" aria-hidden="true" />失败 {{ trend.failureTotal }}</span>
          <span :class="$style.divider" aria-hidden="true" />
          <span :class="$style.trendTotal">{{ trend.total7d }} 次</span>
        </div>
      </div>
      <div :class="$style.trendChart">
        <EChart :option="trendOption" height="100%" label="近 7 日执行趋势" :update-options="updateOptions" />
      </div>
    </section>

    <section :class="[$style.card, $style.recentCard]">
      <h3 :class="$style.title"><span :class="$style.titleDot" data-tone="success" aria-hidden="true" />最近执行记录</h3>
      <div v-if="!recentRuns.length" :class="$style.recentEmpty">
        <span :class="$style.recentEmptyIcon"><UIcon name="i-lucide-history" /></span>
        <span>任务执行后会在这里留痕</span>
      </div>
      <ol v-else :class="$style.feed">
        <li v-for="run in recentRuns" :key="run.id" :class="$style.feedItem">
          <span :class="$style.feedDot" :data-tone="recentRunMeta(run.status).tone" aria-hidden="true" />
          <div :class="$style.feedBody">
            <div :class="$style.feedHead">
              <span :class="$style.feedStatus" :data-tone="recentRunMeta(run.status).tone">{{ recentRunMeta(run.status).label }}</span>
              <span :class="$style.feedName" :title="run.task_name">{{ run.task_name }}</span>
              <time :class="$style.feedTime">{{ feedTime(run.started_at) }}</time>
            </div>
            <div :class="$style.feedMeta" :title="run.error_message || run.pipeline_name">
              <UIcon name="i-lucide-git-branch" :class="$style.feedIcon" />
              <span :class="$style.feedPipeline">{{ run.pipeline_name }}</span>
              <span v-if="recentRunTail(run)" :class="$style.feedTail" :data-error="recentRunTail(run)?.error || undefined">{{ recentRunTail(run)?.text }}</span>
            </div>
          </div>
        </li>
      </ol>
    </section>
  </div>
</template>

<style module>
.panel {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
}

.card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.titleDot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--ui-primary);
}

.titleDot[data-tone='success'] {
  background: var(--status-success);
}

/* ===== 状态分布 ===== */

.statusCard {
  flex: none;
  gap: 8px;
}

.status {
  display: flex;
  align-items: center;
}

.donut {
  position: relative;
  width: 96px;
  height: 96px;
  flex: none;
  overflow: hidden;
}

.donutCenter {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.donutTotal {
  color: var(--text-primary);
  font-size: var(--fs-lg);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 1;
}

.donutLabel {
  margin-top: 4px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.legend {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0 0 0 12px;
  list-style: none;
}

.legend li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--fs-xs);
}

.legendName {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
}

.legendDot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-pill);
}

.legendValue {
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

/* ===== 近 7 日执行 ===== */

.trendCard {
  height: clamp(208px, 22vh, 240px);
  flex: none;
}

.trendHead {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 4px;
}

.trendSummary {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.trendSummary > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.square {
  width: 6px;
  height: 6px;
  border-radius: 2px;
}

.square[data-tone='success'] { background: var(--status-success); }
.square[data-tone='error'] { background: var(--status-error); }

.divider {
  width: 1px;
  height: 12px;
  background: var(--border-visible);
}

.trendTotal {
  color: var(--text-secondary);
}

.trendChart {
  min-height: 0;
  flex: 1;
  overflow: hidden;
}

/* ===== 最近执行记录 ===== */

.recentCard {
  min-height: 196px;
  flex: 1;
  gap: 10px;
}

.recentEmpty {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.recentEmptyIcon {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
  color: var(--status-success);
}

.recentEmptyIcon :global(svg) {
  width: 17px;
  height: 17px;
}

.feed {
  min-height: 0;
  flex: 1;
  margin: 0;
  padding: 0 4px 0 0;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: none;
}

.feedItem {
  position: relative;
  display: flex;
  gap: 10px;
  padding-bottom: 10px;
}

.feedItem:last-child {
  padding-bottom: 0;
}

/* 时间线：圆点，非最后一条时下面接竖线 */
.feedItem:not(:last-child)::before {
  position: absolute;
  top: 12px;
  bottom: 0;
  left: 3.5px;
  width: 1px;
  background: var(--border);
  content: '';
}

.feedDot {
  position: relative;
  z-index: 1;
  width: 8px;
  height: 8px;
  flex: none;
  margin-top: 5px;
  border-radius: var(--radius-pill);
  background: var(--border-strong);
  box-shadow: 0 0 0 2px var(--bg-panel);
}

.feedDot[data-tone='primary'] { background: var(--ui-primary); }
.feedDot[data-tone='success'] { background: var(--status-success); }
.feedDot[data-tone='error'] { background: var(--status-error); }

.feedBody {
  min-width: 0;
  flex: 1;
}

.feedHead {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.feedStatus {
  flex: none;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.feedStatus[data-tone='primary'] { color: var(--ui-primary); }
.feedStatus[data-tone='success'] { color: var(--status-success); }
.feedStatus[data-tone='error'] { color: var(--status-error); }

.feedName {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.feedTime {
  flex: none;
  margin-left: auto;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.feedMeta {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.feedIcon {
  width: 10px;
  height: 10px;
  flex: none;
}

.feedPipeline {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.feedTail {
  flex: none;
}

.feedTail[data-error] {
  min-width: 0;
  flex: 0 1 auto;
  overflow: hidden;
  color: var(--status-error);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
