<script setup lang="ts">
import { computed, h, ref, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { ResourcePagination } from '@/components'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import {
  formatCount,
  type MappingDataset,
} from '../../mapping-model'

defineOptions({ name: 'OntologyDatasetPreviewModal' })

const props = defineProps<{
  dataset: MappingDataset
}>()

const emit = defineEmits<{ close: [] }>()

const PAGE_SIZES = [10, 20, 50]
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const error = ref('')
const columns = ref<string[]>([])
const rows = ref<Record<string, unknown>[]>([])
const totalRows = ref(props.dataset.rows ?? 0)

const offset = computed(() => (page.value - 1) * pageSize.value)

/** 数据集内可能同时有中文显示名与列名，表头取显示名，悬浮给出列名。 */
function columnLabel(name: string): string {
  const column = props.dataset.columns.find((item) => item.name === name)
  return column?.displayName || name
}

function displayValue(value: unknown): string {
  if (value == null || value === '') return '—'
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

function previewErrorMessage(value: unknown): string {
  if (value instanceof ApiError) return value.message
  return value instanceof Error && value.message ? value.message : '数据预览加载失败，请稍后重试'
}

// 快速翻页时旧请求可能后到，用令牌丢弃
let token = 0
async function load() {
  const current = ++token
  loading.value = true
  error.value = ''
  try {
    const result = await datasetsApi.previewDataset(props.dataset.id, { limit: pageSize.value, offset: offset.value })
    if (current !== token) return
    columns.value = result.columns
    rows.value = result.rows
    totalRows.value = result.total_rows
  } catch (caught) {
    if (current !== token) return
    columns.value = []
    rows.value = []
    error.value = previewErrorMessage(caught)
  } finally {
    if (current === token) loading.value = false
  }
}

watch([page, pageSize], load, { immediate: true })

const tableColumns = computed<TableColumn<Record<string, unknown>>[]>(() => [
  {
    id: 'index',
    header: '#',
    enableSorting: false,
    meta: { class: { th: 'w-12', td: 'w-12' } },
    cell: ({ row }) => h('span', { class: 'mono' }, String(offset.value + row.index + 1)),
  },
  ...columns.value.map((name) => ({
    id: `col-${name}`,
    header: columnLabel(name),
    enableSorting: false,
    accessorFn: (row: Record<string, unknown>) => displayValue(row[name]),
    meta: { class: { td: 'whitespace-nowrap' } },
  })),
])
</script>

<template>
  <UModal
    :open="true"
    :title="dataset.name"
    :description="`${dataset.sourceLabel} · ${formatCount(totalRows)} 行`"
    :ui="{ content: 'w-[calc(100vw-2rem)] max-w-[56rem]', body: 'max-h-[64vh] overflow-auto' }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <div v-if="loading" :class="$style.skeletons" aria-busy="true">
        <USkeleton v-for="n in 6" :key="n" :class="$style.skeletonRow" />
        <span class="sr-only">正在读取数据…</span>
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="error"
        :actions="[{ label: '重新加载', color: 'neutral', variant: 'outline', onClick: load }]"
      />

      <p v-else-if="!rows.length" :class="$style.none">当前数据集暂无可预览数据</p>

      <UTable
        v-else
        :data="rows"
        :columns="tableColumns"
        :class="$style.table"
        :ui="{ td: 'py-2' }"
      />
    </template>

    <template #footer>
      <ResourcePagination
        :shown="rows.length"
        :total="totalRows"
        :page="page"
        :items-per-page="pageSize"
        :page-sizes="PAGE_SIZES"
        @update:page="(value: number) => { page = value }"
        @update:items-per-page="(value: number) => { pageSize = value }"
      />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
