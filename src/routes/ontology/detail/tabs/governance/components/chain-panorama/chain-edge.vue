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
/* 覆盖 .vue-flow__edge-path 自带的 stroke；描边不随缩放变粗。 */
.edge {
  fill: none;
  stroke: var(--ui-border-accented);
  stroke-width: 1.25;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.edge[data-kind='hit'] {
  stroke: var(--status-warning);
}

.edge[data-kind='auto'] {
  stroke-dasharray: 5 4;
}

.highlighted {
  stroke: var(--ui-primary);
  stroke-width: 2;
}

.edge[data-kind='hit'].highlighted {
  stroke: var(--status-warning);
}

.dimmed {
  opacity: 0.15;
}
</style>
