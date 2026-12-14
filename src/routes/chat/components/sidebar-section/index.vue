<script setup lang="ts">
import { useId } from 'vue'

defineOptions({ name: 'ChatSidebarSection' })
const open = defineModel<boolean>('open', { required: true })
defineProps<{ title: string; count?: number; managing: boolean; canManage: boolean }>()
const emit = defineEmits<{ manage: [] }>()
const contentId = useId()
</script>

<template>
  <section :class="$style.section">
    <div :class="$style.header">
      <h2 :class="$style.heading">
        <button
          type="button"
          :class="$style.toggle"
          :aria-expanded="open"
          :aria-controls="contentId"
          @click="open = !open"
        >
          <UIcon name="i-lucide-chevron-right" :class="[$style.chevron, { [$style.expanded]: open }]" />
          <span>{{ title }}</span>
        </button>
      </h2>
      <span v-if="count !== undefined" :class="$style.count" :aria-label="`${count} 条会话`">{{ count }}</span>
      <UButton
        :class="[$style.manage, { [$style.managing]: managing }]"
        :icon="managing ? 'i-lucide-x' : 'i-lucide-list-checks'"
        :aria-label="managing ? `退出${title}多选` : `多选${title}`"
        :title="managing ? '退出多选' : `多选${title}`"
        :disabled="!canManage && !managing"
        color="neutral"
        variant="ghost"
        size="xs"
        square
        @click="emit('manage')"
      />
    </div>
    <div :id="contentId" :hidden="!open"><slot /></div>
  </section>
</template>

<style module src="./index.module.css"></style>
