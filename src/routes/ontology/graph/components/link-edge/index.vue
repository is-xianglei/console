<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, type Edge, type EdgeProps } from '@xyflow/vue'
import { edgePath, type HandleSide } from '../../edges'
import type { LinkEdgeData } from '../../types'

defineOptions({ name: 'OntologyLinkEdge', inheritAttrs: false })

const props = defineProps<EdgeProps<Edge<LinkEdgeData, 'link'>>>()

const geometry = computed(() =>
  edgePath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    targetX: props.targetX,
    targetY: props.targetY,
    sourcePosition: (props.sourcePosition ?? 'right') as HandleSide,
    targetPosition: (props.targetPosition ?? 'left') as HandleSide,
    offset: props.data?.offset ?? 0,
    selfLoop: props.source === props.target,
  }),
)

const pathStyle = computed(() => ({
  stroke: props.selected ? 'var(--xy-edge-stroke-selected)' : 'var(--xy-edge-stroke)',
  strokeWidth: props.selected ? 2 : 1.5,
}))
</script>

<template>
  <BaseEdge
    :path="geometry.path"
    :marker-end="markerEnd"
    :style="pathStyle"
    :interaction-width="24"
    :label="label ?? data?.label"
    :label-x="geometry.labelX"
    :label-y="geometry.labelY"
    :label-show-bg="true"
    :label-bg-padding="[6, 2]"
    :label-bg-border-radius="4"
    :label-bg-style="{ fill: 'var(--xy-edge-label-background-color)', fillOpacity: 0.95, stroke: selected ? 'var(--xy-edge-stroke-selected)' : 'var(--border-subtle)' }"
    :label-style="{ fill: 'var(--xy-edge-label-color)', fontSize: 11 }"
  />
</template>

<style module src="./index.module.css"></style>
