<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useChartTheme } from '@/components'
import type { OntologyOverview, OverviewHealthTarget } from '@/interfaces/ontology/model'
import { factRows, formatCount, mappingCoverage, sourceSegments, structureSegments } from '../../overview-model'

/** 总览右上的关键指标条：一张卡四格，点格子切到对应标签。构成条、环形、进度、条形榜都是纯 CSS。 */
defineOptions({ name: 'OntologyKpiRail' })

const props = defineProps<{ overview: OntologyOverview }>()

const chartTheme = useChartTheme()

function tabLink(tab: OverviewHealthTarget): RouteLocationRaw {
  return { query: { tab } }
}

const structure = computed(() => {
  const theme = chartTheme.value
  const segments = structureSegments(props.overview.model).map((item) => ({ ...item, color: theme.color(item.slot) }))
  const total = segments.reduce((sum, item) => sum + item.value, 0)
  return {
    segments,
    bars: total > 0 ? segments.filter((item) => item.value > 0).map((item) => ({ ...item, width: `${(item.value / total) * 100}%` })) : [],
  }
})

const sources = computed(() => {
  const theme = chartTheme.value
  const segments = sourceSegments(props.overview.data.instances_by_source).map((item) => ({ ...item, color: theme.color(item.slot) }))
  const total = segments.reduce((sum, item) => sum + item.value, 0)
  let acc = 0
  const stops = segments.filter((item) => item.value > 0).map((item) => {
    const from = acc
    acc += (item.value / total) * 100
    return `${item.color} ${from}% ${acc}%`
  })
  return { segments, gradient: total > 0 ? `conic-gradient(${stops.join(', ')})` : undefined }
})

const mappings = computed(() => props.overview.data.mappings)
const coverage = computed(() => mappingCoverage(mappings.value))
const unbound = computed(() => mappings.value.total - mappings.value.bound)

const facts = computed(() => {
  const theme = chartTheme.value
  const { rows, hiddenKinds } = factRows(props.overview.facts.by_kind)
  const max = Math.max(1, ...rows.map((item) => item.value))
  return {
    rows: rows.map((item, index) => ({ ...item, color: theme.color(index), width: `${Math.max(4, (item.value / max) * 100)}%` })),
    hiddenKinds,
  }
})
</script>

<template>
  <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
    <div :class="$style.wrap">
      <div :class="$style.rail">
        <RouterLink :to="tabLink('design')" replace :class="$style.cell" aria-label="当前发布结构，进入结构标签">
          <span :class="$style.label">当前发布结构<UIcon name="i-lucide-chevron-right" :class="$style.go" /></span>
          <span :class="$style.headline"><strong>{{ formatCount(overview.model.object_types) }}</strong><small>对象实体</small></span>
          <span :class="[$style.composeBar, { [$style.composeEmpty]: !structure.bars.length }]" aria-hidden="true">
            <i v-for="item in structure.bars" :key="item.key" :style="{ width: item.width, background: item.color }"></i>
          </span>
          <ul :class="$style.legend">
            <li v-for="item in structure.segments" :key="item.key">
              <i :class="$style.swatch" :style="{ background: item.color }" aria-hidden="true"></i>
              <span>{{ item.label }}</span>
              <b>{{ item.value }}</b>
            </li>
          </ul>
          <span v-if="overview.model.actions === 0" :class="$style.status"><UIcon name="i-lucide-circle-alert" />暂无动作类型</span>
        </RouterLink>

        <RouterLink :to="tabLink('data')" replace :class="$style.cell" aria-label="当前实例投影，进入实例数据标签">
          <span :class="$style.label">当前实例投影<UIcon name="i-lucide-chevron-right" :class="$style.go" /></span>
          <span :class="$style.donutRow">
            <span :class="[$style.donut, { [$style.donutEmpty]: !sources.gradient }]" :style="{ background: sources.gradient }">
              <span :class="$style.donutCenter">
                <b>{{ formatCount(overview.data.instances) }}</b>
                <small>对象实例</small>
              </span>
            </span>
            <span :class="$style.donutSide">
              <ul :class="[$style.legend, $style.legendColumn]">
                <li v-for="item in sources.segments" :key="item.key">
                  <i :class="$style.swatch" :style="{ background: item.color }" aria-hidden="true"></i>
                  <span>{{ item.label }}</span>
                  <b>{{ formatCount(item.value) }}</b>
                </li>
              </ul>
              <span :class="$style.sideNote">链接实例 {{ formatCount(overview.data.link_instances) }}</span>
            </span>
          </span>
          <span v-if="!sources.segments.length" :class="$style.status"><UIcon name="i-lucide-circle-alert" />暂无实例数据</span>
        </RouterLink>

        <RouterLink :to="tabLink('data-mapping')" replace :class="$style.cell" aria-label="数据映射，进入数据映射标签">
          <span :class="$style.label">数据映射<UIcon name="i-lucide-chevron-right" :class="$style.go" /></span>
          <span :class="$style.headline"><strong>{{ formatCount(mappings.bound) }}</strong><small>/ {{ formatCount(mappings.total) }} 已显式绑定</small></span>
          <template v-if="coverage != null">
            <span :class="$style.progressRow">
              <UProgress
                :model-value="coverage"
                :max="100"
                size="sm"
                :color="coverage === 100 ? 'success' : 'primary'"
                :class="$style.progress"
                :aria-label="`映射绑定覆盖 ${coverage}%`"
              />
              <b>{{ coverage }}%</b>
            </span>
            <span :class="$style.caption">名称匹配 {{ mappings.name_match }} · 数据自建 {{ mappings.auto_create }}</span>
          </template>
          <span v-if="mappings.total === 0" :class="$style.status"><UIcon name="i-lucide-database" />暂无映射记录</span>
          <span v-else-if="unbound === 0" :class="$style.status" data-tone="success"><UIcon name="i-lucide-circle-check" />当前未发现未绑定映射</span>
          <span v-else :class="$style.status" data-tone="warning"><UIcon name="i-lucide-circle-alert" />{{ unbound }} 条映射待确认</span>
        </RouterLink>

        <RouterLink :to="tabLink('governance')" replace :class="$style.cell" aria-label="当前版本事实流，进入治理推演标签">
          <span :class="$style.label">当前版本事实流<UIcon name="i-lucide-chevron-right" :class="$style.go" /></span>
          <span :class="$style.headline"><strong>{{ formatCount(overview.facts.total) }}</strong><small>条</small></span>
          <ul v-if="facts.rows.length" :class="$style.barList">
            <li v-for="item in facts.rows" :key="item.key">
              <span :class="$style.barLabel">{{ item.label }}</span>
              <span :class="$style.barTrack" aria-hidden="true"><i :style="{ width: item.width, background: item.color }"></i></span>
              <b :class="$style.barValue">{{ formatCount(item.value) }}</b>
            </li>
          </ul>
          <span v-else :class="$style.status"><UIcon name="i-lucide-circle-alert" />尚无事实记录</span>
          <span v-if="facts.hiddenKinds" :class="$style.status">另有 {{ facts.hiddenKinds }} 个类型未列出，合计 {{ formatCount(overview.facts.total) }} 条</span>
        </RouterLink>
      </div>
    </div>
  </UCard>
</template>

<style module src="./index.module.css"></style>
