<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/vue'
import { useMappingCanvas } from '../../context'
import type { MappingEdge } from '../../mapping-model'

defineOptions({ name: 'MappingCanvasEdge', inheritAttrs: false })

const props = defineProps<EdgeProps<MappingEdge>>()

const canvas = useMappingCanvas()

const path = computed(() => getBezierPath({
  sourceX: props.sourceX,
  sourceY: props.sourceY,
  sourcePosition: props.sourcePosition,
  targetX: props.targetX,
  targetY: props.targetY,
  targetPosition: props.targetPosition,
}))

const state = computed(() => {
  const active = canvas.activeEdgeIds.value
  if (active === null) return 'idle'
  return active.has(props.id) ? 'active' : 'dimmed'
})

const showLabel = computed(() => canvas.labelEdgeId.value === props.id)
const labelText = computed(() => (showLabel.value ? canvas.edgeLabel(props.id) : ''))
const labelStyle = computed(() => ({
  transform: `translate(-50%, -50%) translate(${path.value[1]}px, ${path.value[2]}px)`,
}))
</script>

<template>
  <BaseEdge
    :id="id"
    :path="path[0]"
    :marker-end="markerEnd"
    :interaction-width="16"
    :class="[
      $style.edge,
      $style[data?.kind ?? 'object'],
      $style[state],
      { [$style.invalid]: Boolean(data?.issue), [$style.selected]: selected },
    ]"
  />
  <EdgeLabelRenderer v-if="showLabel">
    <div :class="[$style.label, { [$style.labelInvalid]: Boolean(data?.issue) }]" :style="labelStyle">
      {{ labelText }}
      <span v-if="data?.issue" :class="$style.labelIssue">{{ data.issue }}</span>
    </div>
  </EdgeLabelRenderer>
</template>

<style module src="./index.module.css"></style>
