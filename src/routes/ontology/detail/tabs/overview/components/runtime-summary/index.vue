<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { EChartsOption } from 'echarts'
import { DateRangeInput, EChart, baseAxisOption, categoryAxis, useChartTheme, valueAxis } from '@/components'
import * as overviewApi from '@/http/ontology/overview'
import type { RuntimeDay, RuntimeSummary } from '@/interfaces/ontology/model'
import { emptyRuntimeDays } from '@/routes/ontology/detail/empty-release'
import { formatCount, shortDate, summarizeRuntime } from '../../overview-model'
import {
  RUNTIME_DIMENSION_DEFAULT,
  RUNTIME_DIMENSION_OPTIONS,
  describeRuntimeRange,
  isValidIsoDate,
  normalizeRuntimeRange,
  resolveRuntimeRange,
  type RuntimeDimension,
} from '../../runtime-range'

/**
 * 运行汇总：上面两块是哨兵评估与动作执行的合计，下面一张每日趋势图。
 * 两种计数单位都是「次」，共用一根纵轴，按日各堆一列（哨兵一列、动作一列），不放进同一列比高低。
 * 近 7 天直接用总览自带的按日桶，其余维度走 runtime-summary。
 */
defineOptions({ name: 'OntologyRuntimeSummary' })

const props = defineProps<{
  ontologyId: number
  /** 还没有发布版本时不查运行汇总，所选时段按天给零值 */
  released: boolean
  daily7d: RuntimeDay[]
  /** 总览每次定时刷新后递增，非近 7 天的维度跟着重新拉取 */
  refreshTick: number
}>()

const chartTheme = useChartTheme()

const dimensionItems = RUNTIME_DIMENSION_OPTIONS.map((option) => ({ label: option.label, value: option.value }))
const dimension = ref<RuntimeDimension>(RUNTIME_DIMENSION_DEFAULT)
const initial = resolveRuntimeRange(RUNTIME_DIMENSION_DEFAULT, new Date(), { start: '', end: '' })
const customInput = ref<string[]>([initial.start, initial.end])

const range = computed(() => {
  // 读一次 refreshTick：跨过零点后「今天」「近 N 天」随定时刷新前移
  void props.refreshTick
  return resolveRuntimeRange(dimension.value, new Date(), { start: customInput.value[0] ?? '', end: customInput.value[1] ?? '' })
})
const rangeLabel = computed(() => describeRuntimeRange(dimension.value, range.value))

// 起止都填好后把颠倒、超长（或两端都清空）的窗口改写回输入框，让用户看到实际查询的区间
watch(customInput, (value) => {
  const [start = '', end = ''] = value
  if (!start && !end) {
    const fallback = normalizeRuntimeRange({ start: '', end: '' })
    customInput.value = [fallback.start, fallback.end]
    return
  }
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) return
  const normalized = normalizeRuntimeRange({ start, end })
  if (normalized.start !== start || normalized.end !== end) customInput.value = [normalized.start, normalized.end]
})

function onDimensionChange(value: unknown) {
  dimension.value = (value as RuntimeDimension) ?? RUNTIME_DIMENSION_DEFAULT
}

/**
 * 按时段缓存已读到的运行汇总（同参考按时段分 queryKey）：切回读过的时段直接显示，后台再刷新；
 * 没读过的时段在读到之前按空数据显示，图上叠「正在读取」。
 */
const summaries = ref<Record<string, RuntimeSummary>>({})
const rangeKey = computed(() => `${range.value.start}~${range.value.end}`)
/** 读取失败的时段和原因；该时段已有数据（定时刷新失败）时不记，保留旧数据。 */
const failure = ref<{ key: string; message: string } | null>(null)
let requestSeq = 0

async function loadSummary() {
  if (dimension.value === 'last7' || !props.released) return
  const { start, end } = range.value
  const key = rangeKey.value
  const seq = ++requestSeq
  try {
    const value = await overviewApi.getRuntimeSummary(props.ontologyId, start, end)
    summaries.value = { ...summaries.value, [key]: value }
    if (failure.value?.key === key) failure.value = null
  } catch (error) {
    if (seq !== requestSeq || summaries.value[key]) return
    failure.value = { key, message: error instanceof Error ? error.message : '运行汇总加载失败' }
  }
}

function retry() {
  failure.value = null
  void loadSummary()
}

watch(
  () => [props.ontologyId, props.released, dimension.value, range.value.start, range.value.end, props.refreshTick],
  () => void loadSummary(),
  { immediate: true },
)

const days = computed<RuntimeDay[]>(() => {
  if (dimension.value === 'last7') return props.daily7d
  if (!props.released) return emptyRuntimeDays(range.value.start, range.value.end)
  return summaries.value[rangeKey.value]?.days ?? []
})
const failed = computed(() => dimension.value !== 'last7' && failure.value?.key === rangeKey.value)
const pending = computed(() => dimension.value !== 'last7' && props.released && !summaries.value[rangeKey.value] && !failed.value)
const totals = computed(() => summarizeRuntime(days.value))
const grandTotal = computed(() => totals.value.fired + totals.value.error + totals.value.success + totals.value.failed)

type StackKey = 'sentinel' | 'action'

interface SeriesDef {
  name: string
  stack: StackKey
  color: string
  pick: (day: RuntimeDay) => number
}

