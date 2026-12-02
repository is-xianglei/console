<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/vue'
import type { ObjectNodeData } from '../../types'
import TypeBadge from '../type-badge/index.vue'

defineOptions({ name: 'OntologyObjectNode', inheritAttrs: false })

const props = defineProps<NodeProps<Node<ObjectNodeData, 'object'>>>()

/**
 * 四侧都放 source / target 锚点：边在渲染期按两节点相对位置选侧，只有左进右出可见（照参考 ObjectTypeNode）。
 * 同一侧的两个锚点重合，拖线松手时 xyflow 等距优先取 target 锚点，所以 target 锚点必须可连，
 * 否则只有正好落在右侧圆点上才连得上；隐藏锚点 pointer-events: none，只能作落点、不能作起点。
 */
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
        <TypeBadge :type="row.type" />
      </div>
      <div v-if="data.extraRows > 0" :class="$style.extra">+ {{ data.extraRows }} 更多属性</div>
      <div v-else-if="data.rows.length === 0" :class="$style.extra">暂无属性</div>
    </div>

    <div v-if="data.actions.length" :class="$style.actions">
      <span :class="$style.actionsLabel"><i class="icon icon-zap" />动作</span>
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
