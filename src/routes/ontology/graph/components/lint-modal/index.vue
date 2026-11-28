<script setup lang="ts">
import { computed, ref } from 'vue'
import { lintStructure } from '../../lint'
import type { ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyLintModal' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: []; focus: [ref: ElementRef] }>()

const open = ref(true)
const issues = computed(() => lintStructure(props.workspace.structure.value))
const errors = computed(() => issues.value.filter((issue) => issue.severity === 'error').length)
const warnings = computed(() => issues.value.length - errors.value)
</script>

<template>
  <UModal v-model:open="open" title="结构校验" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <p :class="$style.summary">
        {{ issues.length === 0 ? '未发现问题' : `${errors} 个错误 · ${warnings} 个警告` }}
      </p>
      <p v-if="issues.length === 0" :class="$style.empty">主键、关系两端、计算属性与动作绑定都正常</p>
      <div v-else :class="$style.list">
        <button
          v-for="issue in issues"
          :key="issue.id"
          type="button"
          :class="$style.issue"
          @click="emit('focus', { kind: issue.targetKind, id: issue.targetId })"
        >
          <span :class="[$style.dot, issue.severity === 'error' ? $style.dotError : $style.dotWarning]" aria-hidden="true" />
          <span :class="$style.message">{{ issue.message }}</span>
          <span :class="$style.target">{{ issue.targetLabel }}</span>
        </button>
      </div>
    </template>
    <template #footer>
      <UButton label="关闭" color="neutral" variant="outline" @click="emit('close')" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
