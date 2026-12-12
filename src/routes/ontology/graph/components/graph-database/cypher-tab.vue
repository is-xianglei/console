<script setup lang="ts">
import { computed } from 'vue'
import type { CypherFilter, CypherStatement } from '../../graph-database'
import { useCopy } from './use-copy'

defineOptions({ name: 'OntologyGraphDatabaseCypher' })

const props = defineProps<{ statements: CypherStatement[] }>()
const category = defineModel<CypherFilter>('category', { required: true })

const CATEGORY_ITEMS = [
  { label: '全部', value: 'all' },
  { label: 'Schema', value: 'schema' },
  { label: 'CRUD', value: 'crud' },
  { label: '查询', value: 'query' },
  { label: '高级', value: 'advanced' },
]

const CATEGORY_COLORS = { schema: 'primary', crud: 'success', query: 'info', advanced: 'warning' } as const

const { copied, copy } = useCopy()

const visible = computed(() => (category.value === 'all' ? props.statements : props.statements.filter((item) => item.category === category.value)))

function copyKey(statement: CypherStatement): string {
  return `cypher-${statement.title}`
}
</script>

<template>
  <div :class="$style.stack">
    <UTabs
      :model-value="category"
      :items="CATEGORY_ITEMS"
      :content="false"
      variant="pill"
      size="sm"
      aria-label="按分类筛选语句"
      @update:model-value="(value) => (category = value as CypherFilter)"
    />

    <section v-for="statement in visible" :key="statement.title" :class="$style.codeCard">
      <div :class="$style.codeHead">
        <UBadge :label="statement.category.toUpperCase()" :color="CATEGORY_COLORS[statement.category]" variant="subtle" size="sm" />
        <h4 :class="$style.codeTitle">{{ statement.title }}</h4>
        <UButton
          :icon="copied === copyKey(statement) ? 'i-lucide-check' : 'i-lucide-copy'"
          :aria-label="copied === copyKey(statement) ? '已复制' : `复制${statement.title}`"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="copy(statement.code, copyKey(statement))"
        />
      </div>
      <pre :class="$style.code"><code>{{ statement.code }}</code></pre>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
