<script setup lang="ts">
import { computed } from 'vue'
import { EChart, useChartTheme } from '@/components'
import type { CatalogLinkType, CatalogObjectType, FilterValue, InstanceStatsField, InstanceTypeStats } from '@/interfaces/ontology/model'
import InteractiveChart from '../interactive-chart/index.vue'
import { coveragePercent, splitProfileFields, typeLabel, type ActiveFilters, type InstanceKind } from '../../instance-browser'
import { buildCategoryBarOption, buildHistogramOption, buildTrendOption, categoryChartHeight, categoryRows } from '../../chart-options'
import { formatMetric, formatNumber, instanceSourceLabel, profileFilterHint } from '../../instance-format'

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
  filterHint: profileFilterHint(props.activeFilters[field.name]),
})))
const numberCards = computed(() => fields.value.numbers.map((field) => ({ field, option: buildHistogramOption(theme.value, field) })))
const noProfileFields = computed(() => !fields.value.categories.length && !fields.value.numbers.length && !fields.value.dates.length)

const LUCIDE_SHORT_NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

/**
 * 名片图标照参考原样显示存的值：i-lucide-* 直接用，短名（box）补成 i-lucide-box；
 * 都不是（如从参考导入的 emoji）时按文字原样显示，不丢成默认图标。没有图标时用参考的兜底 #。
 */
const icon = computed<{ name: string } | { text: string }>(() => {
  const value = props.typeNode.icon?.trim() ?? ''
  if (!value) return { name: 'i-lucide-hash' }
  if (value.startsWith('i-')) return { name: value }
  if (LUCIDE_SHORT_NAME_RE.test(value)) return { name: `i-lucide-${value}` }
  return { text: value }
})
/** 类型色底：类型自己的颜色 14% 作底、原色作图标色；没有颜色时用主色。 */
const iconStyle = computed(() => {
  const tint = props.typeNode.color || 'var(--ui-primary)'
  return { background: `color-mix(in srgb, ${tint} 14%, transparent)`, color: tint }
})

function onCategoryClick(field: InstanceStatsField, dataIndex: number) {
  const value = categoryRows(field)[dataIndex]?.value
  if (value !== null && value !== undefined) emit('filter', field.name, value)
}
</script>

<template>
  <section :class="$style.section">
    <h2 :class="$style.title">数据画像</h2>

    <!-- 类型名片：图标加类型色底、名称和编码、共 N 条、采样提示、各来源条数（照参考） -->
    <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
      <div :class="$style.card">
        <span :class="$style.typeIcon" :style="iconStyle" aria-hidden="true">
          <UIcon v-if="'name' in icon" :name="icon.name" />
          <template v-else>{{ icon.text }}</template>
        </span>
        <span :class="$style.cardName" :title="typeNode.description || undefined">
          <span :class="$style.ellipsis">{{ typeLabel(typeNode) }}</span>
          <span :class="$style.code">{{ typeNode.name }}</span>
        </span>
        <USkeleton v-if="loading && !stats" :class="$style.inlineSkeleton" />
        <span v-else :class="$style.total">共 <b>{{ formatNumber(stats?.total ?? typeNode.instance_count) }}</b> 条</span>
        <span v-if="stats?.truncated" :class="$style.sampled" title="数据量较大，分布统计基于前 20000 条采样">分布基于 2 万条采样</span>
        <span v-if="stats?.by_source?.length" :class="$style.sources">
          <span v-for="entry in stats.by_source" :key="entry.source" :class="$style.source">
            {{ instanceSourceLabel(entry.source) }} {{ formatNumber(entry.count) }}
          </span>
        </span>
      </div>
    </UCard>

    <!-- 照参考：名片在上，加载失败的提示在名片下面 -->
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="数据画像加载失败"
      :description="error"
      :actions="[{ label: '重试', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: () => emit('retry') }]"
    />

    <div v-if="loading && !stats" :class="$style.grid">
      <div v-for="index in 2" :key="index" :class="$style.group">
        <USkeleton :class="$style.titleSkeleton" />
        <USkeleton :class="$style.cardSkeleton" />
      </div>
    </div>

    <div v-else-if="stats" :class="$style.grid">
      <div :class="$style.group">
        <h3 :class="$style.groupTitle">{{ kind === 'link' ? '近 30 天新增趋势' : '近 30 天新增 / 更新趋势' }}</h3>
        <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
          <EChart v-if="trendOption" :option="trendOption" :height="180" label="近 30 天每日新增与更新实例数" />
        </UCard>
      </div>

      <p v-if="noProfileFields" :class="$style.noFields">该类型暂无可画像的字段取值</p>

      <div v-for="card in categoryCards" :key="card.field.name" :class="$style.group">
        <h3 :class="$style.groupTitle">
          <span :class="$style.ellipsis">{{ card.field.label }} · 值分布</span>
          <span :class="$style.meta">
            覆盖率 {{ coveragePercent(card.field.coverage) }}<template v-if="typeof card.field.distinct === 'number'"> · 去重 {{ formatNumber(card.field.distinct) }} 种</template>
          </span>
        </h3>
        <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
          <InteractiveChart
            :option="card.option"
            :height="card.height"
            :label="`${card.field.label}取值分布，点击条形按该值过滤`"
            @select="(target) => onCategoryClick(card.field, target.dataIndex)"
          />
          <p v-if="card.filterHint" :class="$style.filterHint">{{ card.filterHint }}</p>
        </UCard>
      </div>

      <div v-for="card in numberCards" :key="card.field.name" :class="$style.group">
        <h3 :class="$style.groupTitle">
          <span :class="$style.ellipsis">{{ card.field.label }} · 数值范围</span>
          <span :class="$style.meta">覆盖率 {{ coveragePercent(card.field.coverage) }}</span>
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

      <!-- 日期字段每个一张卡，照参考原样显示最早到最晚 -->
      <div v-for="field in fields.dates" :key="field.name" :class="$style.group">
        <h3 :class="$style.groupTitle">
          <span :class="$style.ellipsis">{{ field.label }} · 时间范围</span>
          <span :class="$style.meta">覆盖率 {{ coveragePercent(field.coverage) }}</span>
        </h3>
        <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
          <p :class="$style.range">
            <UIcon name="i-lucide-calendar-range" :class="$style.rangeIcon" />
            <span>{{ String(field.min) }}</span>
            <span :class="$style.rangeArrow" aria-hidden="true">→</span>
            <span>{{ field.max === undefined || field.max === null ? '—' : String(field.max) }}</span>
          </p>
        </UCard>
      </div>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
