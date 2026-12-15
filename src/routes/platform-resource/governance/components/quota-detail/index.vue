<script setup lang="ts">
import { computed, ref } from 'vue'
import { dimensions, recordStatus } from '../../catalog'
import { formatMoney, formatNumber, quotaForecast, quotaUsage } from '../../model'
import type { Quota } from '../../types'
import styles from '../../detail.module.css'

defineOptions({ name: 'GovernanceQuotaDetail' })

const props = defineProps<{ record: Quota }>()
const usage = computed(() => quotaUsage(props.record))
const status = computed(() => recordStatus(props.record))
const elapsed = ref('20')
const period = ref('30')
const projection = computed(() => quotaForecast(props.record, Number(elapsed.value), Number(period.value)))
const forecast = ref<number | null>(null)
const forecastUsage = computed(() => forecast.value === null ? null : forecast.value / props.record.budget * 100)

function updateForecast() {
  forecast.value = projection.value
}
</script>

<template>
  <dl :class="styles.facts">
    <div><dt>维度</dt><dd>{{ dimensions[record.dimension] }}</dd></div>
    <div><dt>负责人</dt><dd>{{ record.owner }}</dd></div>
    <div><dt>月度预算</dt><dd>{{ formatMoney(record.budget) }}</dd></div>
    <div><dt>已用金额</dt><dd>{{ formatMoney(record.spent) }}</dd></div>
  </dl>

  <section :class="styles.section" aria-label="配额用量与阈值">
    <div :class="styles.sectionHeader">
      <div><h3>预算使用</h3><p>{{ formatNumber(usage) }}% 已使用</p></div>
      <UBadge :color="status.color" :label="status.label" variant="subtle" />
    </div>
    <div :class="styles.meter" role="meter" aria-label="预算使用比例" :aria-valuemin="0" :aria-valuemax="Math.max(100, usage)" :aria-valuenow="usage" :aria-valuetext="`${formatNumber(usage)}%`">
      <div :class="[styles.meterFill, styles[status.color]]" :style="{ width: `${Math.min(usage, 100)}%` }"></div>
      <span :class="[styles.meterMarker, styles.warning]" :style="{ left: `${record.warning}%` }" aria-hidden="true"></span>
      <span :class="[styles.meterMarker, styles.error]" :style="{ left: `${Math.min(record.limit, 99.7)}%` }" aria-hidden="true"></span>
    </div>
    <div :class="styles.meterLegend"><span><i :class="styles.warning"></i>告警阈值 {{ record.warning }}%</span><span><i :class="styles.error"></i>限流阈值 {{ record.limit }}%</span></div>
  </section>

  <form :class="styles.section" @submit.prevent="updateForecast">
    <div :class="styles.sectionHeader"><div><h3>周期消耗预测</h3><p>按已过去天数的日均支出推算周期末用量。</p></div></div>
    <div :class="styles.fieldPair">
      <UFormField label="已过去天数" name="elapsed">
        <UInput v-model="elapsed" inputmode="numeric" class="w-full" @update:model-value="forecast = null" />
      </UFormField>
      <UFormField label="周期天数" name="period">
        <UInput v-model="period" inputmode="numeric" class="w-full" @update:model-value="forecast = null" />
      </UFormField>
    </div>
    <p v-if="projection === null" :class="styles.fieldError">请输入有效的天数，已过去天数须在 1 到周期天数之间。</p>
    <UButton type="submit" label="计算预测" icon="i-lucide-calculator" :disabled="projection === null" />
    <div v-if="forecast !== null && forecastUsage !== null" :class="styles.result" role="status">
      <strong>预计用量 {{ formatMoney(forecast) }}（{{ formatNumber(forecastUsage) }}%）</strong>
      <p>{{ forecastUsage >= record.limit ? '预计达到限流阈值' : forecastUsage >= record.warning ? '预计达到告警阈值' : '预计低于告警阈值' }}</p>
    </div>
  </form>
</template>
