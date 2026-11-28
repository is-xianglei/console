<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import type { ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologySearchPalette' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: []; select: [ref: ElementRef] }>()

const open = ref(true)

function pick(ref_: ElementRef) {
  emit('select', ref_)
  emit('close')
}

const groups = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => {
  const structure = props.workspace.structure.value
  return [
    {
      id: 'object',
      label: '对象',
      items: structure.objectTypes.map((item) => ({
        label: item.displayName || item.name,
        suffix: item.name,
        icon: item.icon || 'i-lucide-box',
        onSelect: () => pick({ kind: 'object', id: item.id }),
      })),
    },
    {
      id: 'link',
      label: '关系',
      items: structure.linkTypes.map((item) => ({
        label: item.displayName || item.name,
        suffix: `${props.workspace.labelOf(item.sourceObjectTypeId)} → ${props.workspace.labelOf(item.targetObjectTypeId)}`,
        icon: 'i-lucide-link',
        onSelect: () => pick({ kind: 'link', id: item.id }),
      })),
    },
    {
      id: 'action',
      label: '动作',
      items: structure.actions.map((item) => ({
        label: item.displayName || item.name,
        suffix: props.workspace.labelOf(item.objectTypeId),
        icon: 'i-lucide-zap',
        onSelect: () => pick({ kind: 'action', id: item.id }),
      })),
    },
    {
      id: 'function',
      label: '函数',
      items: structure.functions.map((item) => ({
        label: item.displayName || item.name,
        suffix: item.name,
        icon: 'i-lucide-code-xml',
        onSelect: () => pick({ kind: 'function', id: item.id }),
      })),
    },
  ]
})
</script>

<template>
  <UModal v-model:open="open" title="搜索定义" @update:open="(value) => { if (!value) emit('close') }">
    <template #content>
      <UCommandPalette :groups="groups" placeholder="搜索对象、关系、动作或函数" @update:open="(value) => { if (!value) emit('close') }">
        <template #empty><UEmpty icon="i-lucide-search-x" title="没有匹配的定义" variant="naked" /></template>
      </UCommandPalette>
    </template>
  </UModal>
</template>
