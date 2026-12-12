<script setup lang="ts">
import type { ImpactView } from '../../task-model'

/** 最近一次执行对资产湖的影响：执行失败徽章 /「无变化」/ +新增、改 更新、−删除（减号是 U+2212）。 */
defineOptions({ name: 'TaskImpactCell' })

defineProps<{
  view: ImpactView
}>()
</script>

<template>
  <UBadge v-if="view.kind === 'failed'" label="执行失败" color="error" variant="soft" size="xs" />
  <span v-else-if="view.kind === 'unchanged'" :class="$style.unchanged">无变化</span>
  <span v-else :class="$style.impact">
    <span v-if="view.added > 0" :class="$style.chip" data-tone="success">+{{ view.added }}</span>
    <span v-if="view.updated > 0" :class="$style.chip" data-tone="warning">改 {{ view.updated }}</span>
    <span v-if="view.deleted > 0" :class="$style.chip" data-tone="error">−{{ view.deleted }}</span>
  </span>
</template>

<style module>
.unchanged {
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.impact {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.chip {
  padding: 1px 6px;
  border-radius: var(--radius-sm);
}

.chip[data-tone='success'] {
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
  color: var(--status-success);
}

.chip[data-tone='warning'] {
  background: color-mix(in srgb, var(--status-warning) 12%, transparent);
  color: var(--status-warning);
}

.chip[data-tone='error'] {
  background: color-mix(in srgb, var(--status-error) 12%, transparent);
  color: var(--status-error);
}
</style>
