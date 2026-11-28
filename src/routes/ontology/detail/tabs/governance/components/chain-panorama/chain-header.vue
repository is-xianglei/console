<script setup lang="ts">
import type { Node, NodeProps } from '@xyflow/vue'
import { CHAIN_NODE_WIDTH } from '../../chain-model'
import { formatCount } from '../../format'
import type { ChainHeaderData } from './types'

defineOptions({ name: 'GovernanceChainHeader', inheritAttrs: false })

defineProps<NodeProps<Node<ChainHeaderData, 'header'>>>()
</script>

<template>
  <div :class="$style.header" :style="{ width: `${CHAIN_NODE_WIDTH}px` }">
    <span :class="$style.label">{{ data.label }}</span>
    <span :class="$style.count">{{ formatCount(data.count) }}</span>
  </div>
</template>

<style module>
.header {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 24px;
  pointer-events: none;
}

.label {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.count {
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--ui-bg-accented);
  color: var(--text-muted);
  font-family: var(--font-data);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  line-height: 16px;
}
</style>
