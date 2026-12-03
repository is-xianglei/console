<script setup lang="ts">
import { ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { AssociatedDataset } from '@/interfaces/ontology/model'

/** 关联数据集：标题栏 + 逐个数据集，可用性用图标底色区分；可用的数据集能跳到数据资产湖对应标签查看。 */
defineOptions({ name: 'DatasetPopover' })

defineProps<{
  datasets: AssociatedDataset[]
}>()

// 照参考的类型名；console 的人工数据集是 manual，补上「人工数据集」
const KIND_LABEL: Record<string, string> = {
  curated: '成品数据集',
  manual: '人工数据集',
  structured: '结构化数据集',
  semi: '半结构化数据集',
  unstructured: '非结构化数据集',
}

function kindText(dataset: AssociatedDataset): string {
  return dataset.kind ? KIND_LABEL[dataset.kind] ?? dataset.kind : '历史数据集'
}

const open = ref(false)

/** 成品数据集落在成品标签，其余落在人工标签，并带上 dataset 深链。 */
function lakeLink(dataset: AssociatedDataset): RouteLocationRaw {
  return { name: 'data-structured', query: { tab: dataset.kind === 'curated' ? 'curated' : 'raw', dataset: String(dataset.id) } }
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start' }">
    <UButton
      :label="`关联 ${datasets.length} 个数据集`"
      icon="i-lucide-database"
      color="neutral"
      variant="outline"
    />
    <template #content>
      <div :class="$style.panel">
        <div :class="$style.head">
          <span :class="$style.title">关联数据集</span>
          <span :class="$style.total">{{ datasets.length }} 个</span>
        </div>
        <ul v-if="datasets.length" :class="$style.list">
          <li v-for="dataset in datasets" :key="dataset.id" :class="$style.item">
            <span :class="$style.icon" :data-tone="dataset.available ? 'primary' : 'warning'">
              <UIcon name="i-lucide-database" />
            </span>
            <span class="sr-only">{{ dataset.available ? '可用' : '待审核或不可用' }}</span>
            <span :class="$style.text">
              <span :class="$style.name" :title="dataset.name">{{ dataset.name }}</span>
              <span :class="$style.meta">
                <span>{{ kindText(dataset) }}</span>
                <span v-for="role in dataset.roles" :key="role" :class="$style.role">{{ role }}</span>
              </span>
            </span>
            <UTooltip v-if="dataset.available" :text="`在数据资产湖中查看“${dataset.name}”`">
              <UButton
                :to="lakeLink(dataset)"
                icon="i-lucide-arrow-up-right"
                color="neutral"
                variant="outline"
                square
                :class="$style.open"
                :aria-label="`在数据资产湖中查看${dataset.name}`"
                @click="open = false"
              />
            </UTooltip>
          </li>
        </ul>
        <div v-else :class="$style.empty">
          <UIcon name="i-lucide-database" :class="$style.emptyIcon" />
          <span>尚未关联数据集</span>
        </div>
      </div>
    </template>
  </UPopover>
</template>

<style module>
.panel {
  display: flex;
  width: 340px;
  max-width: calc(100vw - 32px);
  flex-direction: column;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  border-bottom: 1px solid var(--border);
}

.title {
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.total {
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: var(--ui-bg-accented);
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  line-height: 18px;
}

.list {
  display: flex;
  max-height: 288px;
  flex-direction: column;
  margin: 0;
  padding: 0;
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

/* 可用：品牌色底；待审核或不可用：警告色底 */
.icon {
  display: inline-flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--tone) 14%, transparent);
  color: var(--tone);
  font-size: 16px;
}

.icon[data-tone='primary'] {
  --tone: var(--ui-primary);
}

.icon[data-tone='warning'] {
  --tone: var(--status-warning);
}

.text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}

.open {
  flex-shrink: 0;
}

.name {
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.role {
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: var(--ui-bg-accented);
  color: var(--text-muted);
  line-height: 18px;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xl) var(--space-md);
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.emptyIcon {
  width: 22px;
  height: 22px;
  color: var(--text-dim);
}
</style>
