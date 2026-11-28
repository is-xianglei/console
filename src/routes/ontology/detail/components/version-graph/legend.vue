<script setup lang="ts">
/** 版本演化图的图例：形状与画布上的节点一致（实心 / 空心 / 虚线圈）。 */
defineOptions({ name: 'OntologyVersionLegend' })

const ITEMS = [
  { key: 'current', label: '当前发布' },
  { key: 'draft', label: '草稿' },
  { key: 'trial', label: '试跑' },
  { key: 'release', label: '已归档' },
] as const
</script>

<template>
  <ul :class="$style.legend" aria-label="版本状态图例">
    <li v-for="item in ITEMS" :key="item.key">
      <i :class="$style.mark" :data-stage="item.key" aria-hidden="true"></i>{{ item.label }}
    </li>
  </ul>
</template>

<style module>
.legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px var(--space-md);
  margin: 0;
  padding: 0;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  list-style: none;
}

.legend li {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.mark {
  width: 9px;
  height: 9px;
  border: 1.5px solid var(--text-dim);
  border-radius: 50%;
  background: var(--bg-panel);
  box-sizing: border-box;
}

.mark[data-stage='current'] {
  border-color: var(--ui-primary);
  background: color-mix(in srgb, var(--ui-primary) 18%, var(--bg-panel));
}

.mark[data-stage='draft'] {
  border-style: dashed;
  border-color: var(--status-info);
}

.mark[data-stage='trial'] {
  border-color: var(--status-warning);
  background: color-mix(in srgb, var(--status-warning) 14%, var(--bg-panel));
}

.mark[data-stage='release'] {
  border-color: var(--text-dim);
  background: var(--text-dim);
}
</style>
