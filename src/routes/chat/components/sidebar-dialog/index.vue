<script setup lang="ts">
import { useId, useTemplateRef, watch } from 'vue'

defineOptions({ name: 'SidebarDialog' })
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ title: string; description?: string; busy?: boolean; compact?: boolean }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const titleId = useId()
const descriptionId = useId()

watch([open, dialog], ([visible, element]) => {
  if (!element) return
  if (visible && !element.open) element.showModal()
  else if (!visible && element.open) element.close()
}, { flush: 'post' })

function onCancel(event: Event) {
  if (props.busy) event.preventDefault()
}
</script>

<template>
  <dialog
    ref="dialog"
    :class="[$style.dialog, { [$style.compact]: compact }]"
    :aria-labelledby="titleId"
    :aria-describedby="description ? descriptionId : undefined"
    @cancel="onCancel"
    @close="open = false"
  >
    <header :class="$style.head">
      <h2 :id="titleId">{{ title }}</h2>
    </header>
    <div v-if="description || $slots.default" :class="$style.body">
      <p v-if="description" :id="descriptionId">{{ description }}</p>
      <slot />
    </div>
    <footer :class="$style.actions"><slot name="actions" /></footer>
  </dialog>
</template>

<style module src="./index.module.css"></style>
