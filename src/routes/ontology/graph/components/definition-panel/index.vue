<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { LinkType, ObjectType, OntologyAction, OntologyFunction } from '@/interfaces/ontology/model'
import { findElement, kindLabel, type ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import ObjectForm from './object-form.vue'
import LinkForm from './link-form.vue'
import ActionForm from './action-form.vue'
import FunctionForm from './function-form.vue'

defineOptions({ name: 'OntologyDefinitionPanel' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: []; requestDelete: [ref: ElementRef] }>()
const styles = useCssModule()
const store = props.workspace

const selection = computed(() => props.workspace.selection.value)
const element = computed(() => (selection.value ? findElement(props.workspace.structure.value, selection.value) : undefined))
const title = computed(() => {
  const current = element.value
  if (!current) return ''
  return current.displayName || current.name
})
</script>

<template>
  <aside v-if="selection" :class="styles.panel" aria-label="定义面板">
    <div :class="styles.panelHead">
      <span :class="styles.panelKind">{{ kindLabel(selection.kind) }}</span>
      <span :class="styles.panelTitle" :title="title">{{ title }}</span>
      <button type="button" :class="styles.iconButton" aria-label="关闭面板 (Esc)" @click="emit('close')">
        <i class="icon icon-x" />
      </button>
    </div>

    <div :class="styles.body">
      <template v-if="element">
        <ObjectForm v-if="selection.kind === 'object'" :store="store" :object-type="element as ObjectType" />
        <LinkForm v-else-if="selection.kind === 'link'" :store="store" :link-type="element as LinkType" />
        <ActionForm v-else-if="selection.kind === 'action'" :store="store" :action="element as OntologyAction" />
        <FunctionForm v-else-if="selection.kind === 'function'" :store="store" :fn="element as OntologyFunction" />
      </template>
      <p v-else :class="styles.emptyInline">该元素已被删除</p>
    </div>

    <div v-if="store.editable.value && selection.kind !== 'sentinel'" :class="styles.footer">
      <UButton
        icon="i-lucide-trash-2"
        label="删除"
        color="error"
        variant="outline"
        size="sm"
        @click="emit('requestDelete', selection)"
      />
      <span :class="styles.spacer" />
    </div>
  </aside>
</template>

<style module src="./panel.module.css"></style>
