<script setup lang="ts">
import { computed } from 'vue'
import { EVOLUTION_LEGEND, VERSION_STAGES, VERSION_STAGE_LABEL } from '../version-tree'
import type { VersionGraphScheme } from './graph-model'

/** 版本演化图的图例：形状与画布上的节点一致。总览是草稿 / 试跑 / 发布三档，历史版本弹窗是五档。 */
defineOptions({ name: 'OntologyVersionLegend' })

const props = withDefaults(defineProps<{ scheme?: VersionGraphScheme }>(), { scheme: 'evolution' })

const items = computed(() => (props.scheme === 'evolution'
  ? EVOLUTION_LEGEND.map((item) => ({ key: item.stage, label: item.label }))
  : VERSION_STAGES.map((stage) => ({ key: stage, label: VERSION_STAGE_LABEL[stage] }))))
</script>

<template>
  <ul :class="$style.legend" :data-scheme="scheme" aria-label="版本状态图例">
    <li v-for="item in items" :key="item.key">
      <i :class="$style.mark" :data-tone="item.key" aria-hidden="true"></i>{{ item.label }}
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

/* ===== 历史版本弹窗：五档 ===== */
.legend[data-scheme='versions'] .mark[data-tone='current'] {
  border-color: var(--ui-primary);
  background: color-mix(in srgb, var(--ui-primary) 18%, var(--bg-panel));
}

.legend[data-scheme='versions'] .mark[data-tone='release'] {
  border-color: var(--text-dim);
  background: var(--text-dim);
}

.legend[data-scheme='versions'] .mark[data-tone='draft'] {
  border-style: dashed;
  border-color: var(--status-info);
}

.legend[data-scheme='versions'] .mark[data-tone='trial'] {
  border-color: var(--status-warning);
  background: color-mix(in srgb, var(--status-warning) 14%, var(--bg-panel));
}

.legend[data-scheme='versions'] .mark[data-tone='merged'] {
  width: 8px;
  height: 8px;
  border-style: dashed;
  border-color: var(--status-think);
  background: color-mix(in srgb, var(--status-think) 12%, var(--bg-panel));
}

/* ===== 总览：草稿灰色虚线圈、试跑琥珀、发布主色 ===== */
.legend[data-scheme='evolution'] .mark[data-tone='draft'] {
  border-style: dashed;
}

.legend[data-scheme='evolution'] .mark[data-tone='trial'] {
  border-color: var(--status-warning);
  background: color-mix(in srgb, var(--status-warning) 14%, var(--bg-panel));
}

.legend[data-scheme='evolution'] .mark[data-tone='release'] {
  border-color: var(--ui-primary);
  background: color-mix(in srgb, var(--ui-primary) 18%, var(--bg-panel));
}
</style>
