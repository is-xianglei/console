<script setup lang="ts">
import { computed } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { filterGraphSchema, type GraphNodeLabel, type GraphPropertyInfo, type GraphSchema, type SchemaFilter } from '../../graph-database'
import { NODE_ICON_FALLBACK, iconTileStyle } from './display'

defineOptions({ name: 'OntologyGraphDatabaseSchema' })

const props = defineProps<{ schema: GraphSchema }>()
const search = defineModel<string>('search', { required: true })
const filter = defineModel<SchemaFilter>('filter', { required: true })
/** 展开的节点标签。 */
const expanded = defineModel<string[]>('expanded', { required: true })

const FILTER_ITEMS = [
  { label: '全部', value: 'all' },
  { label: '节点', value: 'nodes' },
  { label: '关系', value: 'relationships' },
]

const PROPERTY_COLUMNS: TableColumn<GraphPropertyInfo>[] = [
  { accessorKey: 'name', header: '属性名' },
  { accessorKey: 'type', header: '类型' },
  { id: 'constraints', header: '约束' },
]

const filtered = computed(() => filterGraphSchema(props.schema, search.value, filter.value))

function requiredCount(node: GraphNodeLabel): number {
  return node.properties.filter((property) => property.required).length
}

function setExpanded(label: string, open: boolean) {
  const rest = expanded.value.filter((item) => item !== label)
  expanded.value = open ? [...rest, label] : rest
}
</script>

<template>
  <div :class="$style.stack">
    <div :class="$style.toolbar">
      <UInput v-model="search" icon="i-lucide-search" placeholder="搜索节点或关系..." aria-label="搜索节点或关系" :class="$style.grow" />
      <UTabs
        :model-value="filter"
        :items="FILTER_ITEMS"
        :content="false"
        variant="pill"
        size="sm"
        aria-label="筛选节点或关系"
        @update:model-value="(value) => (filter = value as SchemaFilter)"
      />
    </div>

    <section v-if="filter !== 'relationships' && filtered.nodeLabels.length > 0">
      <h3 :class="$style.sectionTitle">
        <UIcon name="i-lucide-box" :class="$style.cardTitleIcon" />
        节点类型
        <span :class="$style.sectionCount">({{ filtered.nodeLabels.length }})</span>
      </h3>
      <div :class="$style.list">
        <UCollapsible
          v-for="node in filtered.nodeLabels"
          :key="node.id"
          :open="expanded.includes(node.label)"
          :class="$style.nodeCard"
          @update:open="(open: boolean) => setExpanded(node.label, open)"
        >
          <template #default="{ open }">
            <button type="button" :class="$style.nodeTrigger">
              <span :class="[$style.iconTile, $style.iconTileLg]" :style="iconTileStyle(node.color)">
                <UIcon :name="node.icon || NODE_ICON_FALLBACK" />
              </span>
              <span :class="$style.nodeText">
                <span :class="$style.nodeTitle">
                  <span :class="$style.nodeLabel">:{{ node.label }}</span>
                  <span :class="$style.nodeDisplay">({{ node.displayName }})</span>
                </span>
                <span :class="$style.nodeMeta">{{ node.properties.length }} 属性 · {{ requiredCount(node) }} 必填</span>
              </span>
              <UIcon :name="open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" :class="$style.chevron" />
            </button>
          </template>

          <template #content>
            <div :class="$style.propsWrap">
              <UTable :data="node.properties" :columns="PROPERTY_COLUMNS">
                <template #name-cell="{ row }">
                  <span :class="$style.propName">
                    <UIcon v-if="row.original.isKey" name="i-lucide-key-round" :class="$style.keyIcon" />
                    <span v-if="row.original.isKey" class="sr-only">主键</span>
                    {{ row.original.name }}
                  </span>
                </template>
                <template #type-cell="{ row }">
                  <UBadge :label="row.original.type" color="warning" variant="subtle" size="sm" :class="$style.mono" />
                </template>
                <template #constraints-cell="{ row }">
                  <span :class="$style.badges">
                    <UBadge v-if="row.original.isKey" label="PRIMARY" color="warning" variant="subtle" size="sm" />
                    <UBadge v-if="row.original.required" label="NOT NULL" color="error" variant="subtle" size="sm" />
                  </span>
                </template>
              </UTable>
            </div>
          </template>
        </UCollapsible>
      </div>
    </section>

    <section v-if="filter !== 'nodes' && filtered.relationships.length > 0">
      <h3 :class="$style.sectionTitle">
        <UIcon name="i-lucide-arrow-left-right" :class="$style.cardTitleIcon" />
        关系类型
        <span :class="$style.sectionCount">({{ filtered.relationships.length }})</span>
      </h3>
      <div :class="$style.relGrid">
        <div v-for="relationship in filtered.relationships" :key="relationship.id" :class="$style.relCard">
          <code :class="$style.pattern">
            <span :class="$style.patternNode">(:{{ relationship.fromLabel }})</span><span :class="$style.patternPunct">-[</span><span :class="$style.patternRel">:{{ relationship.type }}</span><span :class="$style.patternPunct">]-&gt;</span><span :class="$style.patternNode">(:{{ relationship.toLabel }})</span>
          </code>
          <div :class="$style.relMeta">
            <span>{{ relationship.displayName }}</span>
            <UBadge :label="relationship.cardinality" color="neutral" variant="subtle" size="sm" />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
