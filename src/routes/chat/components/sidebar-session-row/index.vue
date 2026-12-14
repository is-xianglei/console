<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Session } from '@/interfaces'

defineOptions({ name: 'SidebarSessionRow' })
const props = defineProps<{
  session: Session
  active: boolean
  selecting?: boolean
  selectable?: boolean
  selected?: boolean
  editing?: boolean
  teamLabel?: string
  nested?: boolean
  menuItems: DropdownMenuItem[]
  deletable: boolean
}>()
const text = defineModel<string>('text', { required: true })
const emit = defineEmits<{ activate: []; rename: []; commit: []; cancel: []; remove: [] }>()
const input = useTemplateRef<{ inputRef?: HTMLInputElement }>('input')
watch(() => props.editing, async (editing) => {
  if (!editing) return
  await nextTick()
  input.value?.inputRef?.focus()
  input.value?.inputRef?.select()
})
</script>

<template>
  <div :class="[$style.row, { [$style.nested]: nested, [$style.active]: active && !selecting, [$style.selected]: selected }]">
    <UInput
      v-if="editing"
      ref="input"
      v-model="text"
      :class="$style.edit"
      size="xs"
      aria-label="会话名称"
      @keydown.enter.prevent="emit('commit')"
      @keydown.esc.prevent="emit('cancel')"
      @blur="emit('commit')"
    />
    <UCheckbox
      v-else-if="selecting"
      :model-value="!!selected"
      :disabled="!selectable"
      :label="session.title"
      :ui="{ root: $style.checkbox, wrapper: $style.wrapper, label: $style.title }"
      @update:model-value="emit('activate')"
    />
    <UButton
      v-else
      color="neutral"
      variant="ghost"
      :class="$style.main"
      :aria-current="active ? 'true' : undefined"
      @click="emit('activate')"
    >
      <UTooltip v-if="teamLabel" :text="teamLabel">
        <i class="icon icon-users-round" :aria-label="teamLabel" />
      </UTooltip>
      <i v-else class="icon icon-message-square" aria-hidden="true" />
      <span :class="$style.title" :title="session.title">{{ session.title }}</span>
    </UButton>
    <div v-if="!selecting && !editing" :class="$style.actions">
      <UDropdownMenu :items="menuItems">
        <UButton color="neutral" variant="ghost" square icon="i-lucide-ellipsis" title="更多操作" :aria-label="`更多操作 ${session.title}`" />
      </UDropdownMenu>
      <UButton color="neutral" variant="ghost" square icon="i-lucide-pencil" title="重命名" :aria-label="`重命名 ${session.title}`" :disabled="session.readOnly" @click="emit('rename')" />
      <UButton color="error" variant="ghost" square icon="i-lucide-trash-2" title="删除" :aria-label="`删除 ${session.title}`" :disabled="!deletable" @click="emit('remove')" />
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
