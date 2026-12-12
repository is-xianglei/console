<script setup lang="ts">
import { computed } from 'vue'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyStageBar' })

const props = defineProps<{ workspace: GraphWorkspaceStore; creatingDraft: boolean; embedded?: boolean }>()
const emit = defineEmits<{ startEdit: []; backToVersions: [] }>()

const store = props.workspace

const stageText = computed(() => {
  const version = store.workspace.value?.version ?? ''
  if (store.isRuntime.value) return `当前发布 ${version} · 只读`
  switch (store.mode.value) {
    case 'draft':
      return `草稿 ${version} · ${store.editable.value ? '编辑中' : '只读'}`
    case 'trial':
      return `试跑态 ${version} · 只读`
    case 'archived':
      return `已归档分支 ${version} · 只读`
    default:
      return `历史发布 ${version} · 只读`
  }
})

const layoutText = computed(() => {
  if (store.layoutStatus.value === 'saving') return '正在自动保存布局…'
  if (store.layoutStatus.value === 'saved') return '布局已自动保存'
  if (store.layoutStatus.value === 'error') return store.layoutError.value || '布局保存失败'
  return ''
})
</script>

<template>
  <div :class="$style.bar">
    <span :class="store.editable.value ? $style.state : ''">{{ stageText }}</span>
    <span :class="$style.sep" />
    <!-- 照参考：当前发布可基于此版本开始修改，其余阶段（草稿、试跑、历史发布、归档）返回版本演进 -->
    <button v-if="store.isRuntime.value && !embedded" type="button" :class="$style.link" :disabled="creatingDraft" @click="emit('startEdit')">
      {{ creatingDraft ? '正在创建草稿' : '基于此版本开始修改' }}
    </button>
    <button v-else type="button" :class="$style.link" @click="emit('backToVersions')">返回版本演进</button>
    <template v-if="layoutText">
      <span :class="$style.sep" />
      <span :class="store.layoutStatus.value === 'error' ? $style.error : $style.success">{{ layoutText }}</span>
      <!-- 照参考 Canvas：布局保存失败可重试，重新排队提交当前坐标 -->
      <button v-if="store.layoutStatus.value === 'error'" type="button" :class="$style.link" @click="store.scheduleLayoutSave()">重试</button>
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
