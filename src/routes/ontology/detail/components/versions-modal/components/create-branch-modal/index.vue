<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as versionsApi from '@/http/ontology/versions'
import type { VersionNode } from '@/interfaces/ontology/model'

/** 从某个版本创建草稿。历史发布上叫「创建恢复草稿」：完整复制该历史快照，以当前发布作验证基线，正式环境不动。 */
defineOptions({ name: 'OntologyVersionCreateModal' })

const props = defineProps<{
  ontologyId: number
  source: VersionNode | null
  /** 该版本是不是历史发布（不是当前发布） */
  recovery: boolean
  /** 当前发布 ID：恢复草稿以它作验证基线 */
  currentReleaseId: number | null
}>()

const emit = defineEmits<{ created: [node: VersionNode]; 'update:source': [node: VersionNode | null] }>()

const open = computed({
  get: () => props.source !== null,
  set: (value: boolean) => { if (!value) emit('update:source', null) },
})

const label = ref('')
const description = ref('')
const saving = ref(false)
const error = ref<string | null>(null)

watch(() => props.source, (node) => {
  if (!node) return
  label.value = ''
  description.value = ''
  error.value = null
})

const title = computed(() => {
  const node = props.source
  if (!node) return '创建新版本'
  return props.recovery ? `从 ${node.version_number} 创建恢复草稿` : `从 ${node.version_number} 创建完整分支`
})

async function submit() {
  const node = props.source
  if (!node || saving.value) return
  saving.value = true
  error.value = null
  try {
    const created = await versionsApi.createDraft(props.ontologyId, node.id, {
      version_label: label.value.trim() || undefined,
      description: description.value.trim() || undefined,
      ...(props.recovery
        ? { recovery_mode: 'current_release_trial' as const, expected_current_release_id: props.currentReleaseId ?? undefined }
        : {}),
    })
    emit('created', created)
    emit('update:source', null)
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : '创建版本失败'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :close="!saving"
    :dismissible="!saving"
    :ui="{ content: 'sm:max-w-md', footer: 'justify-end' }"
  >
    <template #body>
      <div :class="$style.form">
        <!-- 照参考：两个输入框只用 placeholder，不加字段标签 -->
        <UInput v-model="label" placeholder="分支标签（可选）" aria-label="分支标签" class="w-full" :disabled="saving" />
        <UTextarea v-model="description" :rows="3" placeholder="本次变化目标（可选）" aria-label="本次变化目标" class="w-full" :disabled="saving" />
        <p v-if="error" :class="$style.error" role="alert">{{ error }}</p>
      </div>
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="saving" @click="emit('update:source', null)" />
      <UButton
        :label="recovery ? '创建恢复草稿' : '创建分支'"
        :loading="saving"
        :disabled="saving"
        @click="submit"
      />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
