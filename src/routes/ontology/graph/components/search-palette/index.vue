<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import { kindLabel, type DefinitionKind, type ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { SEARCH_LIMIT, searchDefinitions } from './search'

defineOptions({ name: 'OntologySearchPalette' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: []; select: [ref: ElementRef] }>()

const open = ref(true)
const query = ref('')

const KINDS: DefinitionKind[] = ['object', 'link', 'action', 'function']
const KIND_ICON: Record<DefinitionKind, string> = {
  object: 'i-lucide-box',
  link: 'i-lucide-link',
  action: 'i-lucide-zap',
  function: 'i-lucide-code-xml',
}

function pick(ref_: ElementRef) {
  emit('select', ref_)
  emit('close')
}

/** 过滤自己做（照参考 SearchPalette，含属性名匹配），面板只负责按种类分组展示。 */
const groups = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => {
  const hits = searchDefinitions(props.workspace.structure.value, query.value)
  return KINDS.map((kind) => ({
    id: kind,
    label: kindLabel(kind),
    ignoreFilter: true,
    items: hits
      .filter((hit) => hit.kind === kind)
      .map((hit) => ({
        label: hit.label,
        suffix: hit.sub,
        icon: hit.icon || KIND_ICON[kind],
        onSelect: () => pick({ kind, id: hit.id }),
      })),
  }))
})
</script>

<template>
  <UModal v-model:open="open" title="搜索定义" @update:open="(value) => { if (!value) emit('close') }">
    <template #content>
      <UCommandPalette
        v-model:search-term="query"
        :groups="groups"
        :fuse="{ resultLimit: SEARCH_LIMIT }"
        placeholder="搜索对象 / 关系 / 动作 / 函数 / 属性名…"
        @update:open="(value) => { if (!value) emit('close') }"
      >
        <template #empty>
          <UEmpty icon="i-lucide-search-x" :title="query ? '没有匹配的内容' : '输入关键字开始搜索'" variant="naked" />
        </template>
      </UCommandPalette>
    </template>
  </UModal>
</template>
