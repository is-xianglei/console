<script setup lang="ts">
import { computed } from 'vue'
import { EChart, useChartTheme } from '@/components'
import type { RuntimeDay } from '@/interfaces/ontology/model'
import {
  buildMiniBarOption,
  buildMiniLineOption,
  buildRuntimeTrendOption,
  describeSpark,
  runtimeTotal,
  type KpiSparkSeries,
} from '../../charts'
import { formatPercent, type GovernanceKpis } from '../../format'

defineOptions({ name: 'GovernanceKpiOverview' })

const props = defineProps<{
  kpis: GovernanceKpis | null
  kpiError: string | null
  sparks: KpiSparkSeries | null
  days: RuntimeDay[] | null
  trendError: string | null
  /** 后台刷新在途：趋势图右上角显示「同步中」 */
  refreshing: boolean
}>()

const emit = defineEmits<{
  pendingClick: []
  cardClick: []
  retryKpi: []
  retryTrend: []
}>()

const theme = useChartTheme()

interface KpiCard {
  key: string
  label: string
  value: string
  /** 卡内常显的明细行，没有数据时是空态文字（照参考 ExecutionHero） */
  detail: string
  spark: { option: ReturnType<typeof buildMiniBarOption>; label: string } | null
  onClick: () => void
}

const cards = computed<KpiCard[]>(() => {
  const kpis = props.kpis
  if (!kpis) return []
  const color = theme.value.series[0]!
  const sparks = props.sparks
  const bar = (values: number[] | undefined, label: string) => sparks && values
    ? { option: buildMiniBarOption(values, color, sparks.dates), label: `近 7 日${label}：${describeSpark(sparks.dates, values, 'count')}` }
    : null
  return [
    {
      key: 'pending',
      label: '待审批',
      value: String(kpis.pendingCount),
      detail: kpis.pendingCount > 0 ? '有待审批 · 点击处理' : '全部已处理',
      spark: bar(sparks?.decisions, '每日人工决策'),
      onClick: () => emit('pendingClick'),
    },
    {
      key: 'approval',
      label: '决策批准率',
      value: formatPercent(kpis.approvalRate),
      detail: kpis.decisionsTotal > 0
        ? `累计 ${kpis.decisionsTotal} 次（批准 ${kpis.decisionsApproved} · 拒绝 ${kpis.decisionsRejected}）`
        : '暂无人工决策',
      spark: sparks
        ? { option: buildMiniLineOption(sparks.approvalRate, color, sparks.dates), label: `近 7 日每日批准率：${describeSpark(sparks.dates, sparks.approvalRate, 'rate')}` }
        : null,
      onClick: () => emit('cardClick'),
    },
    {
      key: 'sentinels',
      label: '哨兵在线',
      value: kpis.sentinelsTotal ? `${kpis.sentinelsOnline}/${kpis.sentinelsTotal}` : '—',
      detail: kpis.sentinelsTotal === 0
        ? '尚未配置哨兵'
        : kpis.sentinelsMuted + kpis.sentinelsDisabled > 0
          ? `影子 ${kpis.sentinelsMuted} · 停用 ${kpis.sentinelsDisabled}`
          : '全部在线',
      spark: bar(sparks?.sentinelHits, '每日哨兵命中'),
      onClick: () => emit('cardClick'),
    },
    {
      key: 'autonomy',
      label: '自治动作',
      value: kpis.actionsTotal ? String(kpis.actionsTotal) : '—',
      detail: kpis.actionsTotal === 0
        ? '尚未配置动作'
        : `自动 ${kpis.levelCounts.L2} · 人审 ${kpis.levelCounts.L1} · 影子 ${kpis.levelCounts.L0}`,
      spark: bar(sparks?.actionSuccess, '每日动作执行成功'),
      onClick: () => emit('cardClick'),
    },
  ]
})

const trendOption = computed(() => (props.days ? buildRuntimeTrendOption(props.days, theme.value) : null))
const trendEmpty = computed(() => !!props.days && runtimeTotal(props.days) === 0)
</script>

<template>
  <div :class="$style.overview">
    <div :class="$style.kpis">
      <template v-if="kpis">
        <UCard
          v-for="card in cards"
          :key="card.key"
          variant="outline"
          role="button"
          tabindex="0"
          :class="$style.kpi"
          :ui="{ body: 'p-4 sm:p-4' }"
          @click="card.onClick"
          @keydown.enter.prevent="card.onClick"
          @keydown.space.prevent="card.onClick"
        >
          <span :class="$style.kpiLabel">{{ card.label }}</span>
          <span :class="$style.kpiValue">{{ card.value }}</span>
          <span :class="$style.kpiDetail" :title="card.detail">{{ card.detail }}</span>
          <EChart v-if="card.spark" :option="card.spark.option" :height="32" :label="card.spark.label" :class="$style.spark" />
          <span v-else :class="$style.sparkPlaceholder" aria-hidden="true"></span>
        </UCard>
      </template>

      <UCard v-else-if="kpiError" variant="outline" :class="$style.kpiError">
        <UEmpty variant="naked" size="sm" icon="i-lucide-cloud-off" title="治理指标加载失败" :description="kpiError">
          <template #actions>
            <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="emit('retryKpi')" />
          </template>
        </UEmpty>
      </UCard>

      <template v-else>
        <USkeleton v-for="index in 4" :key="index" :class="$style.kpiSkeleton" />
      </template>
    </div>

    <UCard variant="outline" :class="$style.trend" :ui="{ body: 'p-4 sm:p-4 h-full flex flex-col' }">
      <div :class="$style.trendHead">
        <h3 :class="$style.trendTitle">近 7 日运行趋势</h3>
        <span v-if="refreshing" :class="$style.syncing" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" aria-hidden="true" />同步中
        </span>
      </div>
      <div v-if="trendOption" :class="$style.trendChart">
        <EChart :option="trendOption" :height="188" label="近 7 日哨兵命中与错误、动作成功与失败按日堆叠" />
        <p v-if="trendEmpty" :class="$style.trendEmpty">近 7 日暂无哨兵命中或动作执行记录</p>
      </div>
      <div v-else-if="trendError" :class="$style.trendState">
        <span>{{ trendError }}</span>
        <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="emit('retryTrend')" />
      </div>
      <USkeleton v-else :class="$style.trendSkeleton" />
    </UCard>
  </div>
</template>

<style module src="./index.module.css"></style>
