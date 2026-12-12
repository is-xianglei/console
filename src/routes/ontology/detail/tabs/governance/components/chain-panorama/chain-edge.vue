<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/vue'
import type { ChainFlowEdgeData } from './types'

defineOptions({ name: 'GovernanceChainEdge', inheritAttrs: false })

const props = defineProps<EdgeProps<Edge<ChainFlowEdgeData, 'chain'>>>()

const path = computed(() => getBezierPath({ ...props, curvature: 0.3 })[0])
</script>

<template>
  <BaseEdge
    :id="id"
    :path="path"
    :interaction-width="0"
    :class="[$style.edge, { [$style.highlighted]: data?.highlighted, [$style.dimmed]: data?.dimmed }]"
    :data-kind="data?.kind"
  />
</template>

<style module>
/* 覆盖 .vue-flow__edge-path 自带的 stroke；描边不随缩放变粗。
   配色照参考 ChainPanorama 的 EDGE_STYLE：flow 绿、hit 玫红、auto 灰虚线；高亮只加粗、提不透明度，不换色。 */
.edge {
  fill: none;
  stroke: var(--status-success);
  stroke-width: 1.25;
  opacity: 0.6;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.edge[data-kind='hit'] {
  stroke: var(--status-error);
}

.edge[data-kind='auto'] {
  stroke: var(--text-dim);
  stroke-dasharray: 5 4;
}

.highlighted {
  stroke-width: 2;
  opacity: 1;
}

.dimmed {
  opacity: 0.15;
}
</style>
