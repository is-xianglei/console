<script setup lang="ts">
import { computed, h } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { DatasetPreview, DatasetSchemaColumn } from '@/interfaces/ontology/model'

defineOptions({ name: 'MappingPreviewPanel' })

const props = defineProps<{
  datasetName: string
  /** 列显示名（来自 schema），预览只带列名。 */
  columns: DatasetSchemaColumn[]
  preview: DatasetPreview | null
  loading: boolean
  error: string | null
}>()

const emit = defineEmits<{ close: []; retry: [] }>()

type Row = Record<string, unknown>

/** 同参考：返回了列才算有可预览的数据，空列按「暂无可预览数据」处理。 */
const hasData = computed(() => Boolean(props.preview?.columns.length))

/** 同参考：表头「显示名（列名）」，显示名和列名相同或缺失时只写列名；悬停看列名。 */
function headerLabel(name: string): string {
  const displayName = props.columns.find((column) => column.name === name)?.display_name?.trim()
  return displayName && displayName !== name ? `${displayName}（${name}）` : name
}

const tableColumns = computed<TableColumn<Row>[]>(() =>
  (props.preview?.columns ?? []).map((name) => ({
    accessorKey: name,
    header: () => h('span', { title: name }, headerLabel(name)),
    meta: { class: { th: 'whitespace-nowrap', td: 'max-w-56 truncate' } },
  })))

function cell(row: Row, column: string): string {
  const value = row[column]
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}
</script>

<template>
  <section :class="$style.panel" aria-labelledby="mapping-preview-title">
    <header :class="$style.head">
      <i :class="['icon', 'icon-eye', $style.headIcon]" aria-hidden="true"></i>
      <h2 id="mapping-preview-title" :class="$style.title">{{ datasetName }}</h2>
      <span :class="$style.spacer"></span>
      <UButton icon="i-lucide-x" size="xs" color="neutral" variant="ghost" square aria-label="关闭数据预览" @click="emit('close')" />
    </header>

    <div :class="$style.body">
      <p v-if="loading" :class="$style.hint">正在读取数据…</p>
      <div v-else-if="error" :class="$style.hint">
        {{ error }}
        <UButton label="重试" size="xs" color="neutral" variant="outline" class="ml-2" @click="emit('retry')" />
      </div>
      <div v-else-if="preview && hasData" :class="$style.tableWrap">
        <UTable :data="preview.rows as Row[]" :columns="tableColumns" sticky="header" :ui="{ empty: 'p-0' }">
          <template v-for="column in preview.columns" #[`${column}-cell`]="{ row }" :key="column">
            <span :class="$style.cell" :title="cell(row.original as Row, column)">{{ cell(row.original as Row, column) }}</span>
          </template>
        </UTable>
        <p :class="$style.meta">显示 {{ preview.rows.length }} 行 · 共 {{ preview.total_rows.toLocaleString() }} 行</p>
      </div>
      <p v-else :class="$style.hint">当前数据集暂无可预览数据</p>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
