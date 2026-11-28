<script setup lang="ts">
import { computed } from 'vue'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyStageBar' })

const props = defineProps<{ workspace: GraphWorkspaceStore; creatingDraft: boolean }>()
const emit = defineEmits<{ startEdit: [] }>()

const store = props.workspace

const stageText = computed(() => {
  const version = store.workspace.value?.version ?? ''
  if (store.isRuntime.value) return `当前发布 ${version} · 只读`
  switch (store.mode.value) {
    case 'draft':
      return `草稿 ${version} · 编辑中`
    case 'trial':
      return `试跑 ${version} · 只读`
    case 'archived':
      return `已归档 ${version} · 只读`
    default:
      return `历史发布 ${version} · 只读`
  }
})

const layoutText = computed(() => {
  if (store.layoutStatus.value === 'saving') return '正在保存布局'
  if (store.layoutStatus.value === 'saved') return '布局已保存'
  if (store.layoutStatus.value === 'error') return store.layoutError.value || '布局保存失败'
  return ''
})

const showBar = computed(() => !store.editable.value || Boolean(layoutText.value))
</script>

<template>
  <div v-if="showBar" :class="$style.bar">
    <span :class="store.editable.value ? $style.state : ''">{{ stageText }}</span>
    <template v-if="!store.editable.value && store.isRuntime.value">
      <span :class="$style.sep" />
      <button type="button" :class="$style.link" :disabled="creatingDraft" @click="emit('startEdit')">
        {{ creatingDraft ? '正在创建草稿' : '基于此版本开始修改' }}
      </button>
    </template>
    <template v-if="layoutText">
      <span :class="$style.sep" />
      <span :class="store.layoutStatus.value === 'error' ? $style.error : $style.success">{{ layoutText }}</span>
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
