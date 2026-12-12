<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import * as datasetsApi from '@/http/data-integration/datasets'
import type { ManualDatasetPreview, SelectablePipelineColumn } from '@/interfaces/data-integration/model'
import { toCellText } from '../../../../structured/field-contract'
import { totalPages } from '../../history-model'
import { PREVIEW_PAGE_SIZE } from './form-model'

/**
 * 成品数据集分页预览（新建任务第 2 步）：先收起，只有当前版本已审核通过才能点开；
 * 点开后按页取 GET /datasets/{id}/preview?offset=&limit=10，失败或空页都显示「该页没有数据」。
 * 切换成品集时父组件按 ID 重新挂载，面板回到收起状态。
 */
defineOptions({ name: 'TaskCuratedPreview' })

const props = defineProps<{
  datasetId: number
  totalRows: number
  contractColumns: readonly SelectablePipelineColumn[]
  reviewStatus: string
}>()

const open = ref(false)
const data = ref<ManualDatasetPreview | null>(null)
const loading = ref(false)
const page = ref(1)
let requestId = 0

const previewable = computed(() => props.reviewStatus === 'approved')
const total = computed(() => data.value?.total_rows ?? props.totalRows)
const pages = computed(() => totalPages(total.value, PREVIEW_PAGE_SIZE))
const columns = computed(() => data.value?.columns ?? [])

function columnMeta(name: string): SelectablePipelineColumn | undefined {
  return props.contractColumns.find((column) => column.name === name)
}

async function load() {
  const current = ++requestId
  loading.value = true
  try {
    const result = await datasetsApi.previewManualDataset(props.datasetId, { offset: (page.value - 1) * PREVIEW_PAGE_SIZE, limit: PREVIEW_PAGE_SIZE })
    if (current === requestId) data.value = result
  } catch {
    if (current === requestId) data.value = null
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch([open, page], () => {
  if (open.value) void load()
})

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <UButton
    v-if="!open"
    label="查看实际数据（分页预览）"
    icon="i-lucide-table-2"
    color="success"
    variant="ghost"
    block
    :disabled="!previewable"
    :title="previewable ? undefined : '当前版本未通过审核'"
    :class="$style.openButton"
    @click="open = true"
  />

  <div v-else :class="$style.preview">
    <div :class="$style.scroll">
      <p v-if="loading" :class="$style.state" role="status">
        <UIcon name="i-lucide-loader-circle" class="animate-spin" />
        加载数据...
      </p>
      <p v-else-if="!data || !data.rows.length" :class="$style.state">该页没有数据</p>
      <table v-else :class="$style.table">
        <thead>
          <tr>
            <th :class="$style.index">#</th>
            <th v-for="column in columns" :key="column">
              <span :class="$style.fieldName">{{ columnMeta(column)?.field_name || column }}</span>
              <span :class="$style.fieldKey">
                {{ column }}
                <span v-if="columnMeta(column)?.is_primary_key" :class="$style.tag" data-tone="success">主键</span>
                <span v-if="columnMeta(column) && !columnMeta(column)?.nullable" :class="$style.tag" data-tone="warning">非空</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rowIndex) in data.rows" :key="rowIndex">
            <td :class="$style.index">{{ (page - 1) * PREVIEW_PAGE_SIZE + rowIndex + 1 }}</td>
            <td v-for="column in columns" :key="column" :title="toCellText(row[column])">{{ toCellText(row[column]) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div :class="$style.foot">
      <span>共 {{ total.toLocaleString() }} 行 · 第 {{ page }}/{{ pages }} 页</span>
      <div :class="$style.pager">
        <UButton icon="i-lucide-chevron-left" color="neutral" variant="ghost" size="xs" square aria-label="上一页" :disabled="page <= 1 || loading" @click="page = Math.max(1, page - 1)" />
        <UButton icon="i-lucide-chevron-right" color="neutral" variant="ghost" size="xs" square aria-label="下一页" :disabled="page >= pages || loading" @click="page = Math.min(pages, page + 1)" />
      </div>
    </div>
  </div>
</template>

<style module>
.openButton {
  justify-content: center;
  border-radius: 0;
}

.preview {
  background: var(--bg-panel);
}

.scroll {
  max-height: 256px;
  overflow: auto;
}

.state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  padding: 40px 12px;
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.table th {
  position: sticky;
  z-index: 1;
  top: 0;
  min-width: 112px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.table td {
  max-width: 220px;
  overflow: hidden;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table tbody tr:hover td {
  background: var(--bg-surface);
}

.table .index {
  min-width: 0;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.fieldName {
  display: block;
  color: var(--text-primary);
}

.fieldKey {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  color: var(--text-dim);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  font-weight: 400;
}

.tag {
  padding: 0 4px;
  border-radius: var(--radius-sm);
  font-family: var(--font-sans);
}

.tag[data-tone='success'] {
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
  color: var(--status-success);
}

.tag[data-tone='warning'] {
  background: color-mix(in srgb, var(--status-warning) 12%, transparent);
  color: var(--status-warning);
}

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 12px;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.pager {
  display: flex;
  align-items: center;
  gap: 2px;
}
</style>
