<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GraphWorkspaceStore } from '../../store'
import {
  analyzeGraphSchema,
  buildCypherStatements,
  buildGraphSchema,
  buildSchemaExport,
  type CypherFilter,
  type SchemaFilter,
} from '../../graph-database'
import AnalyticsTab from './analytics-tab.vue'
import CypherTab from './cypher-tab.vue'
import ExportTab from './export-tab.vue'
import OverviewTab from './overview-tab.vue'
import SchemaTab from './schema-tab.vue'
import VisualTab from './visual-tab.vue'

/**
 * 图数据库视图（照参考 panels/GraphDatabaseView.tsx）：把当前结构映射成 Neo4j 节点 / 关系，
 * 纯前端计算，任何阶段都能打开。面板关闭后 Tab、搜索、选中等状态保留，同参考。
 */
defineOptions({ name: 'OntologyGraphDatabaseView' })

const props = defineProps<{ store: GraphWorkspaceStore; open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()

type TabType = 'overview' | 'visual' | 'schema' | 'cypher' | 'analytics' | 'export'

const TAB_ITEMS = [
  { label: '概览', value: 'overview', icon: 'i-lucide-chart-column' },
  { label: '可视化', value: 'visual', icon: 'i-lucide-sparkles' },
  { label: 'Schema', value: 'schema', icon: 'i-lucide-box' },
  { label: 'Cypher', value: 'cypher', icon: 'i-lucide-square-terminal' },
  { label: '分析', value: 'analytics', icon: 'i-lucide-chart-pie' },
  { label: '导出', value: 'export', icon: 'i-lucide-code' },
]

const activeTab = ref<TabType>('overview')
/** 选中的节点标签：概览点预览项、可视化点节点都会改它。 */
const selectedNode = ref<string | null>(null)
const searchTerm = ref('')
const filterType = ref<SchemaFilter>('all')
const expandedNodes = ref<string[]>([])
const cypherCategory = ref<CypherFilter>('all')

const schema = computed(() => buildGraphSchema(props.store.structure.value.objectTypes, props.store.structure.value.linkTypes))
const analytics = computed(() => analyzeGraphSchema(schema.value))
const cypherStatements = computed(() => buildCypherStatements(schema.value))
const exportScript = computed(() => buildSchemaExport(schema.value))

function openNode(label: string) {
  activeTab.value = 'schema'
  selectedNode.value = label
}

function toggleNode(label: string) {
  selectedNode.value = selectedNode.value === label ? null : label
}
</script>

<template>
  <USlideover
    :open="open"
    side="right"
    :ui="{ content: 'sm:max-w-4xl', body: 'p-0 sm:p-0 overflow-hidden flex flex-col' }"
    @update:open="(value: boolean) => emit('update:open', value)"
  >
    <template #title>
      <span :class="$style.title">
        图数据库视图
        <UBadge label="Neo4j" color="neutral" variant="subtle" size="sm" />
      </span>
    </template>

    <template #body>
      <div :class="$style.layout">
        <UTabs
          :model-value="activeTab"
          :items="TAB_ITEMS"
          :content="false"
          size="sm"
          variant="link"
          :class="$style.tabs"
          @update:model-value="(value) => (activeTab = value as TabType)"
        />

        <div :class="$style.scroll">
          <OverviewTab v-if="activeTab === 'overview'" :schema="schema" :analytics="analytics" @open-node="openNode" />
          <VisualTab v-else-if="activeTab === 'visual'" :schema="schema" :selected="selectedNode" @select="toggleNode" />
          <SchemaTab
            v-else-if="activeTab === 'schema'"
            v-model:search="searchTerm"
            v-model:filter="filterType"
            v-model:expanded="expandedNodes"
            :schema="schema"
          />
          <CypherTab v-else-if="activeTab === 'cypher'" v-model:category="cypherCategory" :statements="cypherStatements" />
          <AnalyticsTab v-else-if="activeTab === 'analytics'" :schema="schema" :analytics="analytics" />
          <ExportTab v-else :script="exportScript" />
        </div>
      </div>
    </template>

    <template #footer>
      <div :class="$style.footer">
        <span :class="$style.footerItem"><span :class="[$style.dot, $style.dotSuccess]" />{{ analytics.totalNodes }} Nodes</span>
        <span :class="$style.footerItem"><span :class="[$style.dot, $style.dotInfo]" />{{ analytics.totalRelationships }} 关系</span>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
