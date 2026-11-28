<script setup lang="ts">
import { computed } from 'vue'
import { kindLabel, type ElementKind, type ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyElementDrawer' })

const props = defineProps<{
  workspace: GraphWorkspaceStore
  kind: Exclude<ElementKind, 'sentinel'> | null
}>()
const emit = defineEmits<{ close: []; select: [ref: ElementRef] }>()

const open = computed({
  get: () => props.kind !== null,
  set: (value: boolean) => {
    if (!value) emit('close')
  },
})

const rows = computed(() => {
  const structure = props.workspace.structure.value
  switch (props.kind) {
    case 'object':
      return structure.objectTypes.map((item) => ({
        id: item.id,
        title: item.displayName || item.name,
        name: item.name,
        meta: `${item.properties.length} 个属性`,
        kind: 'object' as const,
      }))
    case 'link':
      return structure.linkTypes.map((item) => ({
        id: item.id,
        title: item.displayName || item.name,
        name: item.name,
        meta: `${props.workspace.labelOf(item.sourceObjectTypeId)} → ${props.workspace.labelOf(item.targetObjectTypeId)}`,
        kind: 'link' as const,
      }))
    case 'action':
      return structure.actions.map((item) => ({
        id: item.id,
        title: item.displayName || item.name,
        name: item.name,
        meta: `${props.workspace.labelOf(item.objectTypeId)}${item.requiresApproval ? ' · 需审批' : ''}`,
        kind: 'action' as const,
      }))
    case 'function':
      return structure.functions.map((item) => ({
        id: item.id,
        title: item.displayName || item.name,
        name: item.name,
        meta: item.functionType === 'object' ? '对象函数' : item.functionType === 'object_set' ? '集合函数' : '校验函数',
        kind: 'function' as const,
      }))
    default:
      return []
  }
})
</script>

<template>
  <USlideover v-model:open="open" :title="kind ? kindLabel(kind) : ''" side="right">
    <template #body>
      <p v-if="rows.length === 0" :class="$style.empty">暂无</p>
      <div v-else :class="$style.list">
        <button
          v-for="row in rows"
          :key="row.id"
          type="button"
          :class="$style.row"
          @click="emit('select', { kind: row.kind, id: row.id })"
        >
          <span :class="$style.main">
            <span :class="$style.title">{{ row.title }}</span>
            <span :class="$style.name">{{ row.name }}</span>
          </span>
          <span :class="$style.meta">{{ row.meta }}</span>
        </button>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
