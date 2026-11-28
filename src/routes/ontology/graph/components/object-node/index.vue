<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/vue'
import type { ObjectNodeData } from '../../types'

defineOptions({ name: 'OntologyObjectNode', inheritAttrs: false })

const props = defineProps<NodeProps<Node<ObjectNodeData, 'object'>>>()

/** 四侧都放锚点：边在渲染期按两节点相对位置选侧，只有左进右出可见。 */
const SIDES = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left],
] as const

const tint = computed(() => props.data.color ?? 'var(--ui-primary)')
</script>

<template>
  <div :class="[$style.card, { [$style.cardSelected]: selected }]">
    <div :class="$style.head">
      <span :class="$style.icon" :style="{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }">
        <UIcon :name="data.icon || 'i-lucide-box'" />
      </span>
      <span :class="$style.titles">
        <span :class="$style.title" :title="data.title">{{ data.title }}</span>
        <span :class="$style.name">{{ data.name }}</span>
      </span>
    </div>

    <div :class="$style.rows">
      <div v-for="row in data.rows" :key="row.id" :class="$style.row">
        <i v-if="row.primary" :class="[$style.key, 'icon icon-key-round']" aria-label="主键" />
        <span :class="[$style.rowLabel, { [$style.rowRequired]: row.required }]">{{ row.label }}</span>
        <span :class="$style.rowType">{{ row.type }}</span>
      </div>
      <div v-if="data.extraRows > 0" :class="$style.extra">+ {{ data.extraRows }} 个属性</div>
      <div v-else-if="data.rows.length === 0" :class="$style.extra">暂无属性</div>
    </div>

    <div v-if="data.actions.length" :class="$style.actions">
      <span v-for="action in data.actions" :key="action.id" :class="$style.action">
        <i :class="[$style.actionLock, action.requiresApproval ? 'icon icon-shield-check' : 'icon icon-zap']" />
        {{ action.label }}
      </span>
    </div>

    <template v-for="[side, position] in SIDES" :key="side">
      <Handle
        :id="`target-${side}`"
        type="target"
        :position="position"
        :class="[$style.handle, side === 'left' ? '' : $style.handleHidden]"
        :is-connectable="false"
      />
      <Handle
        :id="`source-${side}`"
        type="source"
        :position="position"
        :class="[$style.handle, $style.handleSource, side === 'right' ? '' : $style.handleHidden]"
      />
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
