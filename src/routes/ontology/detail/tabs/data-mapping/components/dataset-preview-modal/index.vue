<script setup lang="ts">
import { computed, h, ref, useCssModule, watch } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import {
  REVIEW_COLOR,
  REVIEW_LABEL,
  formatCount,
  isReviewIssue,
  previewColumns,
  type MappingDataset,
} from '../../mapping-model'

defineOptions({ name: 'OntologyDatasetPreviewModal' })

const props = defineProps<{
  dataset: MappingDataset
}>()

const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()

const PAGE_SIZES = [10, 20, 50]
const pageSizeItems = PAGE_SIZES.map((size) => ({ label: String(size), value: size }))
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const error = ref('')
const columns = ref<string[]>([])
const rows = ref<Record<string, unknown>[]>([])
const totalRows = ref(props.dataset.rows ?? 0)

const offset = computed(() => (page.value - 1) * pageSize.value)
const totalPages = computed(() => Math.max(1, Math.ceil(totalRows.value / pageSize.value)))
const rangeText = computed(() => {
  const total = formatCount(totalRows.value)
  if (!rows.value.length) return `0 / ${total} 行`
  const end = Math.min(offset.value + rows.value.length, totalRows.value)
  return `${offset.value + 1}–${end} / ${total} 行`
})

function onPageSize(value: number) {
  pageSize.value = value
  page.value = 1
}

/** 表头第一行取显示名，和列名不同时第二行写原列名。 */
function columnHeader(name: string) {
  const column = props.dataset.columns.find((item) => item.name === name)
  const label = column?.displayName || name
  return h('span', { class: styles.colHead, title: name }, [
    h('span', label),
    label !== name ? h('small', { class: ['mono', styles.colName] }, name) : null,
  ])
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
    columns.value = previewColumns(result.columns, props.dataset)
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
  ...columns.value.map((name): TableColumn<Record<string, unknown>> => ({
    id: `col-${name}`,
    header: () => columnHeader(name),
    enableSorting: false,
    cell: ({ row }) => {
      const value = displayValue(row.original[name])
      return h('span', { title: value }, value)
    },
    meta: { class: { th: 'max-w-[280px]', td: 'max-w-[280px] truncate' } },
  })),
])
</script>

<template>
  <UModal
    :open="true"
    :title="dataset.name"
    :description="`${dataset.sourceLabel} · 分页数据预览`"
    :ui="{ content: 'w-[calc(100vw-2rem)] max-w-[56rem]', wrapper: $style.wrapper, body: 'max-h-[64vh] overflow-auto' }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #title>
      <span :class="$style.headIcon" :data-source="dataset.source" aria-hidden="true">
        <UIcon name="i-lucide-table-2" />
      </span>
      <span :class="$style.title">
        <span :class="$style.titleText">{{ dataset.name }}</span>
        <UBadge :label="`${formatCount(totalRows)} 行`" color="neutral" variant="soft" size="xs" />
        <UBadge
          v-if="isReviewIssue(dataset.review)"
          :label="REVIEW_LABEL[dataset.review]"
          :color="REVIEW_COLOR[dataset.review]"
          variant="soft"
          size="xs"
        />
      </span>
    </template>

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

      <p v-else-if="!columns.length || !rows.length" :class="$style.none">当前数据集暂无可预览数据</p>

      <UTable
        v-else
        :data="rows"
        :columns="tableColumns"
        :class="$style.table"
        :ui="{ td: 'py-2' }"
      />
    </template>

    <template #footer>
      <div :class="$style.footer">
        <span :class="$style.pageSizeLabel">
          每页
          <USelect
            :model-value="pageSize"
            :items="pageSizeItems"
            aria-label="数据预览每页显示条数"
            :class="$style.pageSize"
            @update:model-value="onPageSize"
          />
          行
        </span>
        <span :class="$style.range">{{ rangeText }}</span>
        <div :class="$style.pager">
          <UButton
            icon="i-lucide-chevron-left"
            color="neutral"
            variant="outline"
            square
            aria-label="上一页"
            :disabled="page <= 1 || loading"
            @click="page = Math.max(1, page - 1)"
          />
          <span :class="$style.pageText">第 {{ page }} / {{ totalPages }} 页</span>
          <UButton
            icon="i-lucide-chevron-right"
            color="neutral"
            variant="outline"
            square
            aria-label="下一页"
            :disabled="page >= totalPages || loading"
            @click="page = Math.min(totalPages, page + 1)"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
