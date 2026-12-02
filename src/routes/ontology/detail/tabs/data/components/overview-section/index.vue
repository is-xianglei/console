<script setup lang="ts">
import { computed } from 'vue'
import { EChart, useChartTheme } from '@/components'
import type { InstanceCatalog, OntologyOverview } from '@/interfaces/ontology/model'
import InteractiveChart from '../interactive-chart/index.vue'
import {
  activityTotal,
  buildSourceSlices,
  buildTypeSlices,
  catalogInstanceTotals,
  type SourceSlice,
  type TypeSelection,
} from '../../instance-browser'
import { buildActivityOption, buildSourceDonutOption, buildTypeBarOption, sourceSliceColor } from '../../chart-options'
import { formatNumber } from '../../instance-format'

defineOptions({ name: 'InstanceOverviewSection' })

const props = defineProps<{
  catalog: InstanceCatalog
  /** 总览接口失败时为 null：来源显示空态，近 7 天活跃按 0 计、活动图只画坐标轴（照参考）。 */
  overview: OntologyOverview | null
}>()

const emit = defineEmits<{
  selectType: [selection: TypeSelection]
  filterSource: [source: string]
  /** 点 KPI 卡：滚到下方实例浏览器。 */
  scrollToBrowser: []
}>()

const CHART_HEIGHT = 200

const theme = useChartTheme()

const totals = computed(() => catalogInstanceTotals(props.catalog))
const days = computed(() => props.overview?.runtime.daily_7d ?? [])

// 小字只留数据（覆盖几类）；「点击类型分布图可直达数据」「哨兵命中与动作执行总量」是说明，按取舍 2 不放
const kpis = computed(() => [
  { key: 'objects', label: '对象实例', value: formatNumber(totals.value.objects), sub: `覆盖 ${props.catalog.object_types.length} 类对象实体` },
  { key: 'links', label: '关系实例', value: formatNumber(totals.value.links), sub: `覆盖 ${props.catalog.link_types.length} 类实体关系` },
  { key: 'types', label: '数据类型', value: formatNumber(props.catalog.object_types.length + props.catalog.link_types.length), sub: '' },
  { key: 'activity', label: '近 7 天活跃', value: formatNumber(activityTotal(days.value)), sub: '' },
])

const typeSlices = computed(() => buildTypeSlices(props.catalog))
const typeOption = computed(() => buildTypeBarOption(theme.value, typeSlices.value))

const sourceSlices = computed(() => buildSourceSlices(props.overview?.data.instances_by_source))
const sourceTotal = computed(() => sourceSlices.value.reduce((sum, slice) => sum + slice.count, 0))
const sourceOption = computed(() => buildSourceDonutOption(theme.value, sourceSlices.value))
const legend = computed(() => sourceSlices.value.map((slice, index) => ({ ...slice, color: sourceSliceColor(theme.value, index) })))

const activityOption = computed(() => buildActivityOption(theme.value, days.value))

function onTypeClick(target: { dataIndex: number }) {
  const selection = typeSlices.value[target.dataIndex]?.selection
  if (selection) emit('selectType', selection)
}

function pickSource(slice: SourceSlice | undefined) {
  if (slice) emit('filterSource', slice.source)
}
</script>

<template>
  <section :class="$style.section">
    <div :class="$style.kpis">
      <button
        v-for="item in kpis"
        :key="item.key"
        type="button"
        :class="$style.kpi"
        @click="emit('scrollToBrowser')"
      >
        <span :class="$style.kpiHead">
          <span :class="$style.kpiValue">{{ item.value }}</span>
          <span :class="$style.kpiLabel">{{ item.label }}</span>
        </span>
        <span v-if="item.sub" :class="$style.kpiSub" :title="item.sub">{{ item.sub }}</span>
      </button>
    </div>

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
          <p v-else :class="$style.chartEmpty" :style="{ height: `${CHART_HEIGHT}px` }">暂无实例数据分布 —— 数据灌入后这里会展示各类型占比</p>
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
                <span :class="$style.donutCaption">实例总数</span>
              </div>
            </div>
            <ul :class="$style.legend">
              <li v-for="item in legend" :key="item.key">
                <button
                  type="button"
                  :class="$style.legendItem"
                  :title="`过滤来源：${item.label}`"
                  @click="pickSource(item)"
                >
                  <span :class="$style.legendDot" :style="{ background: item.color }"></span>
                  <span :class="$style.legendLabel">{{ item.label }}</span>
                  <span :class="$style.legendValue">{{ formatNumber(item.count) }}</span>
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
          <EChart :option="activityOption" :height="CHART_HEIGHT" label="近 7 天哨兵命中、动作成功与失败次数" />
        </UCard>
      </div>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
