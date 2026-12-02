<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/vue'
import { CHAIN_NODE_HEIGHT, CHAIN_NODE_WIDTH, type ChainNodeKind, type ChainTone } from '../../chain-model'
import { formatCount } from '../../format'
import type { ChainFlowNodeData } from './types'

defineOptions({ name: 'GovernanceChainNode', inheritAttrs: false })

const props = defineProps<NodeProps<Node<ChainFlowNodeData, 'chain'>>>()

// 图标照参考 ChainPanorama 的 KIND_ICON
const ICONS: Record<ChainNodeKind, string> = {
  pipeline: 'icon-workflow',
  dataset: 'icon-database',
  mapping: 'icon-git-branch',
  instanceHub: 'icon-boxes',
  instance: 'icon-boxes',
  sentinel: 'icon-shield-alert',
  pending: 'icon-hand-metal',
  action: 'icon-rocket',
}

const BADGE_COLOR: Record<ChainTone, 'success' | 'warning' | 'error'> = {
  ok: 'success',
  warn: 'warning',
  danger: 'error',
}

const item = computed(() => props.data.node)
const fullText = computed(() => [item.value.title, item.value.sub].filter(Boolean).join('\n'))
const size = { width: `${CHAIN_NODE_WIDTH}px`, height: `${CHAIN_NODE_HEIGHT}px` }
</script>

<template>
  <div
    :class="[
      $style.node,
      {
        [$style.highlighted]: data.highlighted,
        [$style.dimmed]: data.dimmed,
        [$style.actionable]: item.kind === 'pending',
      },
    ]"
    :style="size"
    :data-kind="item.kind"
    :title="fullText"
  >
    <Handle type="target" :position="Position.Left" :class="$style.handle" />
    <i :class="['icon', ICONS[item.kind], $style.icon]" aria-hidden="true"></i>
    <div :class="$style.text">
      <span :class="$style.title">{{ item.title }}</span>
      <span v-if="item.sub" :class="$style.sub">{{ item.sub }}</span>
    </div>
    <div v-if="item.count || item.badge" :class="$style.meta">
      <UBadge v-if="item.badge" :label="item.badge.text" :color="BADGE_COLOR[item.badge.tone]" variant="subtle" size="sm" />
      <UTooltip v-if="item.count" :text="`${item.count.label} ${item.count.value.toLocaleString('en-US')}`">
        <span :class="$style.count">
          {{ formatCount(item.count.value) }}
          <span class="sr-only">{{ item.count.label }}</span>
        </span>
      </UTooltip>
    </div>
    <Handle type="source" :position="Position.Right" :class="$style.handle" />
  </div>
</template>

<style module src="./chain-node.module.css"></style>
