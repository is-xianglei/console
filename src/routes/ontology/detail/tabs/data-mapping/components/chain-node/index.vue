<script setup lang="ts">
import { Handle, Position, type Node, type NodeProps } from '@xyflow/vue'
import type { ChainNodeData } from './types'

defineOptions({ name: 'OntologyMappingChainNode' })

defineProps<NodeProps<Node<ChainNodeData, 'chain'>>>()

const ICON = {
  dataset: 'i-lucide-database',
  object: 'i-lucide-box',
  relation: 'i-lucide-git-branch',
} as const
</script>

<template>
  <div
    :class="[$style.card, data.dimmed && $style.dimmed, data.highlighted && $style.hot]"
    :data-tone="data.tone"
  >
    <Handle type="target" :position="Position.Left" :class="$style.handle" />
    <span :class="$style.icon"><UIcon :name="ICON[data.kind]" /></span>
    <span :class="$style.text">
      <span :class="$style.head">
        <b :title="data.title">{{ data.title }}</b>
        <span v-if="data.badge" :class="$style.badge">
          <i :class="$style.dot" aria-hidden="true"></i>{{ data.badge }}
        </span>
      </span>
      <small v-if="data.sub" :title="data.sub">{{ data.sub }}</small>
    </span>
    <Handle type="source" :position="Position.Right" :class="$style.handle" />
  </div>
</template>

<style module src="./index.module.css"></style>
