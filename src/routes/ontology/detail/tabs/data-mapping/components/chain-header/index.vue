<script setup lang="ts">
import type { Node, NodeProps } from '@xyflow/vue'
import { formatCount } from '../../mapping-model'
import type { ChainHeaderData } from '../chain-node/types'

defineOptions({ name: 'OntologyMappingChainHeader', inheritAttrs: false })

defineProps<NodeProps<Node<ChainHeaderData, 'header'>>>()
</script>

<template>
  <div :class="$style.header">
    <span :class="$style.label">{{ data.label }}</span>
    <span :class="$style.count">{{ formatCount(data.count) }}</span>
  </div>
</template>

<style module>
/* 列头与节点卡同宽，文字居中压在列上方 */
.header {
  display: flex;
  width: 220px;
  height: 24px;
  align-items: center;
  justify-content: center;
  gap: 6px;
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
