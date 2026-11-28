<script setup lang="ts">
import { computed, inject } from 'vue'
import { Handle, Position, type NodeProps } from '@xyflow/vue'
import { STRUCTURE_CANVAS_KEY } from '../../context'
import type { StructureKind, StructureNode } from '../../structure-graph'

defineOptions({ name: 'OntologyStructureNode', inheritAttrs: false })

const props = defineProps<NodeProps<StructureNode>>()

const canvas = inject(STRUCTURE_CANVAS_KEY, null)

const emphasis = computed(() => canvas?.decor.value.nodes.get(props.id) ?? null)
const selected = computed(() => Boolean(canvas?.selectedNodes.value.has(props.id)))
const dimmed = computed(() => Boolean(canvas?.decor.value.active) && !emphasis.value && !selected.value)

// 四边各一对隐藏连接点：边按两端相对位置挑边（routeStructureEdges）
const HANDLE_SIDES = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left],
] as const

const ICONS: Record<StructureKind, string> = {
  object: 'icon icon-box',
  property: 'icon icon-braces',
  action: 'icon icon-zap',
}
</script>

<template>
  <div
    :class="[
      $style.node,
      $style[data.kind],
      emphasis ? $style[emphasis] : null,
      { [$style.selected]: selected, [$style.dimmed]: dimmed, [$style.dragging]: dragging },
    ]"
  >
    <template v-for="[side, position] in HANDLE_SIDES" :key="side">
      <Handle :id="`target-${side}`" type="target" :position="position" :is-connectable="false" :class="$style.handle" />
      <Handle :id="`source-${side}`" type="source" :position="position" :is-connectable="false" :class="$style.handle" />
    </template>

    <span :class="[$style.icon, ICONS[data.kind]]" aria-hidden="true"></span>
    <div :class="$style.body">
      <div :class="$style.title">
        <span :class="$style.label">{{ data.label }}</span>
        <i v-if="emphasis === 'primary'" class="icon icon-key-round" :class="$style.primaryMark" aria-hidden="true"></i>
      </div>
      <template v-if="data.kind === 'object'">
        <div :class="[$style.meta, $style.mono]">{{ data.technicalName }}</div>
        <div v-if="data.primaryKey" :class="$style.key">
          <i class="icon icon-key-round" aria-hidden="true"></i>
          <span>主键</span>
          <span :class="$style.mono">{{ data.primaryKey }}</span>
        </div>
      </template>
      <div v-else :class="$style.meta">{{ data.subtitle }}</div>
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
