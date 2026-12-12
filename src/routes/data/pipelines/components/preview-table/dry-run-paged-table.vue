<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { DryRunRowsPage } from '@/interfaces/data-integration/model'
import { errorText } from '../../../structured/field-contract'
import { fileCellKey, fileRefCells } from '../../file-asset-model'
import { displayCellValue, isNullCell } from '../../preview-model'
import FileRefActions from '../file-ref-actions/index.vue'

/**
 * 试运行暂存的全量分页浏览（GET /pipelines/{id}/dry-run/{dry_run_id}/rows，每页 50 行），不重新执行流水线。
 * 多于 1 个产物时可切换产物，切换后回到第 1 页。含文件引用（file_ref）的单元格渲染紧凑附件卡，每格最多 4 个（参考没有，这里补上）。
 */
defineOptions({ name: 'DryRunPagedTable' })

const props = withDefaults(defineProps<{
  pipelineId: number
  dryRunId: string
  outputCount: number
  title?: string
  /** 有值时显示「收起」。 */
  collapsible?: boolean
}>(), {
  title: '全量数据浏览',
  collapsible: false,
})

const emit = defineEmits<{
  collapse: []
}>()

const PAGE_SIZE = 50

const outputIndex = ref(0)
const page = ref(1)
const data = ref<DryRunRowsPage | null>(null)
const loading = ref(false)
const error = ref('')
let requestId = 0

const total = computed(() => data.value?.total ?? 0)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const columns = computed(() => data.value?.columns ?? [])
const outputItems = computed(() => Array.from({ length: props.outputCount }, (_, index) => ({ label: `产物 ${index + 1}`, value: index })))
const tableWidth = computed(() => `${52 + columns.value.length * 168}px`)
const fileCells = computed(() => fileRefCells(data.value?.rows ?? [], columns.value))

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const result = await pipelinesApi.getDryRunRows(props.pipelineId, props.dryRunId, { output_index: outputIndex.value, page: page.value, page_size: PAGE_SIZE })
    if (current === requestId) data.value = result
  } catch (caught) {
    if (current === requestId) error.value = errorText(caught, '加载失败')
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch([() => props.pipelineId, () => props.dryRunId, outputIndex, page], () => { void load() }, { immediate: true })

function changeOutput(value: number) {
  outputIndex.value = value
  page.value = 1
}
</script>

<template>
  <section :class="$style.box">
    <header :class="$style.head">
      <UIcon name="i-lucide-table-2" :class="$style.headIcon" />
      <h4 :class="$style.title">{{ title }}</h4>
      <div :class="$style.headActions">
        <USelect
          v-if="outputCount > 1"
          :model-value="outputIndex"
          :items="outputItems"
          size="xs"
          aria-label="选择产物"
          :class="$style.outputSelect"
          @update:model-value="changeOutput"
        />
        <UButton v-if="collapsible" label="收起" color="primary" variant="link" size="xs" @click="emit('collapse')" />
      </div>
    </header>

    <div :class="$style.scroll">
      <p v-if="loading" :class="$style.state">
        <UIcon name="i-lucide-loader-circle" class="animate-spin" />
        加载数据…
      </p>
      <p v-else-if="error" :class="$style.state" data-tone="error">{{ error }}</p>
      <p v-else-if="!data || !data.rows.length" :class="$style.state">该页没有数据</p>
      <table v-else :class="$style.table" :style="{ minWidth: tableWidth }">
        <colgroup>
          <col :class="$style.indexCol">
          <col v-for="column in columns" :key="column" :class="$style.dataCol">
        </colgroup>
        <thead>
          <tr>
            <th>#</th>
            <th v-for="column in columns" :key="column" :title="column">{{ column }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rowIndex) in data.rows" :key="rowIndex">
            <td :class="$style.index">{{ (page - 1) * PAGE_SIZE + rowIndex + 1 }}</td>
            <td v-for="column in columns" :key="column" :title="fileCells.has(fileCellKey(rowIndex, column)) ? undefined : displayCellValue(row[column])">
              <div v-if="fileCells.has(fileCellKey(rowIndex, column))" :class="$style.fileRefs">
                <FileRefActions v-for="file in fileCells.get(fileCellKey(rowIndex, column))" :key="file.id" :file="file" compact />
              </div>
              <span v-else-if="isNullCell(row[column])" :class="$style.null">null</span>
              <template v-else>{{ displayCellValue(row[column]) }}</template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer :class="$style.foot">
      <span>共 {{ total.toLocaleString('zh-CN') }} 行 · 第 {{ page }}/{{ totalPages }} 页</span>
      <div :class="$style.pager">
        <UButton icon="i-lucide-chevron-left" color="neutral" variant="ghost" size="xs" square aria-label="上一页" :disabled="page <= 1 || loading" @click="page = Math.max(1, page - 1)" />
        <UButton icon="i-lucide-chevron-right" color="neutral" variant="ghost" size="xs" square aria-label="下一页" :disabled="page >= totalPages || loading" @click="page = Math.min(totalPages, page + 1)" />
      </div>
    </footer>
  </section>
</template>

<style module src="./preview-table.module.css"></style>
