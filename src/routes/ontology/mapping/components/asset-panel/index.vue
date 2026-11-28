<script setup lang="ts">
import { computed, ref } from 'vue'
import type { MappingDataset } from '../../mapping-model'
import { typeLabel } from '../../mapping-types'

defineOptions({ name: 'MappingAssetPanel' })

const props = defineProps<{
  datasets: MappingDataset[]
  /** 已在画布上的数据集 id。 */
  onCanvas: ReadonlySet<string>
  autoApply: ReadonlySet<string>
  editable: boolean
  previewId: string | null
}>()

const emit = defineEmits<{
  add: [datasetId: string]
  preview: [datasetId: string]
  autoApply: [datasetId: string, enabled: boolean]
}>()

const search = defineModel<string>('search', { default: '' })

const expanded = ref(new Set<string>())

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return props.datasets
  return props.datasets.filter((dataset) =>
    dataset.name.toLowerCase().includes(keyword)
    || dataset.columns.some((column) => column.name.toLowerCase().includes(keyword) || column.display_name.toLowerCase().includes(keyword)))
})

const STATUS = {
  approved: { text: '已审核通过', icon: 'icon-circle-check', tone: 'success' },
  pending_review: { text: '最新版本待审核', icon: 'icon-clock', tone: 'warning' },
  rejected: { text: '最新版本已驳回', icon: 'icon-circle-x', tone: 'error' },
  manual: { text: '人工数据集，无需审核', icon: 'icon-pencil-line', tone: 'muted' },
} as const

function statusOf(dataset: MappingDataset) {
  return STATUS[dataset.reviewStatus ?? 'manual']
}

/** 画布节点 id 带 dataset: 前缀，面板里按数据集 id 查找。 */
function isOnCanvas(datasetId: string): boolean {
  return props.onCanvas.has(`dataset:${datasetId}`)
}

function toggle(datasetId: string) {
  const next = new Set(expanded.value)
  if (next.has(datasetId)) next.delete(datasetId)
  else next.add(datasetId)
  expanded.value = next
}

function columnLabel(column: MappingDataset['columns'][number]): string {
  return column.display_name && column.display_name !== column.name ? `${column.display_name}（${column.name}）` : column.name
}
</script>

<template>
  <aside :class="$style.panel" aria-labelledby="mapping-asset-title">
    <header :class="$style.head">
      <h2 id="mapping-asset-title" :class="$style.title">数据资产</h2>
      <span :class="$style.count">{{ datasets.length }}</span>
    </header>
    <div :class="$style.search">
      <UInput v-model="search" icon="i-lucide-search" placeholder="搜索数据集或字段" size="sm" class="w-full" aria-label="搜索数据集或字段" />
    </div>

    <ul v-if="filtered.length" :class="$style.list">
      <li v-for="dataset in filtered" :key="dataset.id" :class="$style.item">
        <div :class="$style.row">
          <UButton
            :icon="expanded.has(dataset.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
            size="xs"
            color="neutral"
            variant="ghost"
            square
            :aria-label="expanded.has(dataset.id) ? `收起「${dataset.name}」字段` : `展开「${dataset.name}」字段`"
            :aria-expanded="expanded.has(dataset.id)"
            @click="toggle(dataset.id)"
          />
          <button type="button" :class="$style.name" :title="dataset.name" @click="toggle(dataset.id)">{{ dataset.name }}</button>
          <UTooltip :text="statusOf(dataset).text">
            <span :class="[$style.status, $style[statusOf(dataset).tone]]">
              <i :class="['icon', statusOf(dataset).icon]" aria-hidden="true"></i>
              <span class="sr-only">{{ statusOf(dataset).text }}</span>
            </span>
          </UTooltip>
          <UTooltip :text="previewId === dataset.id ? '收起预览' : '预览数据'">
            <UButton
              icon="i-lucide-eye"
              size="xs"
              square
              :color="previewId === dataset.id ? 'primary' : 'neutral'"
              :variant="previewId === dataset.id ? 'soft' : 'ghost'"
              :aria-label="`预览「${dataset.name}」`"
              :aria-pressed="previewId === dataset.id"
              @click="emit('preview', dataset.id)"
            />
          </UTooltip>
          <UTooltip :text="isOnCanvas(dataset.id) ? '已在画布上' : '加到画布'" :disabled="!editable">
            <UButton
              :icon="isOnCanvas(dataset.id) ? 'i-lucide-check' : 'i-lucide-plus'"
              size="xs"
              color="neutral"
              variant="ghost"
              square
              :disabled="!editable || isOnCanvas(dataset.id)"
              :aria-label="isOnCanvas(dataset.id) ? `「${dataset.name}」已在画布上` : `把「${dataset.name}」加到画布`"
              @click="emit('add', dataset.id)"
            />
          </UTooltip>
        </div>

        <UCheckbox
          v-if="isOnCanvas(dataset.id)"
          :model-value="autoApply.has(dataset.id)"
          :disabled="!editable"
          :label="dataset.source === 'curated' ? '审核通过后自动灌入' : '新版本自动灌入'"
          size="sm"
          :class="$style.policy"
          @update:model-value="(value) => emit('autoApply', dataset.id, value === true)"
        />

        <ul v-if="expanded.has(dataset.id)" :class="$style.columns">
          <li v-for="column in dataset.columns" :key="column.name" :class="$style.column" :title="columnLabel(column)">
            <i v-if="dataset.primaryKeyColumns.includes(column.name)" :class="['icon', 'icon-key-round', $style.key]" aria-label="主键"></i>
            <span v-else :class="$style.keySpacer" aria-hidden="true"></span>
            <span :class="$style.columnName">{{ columnLabel(column) }}</span>
            <span :class="$style.type">{{ typeLabel(column.type) }}</span>
          </li>
          <li v-if="!dataset.columns.length" :class="$style.columnEmpty">没有识别到字段</li>
        </ul>
      </li>
    </ul>
    <p v-else :class="$style.empty">{{ search ? '没有匹配的数据集' : '没有可用的数据集' }}</p>
  </aside>
</template>

<style module src="./index.module.css"></style>
