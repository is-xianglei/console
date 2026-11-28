<script setup lang="ts">
import { computed, inject } from 'vue'
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from '@xyflow/vue'
import { STRUCTURE_CANVAS_KEY } from '../../context'
import type { StructureEdge } from '../../structure-graph'

defineOptions({ name: 'OntologyStructureEdge', inheritAttrs: false })

const props = defineProps<EdgeProps<StructureEdge>>()

const canvas = inject(STRUCTURE_CANVAS_KEY, null)

const relation = computed(() => props.data?.kind === 'relation')
const emphasis = computed(() => canvas?.decor.value.edges.get(props.id) ?? null)
const selected = computed(() => Boolean(canvas?.selectedEdges.value.has(props.id)))
const dimmed = computed(() => {
  const decor = canvas?.decor.value
  return Boolean(decor?.active) && !emphasis.value && !selected.value && !decor?.keepEdges.has(props.id)
})

/** 平行关系沿法线方向弯出 offset；自环画成从右侧绕到顶部的三次曲线。 */
const geometry = computed(() => {
  const { sourceX, sourceY, targetX, targetY } = props
  const offset = Number(props.data?.offset ?? 0)
  const dx = targetX - sourceX
  const dy = targetY - sourceY
  const distance = Math.hypot(dx, dy) || 1
  const nx = -dy / distance
  const ny = dx / distance
  const midX = (sourceX + targetX) / 2
  const midY = (sourceY + targetY) / 2
  if (props.source === props.target) {
    const lift = 100 + Math.abs(offset)
    return {
      path: `M ${sourceX},${sourceY} C ${sourceX + 60},${sourceY - lift} ${targetX - 60},${targetY - lift} ${targetX},${targetY}`,
      labelX: midX,
      labelY: Math.min(sourceY, targetY) - 84 - Math.abs(offset),
    }
  }
  return {
    path: `M ${sourceX},${sourceY} Q ${midX + nx * offset * 2},${midY + ny * offset * 2} ${targetX},${targetY}`,
    labelX: midX + nx * offset,
    labelY: midY + ny * offset,
  }
})

const labelStyle = computed(() => ({
  transform: `translate(-50%, -50%) translate(${geometry.value.labelX}px, ${geometry.value.labelY}px)`,
}))
</script>

<template>
  <BaseEdge
    :id="id"
    :path="geometry.path"
    :marker-end="markerEnd"
    :interaction-width="relation ? 26 : 0"
    :class="[
      $style.edge,
      $style[data?.kind ?? 'relation'],
      emphasis ? $style[emphasis] : null,
      { [$style.selected]: selected, [$style.dimmed]: dimmed },
    ]"
  />
  <EdgeLabelRenderer v-if="relation && data?.label && !dimmed">
    <div
      :class="[$style.label, emphasis ? $style[`label-${emphasis}`] : null, { [$style['label-selected']]: selected }]"
      :style="labelStyle"
      class="nodrag nopan"
    >
      {{ data.label }}
    </div>
  </EdgeLabelRenderer>
</template>

<style module src="./index.module.css"></style>