/** 色槽按相邻对（同一列里的上下两段）校验过亮/暗两套底色的色盲分离度。 */
const series = computed<SeriesDef[]>(() => {
  const theme = chartTheme.value
  return [
    { name: '哨兵命中', stack: 'sentinel', color: theme.color(2), pick: (day) => day.firings.fired },
    { name: '哨兵错误', stack: 'sentinel', color: theme.color(7), pick: (day) => day.firings.error },
    { name: '动作成功', stack: 'action', color: theme.color(0), pick: (day) => day.action_runs.success },
    { name: '动作失败', stack: 'action', color: theme.color(3), pick: (day) => day.action_runs.failed },
  ]
})

const highlights = computed(() => {
  const t = totals.value
  const [fired, error, success, failed] = series.value
  return [
    {
      key: 'sentinel',
      title: '哨兵评估',
      icon: 'i-lucide-activity',
      total: t.fired + t.error,
      parts: [
        { label: '命中', value: t.fired, color: fired!.color },
        { label: '错误', value: t.error, color: error!.color },
      ],
    },
    {
      key: 'action',
      title: '动作执行',
      icon: 'i-lucide-workflow',
      total: t.success + t.failed,
      parts: [
        { label: '成功', value: t.success, color: success!.color },
        { label: '失败', value: t.failed, color: failed!.color },
      ],
    },
  ]
})

const TOP_RADIUS: [number, number, number, number] = [3, 3, 0, 0]

const option = computed<EChartsOption>(() => {
  const theme = chartTheme.value
  const base = baseAxisOption(theme)
  const source = days.value
  const defs = series.value
  // 每列只有露在最上面的那一段带圆角：上段为 0 时由下段补上
  const topOf = (stack: StackKey, day: RuntimeDay) => {
    const [bottom, top] = defs.filter((def) => def.stack === stack)
    return top!.pick(day) > 0 ? top! : bottom!
  }
  return {
    ...base,
    // 同参考用 echarts 自带图例：点一下隐藏或显示该系列
    legend: { ...base.legend, top: 0, right: 0, itemGap: 12, inactiveColor: theme.axis },
    grid: { left: 4, right: 8, top: 30, bottom: 4, containLabel: true },
    tooltip: { ...base.tooltip, trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: categoryAxis(theme, source.map((day) => shortDate(day.date))),
    yAxis: { ...valueAxis(theme), minInterval: 1, max: grandTotal.value === 0 ? 1 : undefined },
    series: defs.map((def) => ({
      name: def.name,
      type: 'bar' as const,
      stack: def.stack,
      barMaxWidth: 14,
      barGap: '30%',
      emphasis: { focus: 'series' as const },
      itemStyle: { color: def.color, borderColor: theme.surface, borderWidth: 1 },
      data: source.map((day) => ({
        value: def.pick(day),
        itemStyle: { borderRadius: topOf(def.stack, day) === def ? TOP_RADIUS : 0 },
      })),
    })),
  }
})

const chartLabel = computed(() => `${rangeLabel.value}每日运行趋势：${highlights.value
  .flatMap((item) => item.parts.map((part) => `${item.title}${part.label} ${part.value}`))
  .join('，')}`)
</script>

<template>
  <UCard variant="outline" :ui="{ root: 'flex flex-col', body: `flex flex-1 flex-col ${$style.body}` }">
    <div :class="$style.header">
      <h2 :class="$style.title">运行汇总</h2>
      <USelect
        :model-value="dimension"
        :items="dimensionItems"
        :class="$style.select"
        aria-label="运行汇总时间维度"
        @update:model-value="onDimensionChange"
      />
      <div v-if="dimension === 'custom'" :class="$style.dateRange">
        <DateRangeInput v-model="customInput" />
      </div>
      <UButton
        :to="{ query: { tab: 'governance' } }"
        replace
        label="查看运行记录"
        trailing-icon="i-lucide-chevron-right"
        color="primary"
        variant="link"
        :class="$style.more"
      />
    </div>

    <div v-if="failed" :class="$style.failed">
      <span>{{ failure?.message }}</span>
      <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="retry" />
    </div>

    <template v-else>
      <div :class="$style.highlights">
        <div v-for="item in highlights" :key="item.key" :class="$style.highlight" :data-kind="item.key">
          <span :class="$style.highlightIcon"><UIcon :name="item.icon" /></span>
          <div :class="$style.highlightTotal">
            <span>{{ item.title }}</span>
            <strong>{{ formatCount(item.total) }}<small>次</small></strong>
          </div>
          <dl :class="$style.parts">
            <div v-for="part in item.parts" :key="part.label">
              <dt><i :style="{ background: part.color }" aria-hidden="true"></i>{{ part.label }}</dt>
              <dd>{{ formatCount(part.value) }}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div :class="$style.trend" :aria-busy="pending">
        <span :class="$style.trendTitle">每日运行趋势</span>
        <div :class="$style.chartWrap">
          <div :class="$style.chartFill">
            <EChart :option="option" height="100%" :label="chartLabel" />
          </div>
          <div v-if="pending" :class="$style.emptyNote" role="status">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            <span>正在读取所选时段的运行记录…</span>
          </div>
          <div v-else-if="grandTotal === 0" :class="$style.emptyNote">
            <UIcon name="i-lucide-sparkles" />
            <span>所选时段暂无运行记录<small>运行开始后将按日呈现命中、执行与异常趋势</small></span>
          </div>
        </div>
      </div>
    </template>
  </UCard>
</template>

<style module src="./index.module.css"></style>
