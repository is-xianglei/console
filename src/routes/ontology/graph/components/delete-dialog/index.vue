<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyDeleteDialog' })

const props = defineProps<{ workspace: GraphWorkspaceStore; target: ElementRef }>()
const emit = defineEmits<{ close: []; deleted: [] }>()

const open = ref(true)
const impact = computed(() => props.workspace.impactOf(props.target))
const title = computed(() => `删除${props.workspace.elementLabelOf(props.target)}`)
const removedCount = computed(() => {
  const groups = impact.value?.groups.filter((group) => group.tone === 'removed') ?? []
  return groups.reduce((sum, group) => sum + group.items.length, 0)
})

function confirm() {
  props.workspace.deleteElement(props.target)
  emit('deleted')
  emit('close')
}
</script>

<template>
  <UModal v-model:open="open" :title="title" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <p :class="$style.target">
        {{ removedCount > 0 ? `以下 ${removedCount} 项会一并删除：` : '没有关联内容，只删除元素本身。可用 Ctrl+Z 撤销。' }}
      </p>
      <div
        v-for="group in impact?.groups ?? []"
        :key="group.key"
        :class="[$style.group, { [$style.groupAffected]: group.tone === 'affected' }]"
      >
        <div :class="$style.groupHead">
          <span :class="$style.groupLabel">{{ group.label }}</span>
          <span :class="$style.groupCount">{{ group.items.length }}</span>
        </div>
        <span
          v-for="item in group.items.slice(0, 12)"
          :key="item.id"
          :class="[$style.item, { [$style.itemRemoved]: group.tone === 'removed' }]"
        >
          {{ item.label }}
        </span>
        <span v-if="group.items.length > 12" :class="$style.item">…另有 {{ group.items.length - 12 }} 项</span>
      </div>
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="emit('close')" />
      <UButton label="删除" color="error" @click="confirm" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
