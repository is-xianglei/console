<script setup lang="ts">
import { computed } from 'vue'
import type { ReviewDelta } from '@/interfaces/data-integration/model'
import { changeTotal, deltaVersionText, truncatedNotice, type SchemaMap } from '../../review-model'
import ReviewGrid from '../review-grid/index.vue'
import UpdatedGrid from '../updated-grid/index.vue'

/**
 * 审核影响：相对上一已批准版本的新增 / 更新 / 删除（含已保存的人工修正）。
 * 分区顺序 更新 → 新增 → 删除，计数为 0 的分区不显示；样本由后端截断，这里不分页。
 */
defineOptions({ name: 'ReviewChangesView' })

const props = defineProps<{
  delta: ReviewDelta | null
  previousNo: number | null
  currentNo: number | null
  pkCols: readonly string[]
  schema: SchemaMap
}>()

const noChange = computed(() => (props.delta ? changeTotal(props.delta) === 0 : false))
</script>

<template>
  <p v-if="!delta" :class="$style.state">暂无版本数据</p>
  <div v-else :class="$style.view">
    <div :class="$style.summary">
      <span :class="$style.version">{{ deltaVersionText(previousNo, currentNo) }}</span>
      <UBadge v-if="pkCols.length" :label="`按主键 ${pkCols.join('、')} 识别同一行`" icon="i-lucide-key-round" color="neutral" variant="soft" size="xs" />
      <UBadge v-else label="无主键 · 按整行比较，不单独识别更新" icon="i-lucide-info" color="info" variant="soft" size="xs" />
      <span :class="$style.count" data-tone="success"><UIcon name="i-lucide-plus" />新增 {{ delta.added_count }}</span>
      <span :class="$style.count" data-tone="warning"><UIcon name="i-lucide-pencil" />更新 {{ delta.updated_count }}</span>
      <span :class="$style.count" data-tone="error"><UIcon name="i-lucide-minus" />删除 {{ delta.deleted_count }}</span>
      <span :class="$style.count">未变 {{ delta.unchanged_count }}</span>
      <span v-if="delta.sample_truncated" :class="$style.count">（每类仅展示部分样本）</span>
    </div>

    <p v-if="noChange" :class="$style.state">与上一已批准版本相比没有数据变化。</p>

    <section v-if="delta.updated_count > 0" :class="$style.section">
      <h4 :class="$style.sectionTitle" data-tone="warning"><UIcon name="i-lucide-pencil" />更新的行（{{ delta.updated_count }}）</h4>
      <UpdatedGrid :updates="delta.updated_sample" :pk-cols="pkCols" :schema="schema" />
    </section>

    <section v-if="delta.added_count > 0" :class="$style.section">
      <h4 :class="$style.sectionTitle" data-tone="success"><UIcon name="i-lucide-plus" />新增的行（{{ delta.added_count }}）</h4>
      <ReviewGrid :rows="delta.added_sample" highlight="add" :pk-cols="pkCols" :schema="schema" />
    </section>

    <section v-if="delta.deleted_count > 0" :class="$style.section">
      <h4 :class="$style.sectionTitle" data-tone="error"><UIcon name="i-lucide-minus" />删除的行（{{ delta.deleted_count }}）</h4>
      <ReviewGrid :rows="delta.deleted_sample" highlight="del" :pk-cols="pkCols" :schema="schema" />
    </section>

    <UAlert
      v-if="delta.sample_truncated"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :description="truncatedNotice(delta)"
    />
  </div>
</template>

<style module>
.view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px 20px;
}

.state {
  margin: 0;
  padding: 24px;
  color: var(--text-dim);
  font-size: var(--fs-sm);
  text-align: center;
}

.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: var(--fs-xs);
}

.version {
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}

.count :global(svg) {
  width: 12px;
  height: 12px;
}

.count[data-tone='success'],
.sectionTitle[data-tone='success'] { color: var(--status-success); }
.count[data-tone='warning'],
.sectionTitle[data-tone='warning'] { color: var(--status-warning); }
.count[data-tone='error'],
.sectionTitle[data-tone='error'] { color: var(--status-error); }

.section {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
}

.sectionTitle {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  font-size: var(--fs-xs);
  font-weight: 500;
}

.sectionTitle :global(svg) {
  width: 12px;
  height: 12px;
}
</style>
