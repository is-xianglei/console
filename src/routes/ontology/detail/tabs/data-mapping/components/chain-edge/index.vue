<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/vue'
import type { ChainEdgeData } from '../chain-node/types'

defineOptions({ name: 'OntologyMappingChainEdge' })

const props = defineProps<EdgeProps<Edge<ChainEdgeData, 'chain'>>>()

const path = computed(() => getBezierPath({ ...props, curvature: 0.3 }))

/** 只读画布不需要命中区域：interactionWidth=0 去掉透明命中条，避免遮挡节点悬停。 */
const style = computed(() => ({
  stroke: props.data?.highlighted ? 'var(--ui-primary)' : 'var(--ui-border-accented)',
  strokeWidth: props.data?.highlighted ? 2 : 1.25,
  opacity: props.data?.dimmed ? 0.12 : props.data?.highlighted ? 1 : 0.75,
}))
</script>

<template>
  <BaseEdge :id="id" :path="path[0]" :interaction-width="0" :style="style" />
</template>
