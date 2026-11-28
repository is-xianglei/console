<script setup lang="ts">
import { computed } from 'vue'
import type { GraphWorkspaceStore } from '../../store'
import type { ElementKind } from '../../model'

defineOptions({ name: 'OntologyGraphHeader' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{
  back: []
  mapping: []
  validate: []
  save: []
  openList: [kind: Exclude<ElementKind, 'sentinel'>]
}>()

const store = props.workspace

const versionLabel = computed(() => {
  const mode = store.mode.value
  const prefix = store.isRuntime.value
    ? '当前发布'
    : mode === 'draft'
      ? '草稿'
      : mode === 'trial'
        ? '试跑'
        : mode === 'archived'
          ? '已归档'
          : '历史发布'
  return `${prefix} ${store.workspace.value?.version ?? ''}`.trim()
})

const dotTone = computed(() => {
  if (store.editable.value) return 'dotDraft'
  if (store.isRuntime.value) return ''
  return 'dotReadonly'
})

const stats = computed(() => [
  { kind: 'object' as const, label: '对象', count: store.counts.value.object },
  { kind: 'link' as const, label: '关系', count: store.counts.value.link },
  { kind: 'action' as const, label: '动作', count: store.counts.value.action },
  { kind: 'function' as const, label: '函数', count: store.counts.value.function },
])

const saveHint = computed(() => {
  if (store.saveStatus.value === 'saved') return { text: '已保存', tone: '' }
  if (store.saveStatus.value === 'conflict') return { text: '保存冲突', tone: 'saveMetaConflict' }
  if (store.saveStatus.value === 'error') return { text: store.saveError.value || '保存失败', tone: 'saveMetaError' }
  if (store.dirty.value) return { text: '有未保存修改', tone: '' }
  return null
})
</script>

<template>
  <header :class="$style.header">
    <button type="button" :class="$style.back" aria-label="返回本体详情" @click="emit('back')">
      <i class="icon icon-arrow-left" />
    </button>
    <span :class="$style.title">{{ store.ontology.value?.name ?? '本体图谱' }}</span>
    <span :class="$style.version">
      <span :class="[$style.dot, dotTone && $style[dotTone]]" aria-hidden="true" />
      {{ versionLabel }}
    </span>

    <div :class="$style.stats">
      <button
        v-for="item in stats"
        :key="item.kind"
        type="button"
        :class="$style.stat"
        :aria-label="`查看${item.label}，共 ${item.count} 个`"
        @click="emit('openList', item.kind)"
      >
        {{ item.label }} <span :class="$style.statCount">{{ item.count }}</span>
      </button>
    </div>

    <span :class="$style.spacer" />

    <div :class="$style.actions">
      <span v-if="saveHint" :class="[$style.saveMeta, saveHint.tone && $style[saveHint.tone]]">{{ saveHint.text }}</span>
      <UButton icon="i-lucide-database" label="数据映射" color="neutral" variant="outline" size="sm" @click="emit('mapping')" />
      <UButton icon="i-lucide-shield-check" label="校验" color="neutral" variant="outline" size="sm" @click="emit('validate')" />
      <UButton
        icon="i-lucide-save"
        label="保存"
        size="sm"
        :loading="store.saveStatus.value === 'saving'"
        :disabled="!store.editable.value || !store.dirty.value"
        @click="emit('save')"
      />
    </div>
  </header>
</template>

<style module src="./index.module.css"></style>
