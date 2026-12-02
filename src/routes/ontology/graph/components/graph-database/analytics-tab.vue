<script setup lang="ts">
import { computed } from 'vue'
import { CARDINALITIES, type GraphAnalytics, type GraphSchema } from '../../graph-database'
import { NODE_ICON_FALLBACK, iconTileStyle } from './display'

defineOptions({ name: 'OntologyGraphDatabaseAnalytics' })

const props = defineProps<{ schema: GraphSchema; analytics: GraphAnalytics }>()

const stats = computed(() => [
  { label: '平均属性/节点', value: props.analytics.avgPropsPerNode },
  { label: '图密度系数', value: props.analytics.density },
  { label: '平均关系度', value: props.analytics.avgDegree },
])

const ranking = computed(() => {
  const max = props.analytics.topConnected[0]?.[1] || 1
  return props.analytics.topConnected.map(([label, count]) => {
    const node = props.schema.nodeLabels.find((item) => item.label === label)
    return { label, count, max, name: node?.displayName || label, icon: node?.icon, color: node?.color }
  })
})

const cardinalities = computed(() => CARDINALITIES.map((key) => ({ key, count: props.analytics.cardinalityCount[key] })))
</script>

<template>
  <div :class="$style.stack">
    <div :class="$style.stats3">
      <div v-for="stat in stats" :key="stat.label" :class="$style.stat">
        <div>
          <div :class="$style.statValue">{{ stat.value }}</div>
          <div :class="$style.statLabel">{{ stat.label }}</div>
        </div>
      </div>
    </div>

    <section :class="$style.card">
      <div :class="$style.cardHead">
        <h3 :class="$style.cardTitle">
          <UIcon name="i-lucide-cpu" :class="$style.cardTitleIcon" />
          连接度 Top 5
        </h3>
      </div>
      <ol :class="[$style.cardBody, $style.rankList]">
        <li v-for="(item, index) in ranking" :key="item.label" :class="$style.rankItem">
          <span :class="$style.rankNo">#{{ index + 1 }}</span>
          <span :class="$style.iconTile" :style="iconTileStyle(item.color)">
            <UIcon :name="item.icon || NODE_ICON_FALLBACK" />
          </span>
          <div :class="$style.rankMain">
            <div :class="$style.rankHead">
              <span :class="$style.rankName">{{ item.name }}</span>
              <span :class="$style.rankCount">{{ item.count }} 关系</span>
            </div>
            <UProgress :model-value="item.count" :max="item.max" size="xs" />
          </div>
        </li>
      </ol>
    </section>

    <section :class="$style.card">
      <div :class="$style.cardHead">
        <h3 :class="$style.cardTitle">
          <UIcon name="i-lucide-chart-pie" :class="$style.cardTitleIcon" />
          基数分布
        </h3>
      </div>
      <div :class="[$style.cardBody, $style.cardinalityGrid]">
        <div v-for="item in cardinalities" :key="item.key" :class="$style.cardinalityItem">
          <div :class="$style.cardinalityValue">{{ item.count }}</div>
          <div :class="$style.cardinalityKey">{{ item.key }}</div>
        </div>
      </div>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
