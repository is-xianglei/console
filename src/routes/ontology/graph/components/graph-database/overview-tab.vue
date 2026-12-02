<script setup lang="ts">
import { computed } from 'vue'
import type { GraphAnalytics, GraphSchema } from '../../graph-database'
import { NODE_ICON_FALLBACK, iconTileStyle } from './display'

defineOptions({ name: 'OntologyGraphDatabaseOverview' })

const props = defineProps<{ schema: GraphSchema; analytics: GraphAnalytics }>()
const emit = defineEmits<{ openNode: [label: string] }>()

const stats = computed(() => [
  { label: '节点类型', value: props.analytics.totalNodes, icon: 'i-lucide-box', tone: 'toneNode' },
  { label: '关系类型', value: props.analytics.totalRelationships, icon: 'i-lucide-arrow-left-right', tone: 'toneRelation' },
  { label: '属性总数', value: props.analytics.totalProperties, icon: 'i-lucide-hash', tone: 'toneProperty' },
  { label: '图密度', value: props.analytics.density, icon: 'i-lucide-link', tone: 'toneDensity' },
])

const MAPPINGS = [
  { from: '对象类型 (ObjectType)', to: '节点标签 (:Label)' },
  { from: '属性 (Property)', to: '节点属性 {key: value}' },
  { from: '关系', to: '关系 -[:TYPE]->' },
  { from: '主键 (PrimaryKey)', to: '唯一性约束 UNIQUE' },
]

const preview = computed(() => props.schema.nodeLabels.slice(0, 8))
</script>

<template>
  <div :class="$style.stack">
    <div :class="$style.stats4">
      <div v-for="stat in stats" :key="stat.label" :class="$style.stat">
        <UIcon :name="stat.icon" :class="[$style.statIcon, $style[stat.tone]]" />
        <div>
          <div :class="$style.statValue">{{ stat.value }}</div>
          <div :class="$style.statLabel">{{ stat.label }}</div>
        </div>
      </div>
    </div>

    <section :class="$style.card">
      <div :class="$style.cardHead">
        <h3 :class="$style.cardTitle">
          <UIcon name="i-lucide-flask-conical" :class="$style.cardTitleIcon" />
          本体 → 图数据库 映射规则
        </h3>
      </div>
      <div :class="[$style.cardBody, $style.mappingGrid]">
        <div v-for="row in MAPPINGS" :key="row.from" :class="$style.mappingRow">
          <span :class="$style.mappingFrom">{{ row.from }}</span>
          <UIcon name="i-lucide-arrow-right" :class="$style.mappingArrow" />
          <span :class="$style.mappingTo">{{ row.to }}</span>
        </div>
      </div>
    </section>

    <section :class="$style.card">
      <div :class="$style.cardHead">
        <h3 :class="$style.cardTitle">
          <UIcon name="i-lucide-table" :class="$style.cardTitleIcon" />
          Schema 概览
        </h3>
        <span :class="$style.cardMeta">前 8 项</span>
      </div>
      <div :class="[$style.cardBody, $style.previewGrid]">
        <button
          v-for="node in preview"
          :key="node.id"
          type="button"
          :class="$style.previewItem"
          @click="emit('openNode', node.label)"
        >
          <span :class="$style.iconTile" :style="iconTileStyle(node.color)">
            <UIcon :name="node.icon || NODE_ICON_FALLBACK" />
          </span>
          <span :class="$style.previewText">
            <span :class="$style.previewName">{{ node.displayName }}</span>
            <span :class="$style.previewMeta">{{ node.properties.length }} 属性</span>
          </span>
        </button>
      </div>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
