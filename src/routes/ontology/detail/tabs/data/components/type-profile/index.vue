<script setup lang="ts">
import { computed } from 'vue'
import { EChart, useChartTheme } from '@/components'
import type { CatalogLinkType, CatalogObjectType, FilterValue, InstanceStatsField, InstanceTypeStats } from '@/interfaces/ontology/model'
import InteractiveChart from '../interactive-chart/index.vue'
import { coveragePercent, splitProfileFields, typeLabel, type ActiveFilters, type InstanceKind } from '../../instance-browser'
import { buildCategoryBarOption, buildHistogramOption, buildTrendOption, categoryChartHeight, categoryRows } from '../../chart-options'
import { formatMetric, formatNumber, instanceSourceLabel, resolveInstanceValueDisplay } from '../../instance-format'

/** 类型画像：始终统计该类型全量，不随上方表格的搜索与过滤变化。 */
defineOptions({ name: 'InstanceTypeProfile' })

const props = defineProps<{
  kind: InstanceKind
  typeNode: CatalogObjectType | CatalogLinkType
  stats: InstanceTypeStats | null
  loading: boolean
  error: string | null
  activeFilters: ActiveFilters
}>()

const emit = defineEmits<{
  filter: [name: string, value: FilterValue]
  retry: []
}>()

const theme = useChartTheme()

const fields = computed(() => splitProfileFields(props.stats))
const trendOption = computed(() => (props.stats ? buildTrendOption(theme.value, props.stats) : null))
const categoryCards = computed(() => fields.value.categories.map((field) => ({
  field,
  option: buildCategoryBarOption(theme.value, field, props.activeFilters[field.name] ?? []),
  height: categoryChartHeight(field),
})))
const numberCards = computed(() => fields.value.numbers.map((field) => ({ field, option: buildHistogramOption(theme.value, field) })))

const icon = computed(() => (props.typeNode.icon?.startsWith('i-') ? props.typeNode.icon : props.kind === 'link' ? 'i-lucide-link-2' : 'i-lucide-box'))

function dateText(field: InstanceStatsField, value: unknown): string {
  const display = resolveInstanceValueDisplay(value, field.type)
  return display.kind === 'empty' ? '—' : display.text
}

function onCategoryClick(field: InstanceStatsField, dataIndex: number) {
  const value = categoryRows(field)[dataIndex]?.value
  if (value !== null && value !== undefined) emit('filter', field.name, value)
}
</script>

<template>
  <section :class="$style.section">
    <h2 :class="$style.title">数据画像</h2>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="数据画像加载失败"
      :description="error"
      :actions="[{ label: '重试', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: () => emit('retry') }]"
    />

    <div :class="$style.grid">
      <div :class="$style.group">
        <h3 :class="$style.groupTitle">
          <UIcon :name="icon" :class="$style.typeIcon" />
          <span :class="$style.ellipsis">{{ typeLabel(typeNode) }}</span>
        </h3>
        <UCard variant="outline" :ui="{ body: 'py-0 sm:py-0 px-4 sm:px-4' }">
          <dl :class="$style.rows">
            <div :class="$style.row">
              <dt>编码</dt>
              <dd :class="$style.code">{{ typeNode.name }}</dd>
            </div>
            <div :class="$style.row">
              <dt>实例</dt>
              <dd>
                <USkeleton v-if="loading && !stats" :class="$style.inlineSkeleton" />
                <template v-else>{{ formatNumber(stats?.total ?? typeNode.instanceCount) }} 条</template>
              </dd>
            </div>
            <div v-for="entry in stats?.bySource ?? []" :key="entry.source" :class="$style.row">
              <dt>{{ instanceSourceLabel(entry.source) }}</dt>
              <dd>{{ formatNumber(entry.count) }}</dd>
            </div>
            <div v-if="stats?.truncated" :class="$style.row">
              <dt>统计范围</dt>
              <dd :class="$style.warning">
                <UIcon name="i-lucide-triangle-alert" />
                基于采样
              </dd>
            </div>
          </dl>
        </UCard>
      </div>

      <template v-if="loading && !stats">
        <div v-for="index in 2" :key="index" :class="$style.group">
          <USkeleton :class="$style.titleSkeleton" />
          <USkeleton :class="$style.cardSkeleton" />
        </div>
      </template>

      <template v-else-if="stats">
        <div :class="$style.group">
          <h3 :class="$style.groupTitle">{{ kind === 'link' ? '近 30 天新增' : '近 30 天新增 / 更新' }}</h3>
          <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
            <EChart v-if="trendOption" :option="trendOption" :height="180" label="近 30 天每日新增与更新实例数" />
          </UCard>
        </div>

        <div v-for="card in categoryCards" :key="card.field.name" :class="$style.group">
          <h3 :class="$style.groupTitle">
            <span :class="$style.ellipsis">{{ card.field.label }}</span>
            <span :class="$style.meta">覆盖 {{ coveragePercent(card.field.coverage) }}</span>
          </h3>
          <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
            <InteractiveChart
              :option="card.option"
              :height="card.height"
              :label="`${card.field.label}取值分布，点击条形按该值过滤`"
              @select="(target) => onCategoryClick(card.field, target.dataIndex)"
            />
          </UCard>
        </div>

        <div v-for="card in numberCards" :key="card.field.name" :class="$style.group">
          <h3 :class="$style.groupTitle">
            <span :class="$style.ellipsis">{{ card.field.label }}</span>
            <span :class="$style.meta">覆盖 {{ coveragePercent(card.field.coverage) }}</span>
          </h3>
          <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
            <dl :class="$style.metrics">
              <div><dt>最小</dt><dd>{{ formatMetric(card.field.min) }}</dd></div>
              <div><dt>平均</dt><dd>{{ formatMetric(card.field.avg) }}</dd></div>
              <div><dt>最大</dt><dd>{{ formatMetric(card.field.max) }}</dd></div>
            </dl>
            <EChart :option="card.option" :height="120" :label="`${card.field.label}取值直方图`" />
          </UCard>
        </div>

        <div v-if="fields.dates.length" :class="$style.group">
          <h3 :class="$style.groupTitle">日期范围</h3>
          <UCard variant="outline" :ui="{ body: 'py-0 sm:py-0 px-4 sm:px-4' }">
            <dl :class="$style.rows">
              <div v-for="field in fields.dates" :key="field.name" :class="$style.row">
                <dt>{{ field.label }}</dt>
                <dd :class="$style.range">{{ dateText(field, field.min) }} → {{ dateText(field, field.max) }}</dd>
              </div>
            </dl>
          </UCard>
        </div>
      </template>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
