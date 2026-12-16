<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { listRoles, updateWorkspaceMemberRole } from '@/http/workspace'
import type { RoleDetail, WorkspaceMemberDetailResponse } from '@/interfaces/workspace/model'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ member: WorkspaceMemberDetailResponse; disabled?: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const auth = useAuthStore()
const open = ref(false)
const busy = ref(false)
const error = ref('')
const roles = ref<RoleDetail[]>([])
const selected = ref<string[]>([])
const label = computed(() => props.member.roles.map(role => role.name).join('、') || '未分配角色')
const canAssign = computed(() => props.member.joined_at && auth.currentWorkspace?.permission_codes?.includes('role.manage'))
let generation = 0
watch(() => [auth.currentWorkspaceId, props.member.id], () => {
  generation++
  open.value = false
  busy.value = false
})

async function edit() {
  const current = ++generation
  selected.value = props.member.roles.map(role => String(role.id))
  roles.value = []
  error.value = ''
  open.value = true
  busy.value = true
  try {
    const items = await listRoles(props.member.workspace_id)
    if (current === generation) roles.value = items
  } catch (cause) {
    if (current === generation) error.value = cause instanceof Error ? cause.message : '角色加载失败'
  } finally {
    if (current === generation) busy.value = false
  }
}

async function save() {
  if (busy.value || !roles.value.length) return
  const current = generation
  busy.value = true
  error.value = ''
  try {
    await updateWorkspaceMemberRole(props.member.workspace_id, props.member.user_id, { role_ids: selected.value.map(Number) })
    if (current !== generation) return
    open.value = false
    emit('saved')
    if (props.member.user_id === auth.state.user?.id) await auth.loadWorkspaces()
  } catch (cause) {
    if (current === generation) error.value = cause instanceof Error ? cause.message : '授权失败'
  } finally {
    if (current === generation) busy.value = false
  }
}
</script>

<template>
  <UButton v-if="canAssign" class="max-w-52" truncate color="neutral" variant="outline" trailing-icon="i-lucide-chevron-down"
    :disabled="disabled" :label="label" :aria-label="'分配角色给 ' + member.username" @click="edit" />
  <span v-else class="text-muted text-sm">{{ label }}</span>
  <UModal v-model:open="open" :title="'分配角色 · ' + (member.full_name || member.username)"
    description="可多选，权限合并生效。清空后该成员将失去当前工作区的全部业务权限。" :dismissible="!busy" :close="!busy">
    <template #body>
      <UAlert v-if="error" :description="error" color="error" variant="soft" class="mb-3" />
      <USkeleton v-if="busy && !roles.length" class="h-16" />
      <UCheckboxGroup v-else v-model="selected" :disabled="busy" :items="roles.map(role => ({ label: role.name, value: String(role.id), description: role.description }))" />
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="busy" @click="open = false" />
      <UButton label="保存分配" :disabled="!roles.length" :loading="busy" @click="save" />
    </template>
  </UModal>
</template>
