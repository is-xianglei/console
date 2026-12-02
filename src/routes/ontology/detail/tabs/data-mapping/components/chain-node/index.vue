<script setup lang="ts">
import { Handle, Position, type Node, type NodeProps } from '@xyflow/vue'
import type { ChainNodeData } from './types'

defineOptions({ name: 'OntologyMappingChainNode' })

defineProps<NodeProps<Node<ChainNodeData, 'chain'>>>()

const ICON = {
  dataset: 'i-lucide-database',
  object: 'i-lucide-boxes',
  relation: 'i-lucide-git-branch',
} as const
</script>

<template>
  <div
    :class="[$style.card, data.dimmed && $style.dimmed, data.highlighted && $style.hot]"
    :data-kind="data.kind"
  >
    <Handle type="target" :position="Position.Left" :class="$style.handle" />
    <span :class="$style.icon"><UIcon :name="ICON[data.kind]" /></span>
    <span :class="$style.text">
      <b :title="data.title">{{ data.title }}</b>
      <small v-if="data.sub" :title="data.sub">{{ data.sub }}</small>
    </span>
    <em v-if="data.badge" :class="$style.badge" :data-tone="data.tone">{{ data.badge }}</em>
    <Handle type="source" :position="Position.Right" :class="$style.handle" />
  </div>
</template>

<style module src="./index.module.css"></style>
