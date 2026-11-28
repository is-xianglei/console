<script setup lang="ts">
import { computed } from 'vue'
import { EChart, useChartTheme } from '@/components'
import type { InstanceCatalog, OntologyOverview } from '@/interfaces/ontology/model'
import InteractiveChart from '../interactive-chart/index.vue'
import { activityTotal, buildSourceSlices, buildTypeSlices, type SourceSlice, type TypeSelection } from '../../instance-browser'
import { buildActivityOption, buildSourceDonutOption, buildTypeBarOption, sourceSliceColor } from '../../chart-options'
import { formatNumber } from '../../instance-format'

defineOptions({ name: 'InstanceOverviewSection' })

const props = defineProps<{
  catalog: InstanceCatalog
  /** 总览接口失败时为 null：来源与活动显示空态，不影响其余部分。 */
  overview: OntologyOverview | null
}>()

const emit = defineEmits<{
  selectType: [selection: TypeSelection]
  filterSource: [source: string]
}>()

const CHART_HEIGHT = 200

const theme = useChartTheme()

const objectTotal = computed(() => props.catalog.objectTypes.reduce((sum, item) => sum + item.instanceCount, 0))
const linkTotal = computed(() => props.catalog.linkTypes.reduce((sum, item) => sum + item.instanceCount, 0))
const days = computed(() => props.overview?.runtime.daily7d ?? [])

const kpis = computed(() => [
  { key: 'objects', label: '对象实例', value: formatNumber(objectTotal.value) },
  { key: 'links', label: '关系实例', value: formatNumber(linkTotal.value) },
  { key: 'types', label: '数据类型', value: formatNumber(props.catalog.objectTypes.length + props.catalog.linkTypes.length) },
  { key: 'activity', label: '近 7 天活跃', value: props.overview ? formatNumber(activityTotal(days.value)) : '—' },
])

const typeSlices = computed(() => buildTypeSlices(props.catalog))
const typeOption = computed(() => buildTypeBarOption(theme.value, typeSlices.value))

const sourceSlices = computed(() => buildSourceSlices(props.overview?.data.instancesBySource))
const sourceTotal = computed(() => sourceSlices.value.reduce((sum, slice) => sum + slice.count, 0))
const sourceOption = computed(() => buildSourceDonutOption(theme.value, sourceSlices.value))
const legend = computed(() => sourceSlices.value.map((slice, index) => ({
  ...slice,
  color: sourceSliceColor(theme.value, slice, index),
  percent: sourceTotal.value ? Math.round((slice.count / sourceTotal.value) * 100) : 0,
})))

const activityOption = computed(() => buildActivityOption(theme.value, days.value))

function onTypeClick(target: { dataIndex: number }) {
  const selection = typeSlices.value[target.dataIndex]?.selection
  if (selection) emit('selectType', selection)
}

function pickSource(slice: SourceSlice | undefined) {
  if (slice?.source) emit('filterSource', slice.source)
}
</script>

<template>
  <section :class="$style.section">
    <dl :class="$style.kpis">
      <div v-for="item in kpis" :key="item.key" :class="$style.kpi">
        <dt :class="$style.kpiLabel">{{ item.label }}</dt>
        <dd :class="$style.kpiValue">{{ item.value }}</dd>
      </div>
    </dl>

    <div :class="$style.charts">
      <div :class="$style.group">
        <h3 :class="$style.groupTitle">类型分布</h3>
        <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
          <InteractiveChart
            v-if="typeSlices.length"
            :option="typeOption"
            :height="CHART_HEIGHT"
            label="各类型实例数量，点击条形查看该类型数据"
            @select="onTypeClick"
          />
          <p v-else :class="$style.chartEmpty" :style="{ height: `${CHART_HEIGHT}px` }">暂无实例数据</p>
        </UCard>
      </div>

      <div :class="$style.group">
        <h3 :class="$style.groupTitle">来源构成</h3>
        <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
          <div v-if="sourceSlices.length" :class="$style.donut">
            <div :class="$style.donutChart">
              <InteractiveChart
                :option="sourceOption"
                :height="CHART_HEIGHT"
                label="对象实例来源构成，点击扇区按来源过滤"
                @select="(target) => pickSource(sourceSlices[target.dataIndex])"
              />
              <div :class="$style.donutCenter" aria-hidden="true">
                <span :class="$style.donutTotal">{{ formatNumber(sourceTotal) }}</span>
              </div>
            </div>
            <ul :class="$style.legend">
              <li v-for="item in legend" :key="item.key">
                <button
                  type="button"
                  :class="$style.legendItem"
                  :disabled="item.source === null"
                  :title="`${item.label} ${formatNumber(item.count)} 条`"
                  :aria-label="item.source === null ? undefined : `按来源过滤：${item.label}`"
                  @click="pickSource(item)"
                >
                  <span :class="$style.legendDot" :style="{ background: item.color }"></span>
                  <span :class="$style.legendLabel">{{ item.label }}</span>
                  <span :class="$style.legendValue">{{ item.percent }}%</span>
                </button>
              </li>
            </ul>
          </div>
          <p v-else :class="$style.chartEmpty" :style="{ height: `${CHART_HEIGHT}px` }">暂无来源数据</p>
        </UCard>
      </div>

      <div :class="$style.group">
        <h3 :class="$style.groupTitle">近 7 天运行活动</h3>
        <UCard variant="outline" :ui="{ body: 'p-3 sm:p-3' }">
          <EChart v-if="days.length" :option="activityOption" :height="CHART_HEIGHT" label="近 7 天哨兵命中、动作成功与失败次数" />
          <p v-else :class="$style.chartEmpty" :style="{ height: `${CHART_HEIGHT}px` }">暂无运行数据</p>
        </UCard>
      </div>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
