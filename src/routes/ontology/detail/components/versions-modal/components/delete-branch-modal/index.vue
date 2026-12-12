<script setup lang="ts">
import { computed, ref } from 'vue'
import * as versionsApi from '@/http/ontology/versions'
import type { VersionNode } from '@/interfaces/ontology/model'

/** 删除叶子草稿 / 试跑分支。发布版与非叶子节点后端会拒绝，前端不再给入口。 */
defineOptions({ name: 'OntologyVersionDeleteModal' })

const props = defineProps<{ ontologyId: number; node: VersionNode | null }>()
const emit = defineEmits<{ deleted: [node: VersionNode]; 'update:node': [value: VersionNode | null] }>()

const open = computed({
  get: () => props.node !== null,
  set: (value: boolean) => { if (!value) emit('update:node', null) },
})

const deleting = ref(false)
const error = ref<string | null>(null)

async function submit() {
  const node = props.node
  if (!node || deleting.value) return
  deleting.value = true
  error.value = null
  try {
    await versionsApi.deleteVersion(props.ontologyId, node.id)
    emit('deleted', node)
    emit('update:node', null)
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : '删除失败'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    class="ag-confirm-modal"
    :title="`删除叶子分支 ${node?.version_number ?? ''}`"
    description="该草稿或试跑快照及其隔离试跑数据将被永久删除，版本编号不会复用。"
    :close="!deleting"
    :dismissible="!deleting"
    :ui="{ footer: 'justify-end' }"
  >
    <template #body>
      <p v-if="error" :class="$style.error" role="alert">{{ error }}</p>
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="deleting" @click="emit('update:node', null)" />
      <UButton label="删除此分支" color="error" :loading="deleting" :disabled="deleting" @click="submit" />
    </template>
  </UModal>
</template>

<style module>
.error {
  margin: 0;
  color: var(--status-error);
  font-size: var(--fs-sm);
}
</style>
