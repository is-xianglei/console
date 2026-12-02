<script setup lang="ts">
import { computed, ref } from 'vue'
import { lintStructure, type LintIssue } from '../../lint'
import { kindLabel, type ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyLintBadge' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{ focus: [ref: ElementRef] }>()

/**
 * 实时校验徽标（照参考 Header LintBadge）：通过时只显示盾牌；有问题显示「N 错误 M 警告」，
 * 草稿态点开下拉列表、点条目跳到对应元素，只读态只显示计数。
 */
const open = ref(false)
const issues = computed(() => lintStructure(props.workspace.structure.value))
const errors = computed(() => issues.value.filter((issue) => issue.severity === 'error').length)
const warnings = computed(() => issues.value.length - errors.value)
const summary = computed(() => `模型校验：${errors.value} 个错误，${warnings.value} 个警告`)

function jump(issue: LintIssue) {
  open.value = false
  emit('focus', { kind: issue.targetKind, id: issue.targetId })
}
</script>

<template>
  <UTooltip v-if="issues.length === 0" text="模型校验通过">
    <span :class="$style.pass" role="img" aria-label="模型校验通过">
      <UIcon name="i-lucide-shield-check" />
    </span>
  </UTooltip>

  <span
    v-else-if="!workspace.editable.value"
    :class="[$style.badge, errors > 0 ? $style.badgeError : $style.badgeWarning]"
    :title="summary"
    role="status"
    :aria-label="summary"
  >
    <UIcon name="i-lucide-triangle-alert" />
    <span v-if="errors > 0">{{ errors }} 错误</span>
    <span v-if="warnings > 0">{{ warnings }} 警告</span>
  </span>

  <UPopover v-else v-model:open="open" :content="{ align: 'end' }">
    <button
      type="button"
      :class="[$style.badge, $style.badgeButton, errors > 0 ? $style.badgeError : $style.badgeWarning]"
      title="模型校验问题，点击查看"
      :aria-label="`${summary}，点击查看`"
    >
      <UIcon name="i-lucide-triangle-alert" />
      <span v-if="errors > 0">{{ errors }} 错误</span>
      <span v-if="warnings > 0">{{ warnings }} 警告</span>
    </button>

    <template #content>
      <div :class="$style.panel">
        <div :class="$style.panelHead">模型校验 · {{ errors }} 个错误，{{ warnings }} 个警告</div>
        <div :class="$style.list">
          <button v-for="issue in issues" :key="issue.id" type="button" :class="$style.issue" @click="jump(issue)">
            <span :class="$style.issueHead">
              <span :class="[$style.dot, issue.severity === 'error' ? $style.dotError : $style.dotWarning]" aria-hidden="true" />
              <span :class="$style.target">{{ issue.targetLabel }}</span>
              <span :class="$style.kind">{{ kindLabel(issue.targetKind) }}</span>
            </span>
            <span :class="$style.message">{{ issue.message }}</span>
          </button>
        </div>
      </div>
    </template>
  </UPopover>
</template>

<style module src="./index.module.css"></style>
