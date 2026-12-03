<script setup lang="ts">
import type { KpiCard } from './kpi-model'

/**
 * 数据集成的 KPI 卡（流水线概况、数据任务池共用）：2 列 → 3 列 → 4 / 5 列随宽度变化，卡片不可点击。
 * 设了色调的卡只有 active 才着色；着色且 pulse 时带角标脉冲。
 */
defineOptions({ name: 'DataKpiGrid' })

defineProps<{
  cards: readonly KpiCard[]
  /** 读屏用的整组名称。 */
  label: string
}>()
</script>

<template>
  <dl :class="$style.grid" :data-count="cards.length" :aria-label="label">
    <div
      v-for="card in cards"
      :key="card.key"
      :class="$style.card"
      :data-tone="card.active ? card.tone : 'neutral'"
    >
      <dt :class="$style.label">
        <UIcon :name="card.icon" :class="$style.icon" />
        <span>{{ card.label }}</span>
        <span v-if="card.pulse && card.active" :class="$style.pulse" aria-hidden="true" />
      </dt>
      <dd :class="$style.value">{{ card.value }}</dd>
      <dd v-if="card.note" :class="$style.note" :title="card.note">{{ card.note }}</dd>
    </div>
  </dl>
</template>

<style module>
/* 2 列 → 3 列 → 4 / 5 列，随宽度变化 */
.grid {
  display: grid;
  flex: none;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-sm);
  margin: 0;
}

.grid[data-count='4'] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.card {
  --kpi-tone: var(--text-primary);

  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  padding: 12px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.card[data-tone='success'] { --kpi-tone: var(--status-success); }
.card[data-tone='primary'] { --kpi-tone: var(--ui-primary); }
.card[data-tone='error'] { --kpi-tone: var(--status-error); }
.card[data-tone='info'] { --kpi-tone: var(--status-info); }

.card dd {
  margin: 0;
}

.label {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.icon {
  width: 13px;
  height: 13px;
  flex: none;
}

.card:not([data-tone='neutral']) .icon {
  color: var(--kpi-tone);
}

/* 异常类卡片的角标脉冲 */
.pulse {
  width: 6px;
  height: 6px;
  margin-left: auto;
  border-radius: var(--radius-pill);
  background: var(--status-error);
  animation: kpi-pulse 1.6s var(--ease-in-out) infinite;
}

@keyframes kpi-pulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--status-error) 55%, transparent); }
  50% { box-shadow: 0 0 0 5px transparent; }
}

@media (prefers-reduced-motion: reduce) {
  .pulse { animation: none; }
}

.value {
  color: var(--kpi-tone);
  font-size: var(--fs-xl);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 1.3;
}

.note {
  overflow: hidden;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1279px) {
  .grid,
  .grid[data-count='4'] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@media (max-width: 639px) {
  .grid,
  .grid[data-count='4'] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
