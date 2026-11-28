<script setup lang="ts">
import type { AssociatedDataset } from '@/interfaces/ontology/model'

/** 关联数据集：只列名称和用途，数据资产湖不在 console 里，所以不做跳转。 */
defineOptions({ name: 'DatasetPopover' })

defineProps<{
  datasets: AssociatedDataset[]
}>()

const ROLE_LABEL: Record<string, string> = {
  object: '对象',
  source: '源端',
  target: '目标端',
  edge: '关系边',
}

const KIND_LABEL: Record<string, string> = {
  curated: '成品数据集',
  manual: '人工数据集',
}

function metaText(dataset: AssociatedDataset): string {
  const kind = dataset.kind ? KIND_LABEL[dataset.kind] ?? dataset.kind : '历史数据集'
  const roles = dataset.roles.map((role) => ROLE_LABEL[role] ?? role)
  return [kind, ...roles].join(' · ')
}
</script>

<template>
  <UPopover :content="{ align: 'start' }">
    <UButton
      :label="`关联 ${datasets.length} 个数据集`"
      icon="i-lucide-database"
      trailing-icon="i-lucide-chevron-down"
      color="neutral"
      variant="outline"
    />
    <template #content>
      <ul v-if="datasets.length" :class="$style.list">
        <li v-for="dataset in datasets" :key="dataset.id" :class="$style.item">
          <UTooltip :text="dataset.available ? '可用' : '待审核或不可用'">
            <span :class="$style.dot" :data-tone="dataset.available ? 'success' : 'warning'"></span>
          </UTooltip>
          <span class="sr-only">{{ dataset.available ? '可用' : '待审核或不可用' }}</span>
          <span :class="$style.text">
            <span :class="$style.name" :title="dataset.name">{{ dataset.name }}</span>
            <span :class="$style.meta">{{ metaText(dataset) }}</span>
          </span>
        </li>
      </ul>
      <p v-else :class="$style.empty">尚未关联数据集</p>
    </template>
  </UPopover>
</template>

<style module>
.list {
  display: flex;
  width: 320px;
  max-width: calc(100vw - 32px);
  max-height: 320px;
  flex-direction: column;
  margin: 0;
  padding: var(--space-xs) 0;
  overflow-y: auto;
  list-style: none;
}

.item {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
}

.item + .item {
  border-top: 1px solid var(--border);
}

.dot {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  margin-top: 6px;
  border-radius: var(--radius-pill);
  background: var(--status-success);
}

.dot[data-tone='warning'] {
  background: var(--status-warning);
}

.text {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.name {
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.empty {
  margin: 0;
  padding: var(--space-md);
  color: var(--text-dim);
  font-size: var(--fs-sm);
}
</style>
