<script setup lang="ts">
import type { FormError } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables'
import { computed, reactive, ref } from 'vue'
import type { WorkspaceMemberDetailResponse } from '@/interfaces/workspace/model'
import MemberRoles from '@/components/member-roles/index.vue'
import { useAuthStore } from '@/stores/auth'
import { useWorkspacesStore } from '@/stores/workspaces'

defineOptions({ name: 'WorkspaceMemberPanel' })

const props = withDefaults(defineProps<{ disabled?: boolean }>(), {
  disabled: false,
})
const authStore = useAuthStore()
const workspacesStore = useWorkspacesStore()
const toast = useToast()
const inviteOpen = ref(false)
const inviting = ref(false)
const pendingRemove = ref<WorkspaceMemberDetailResponse | null>(null)
const removing = ref(false)
const error = ref('')
const inviteForm = reactive({ email: '' })
const currentUserId = computed(() => authStore.state.user?.id ?? null)
const actionDisabled = computed(() => props.disabled || workspacesStore.state.mutating)
const permissions = computed(() => authStore.currentWorkspace?.permission_codes ?? [])
const canInvite = computed(() => permissions.value.includes('member.invite'))
const removeDescription = computed(() => (
  pendingRemove.value
    ? `将「${pendingRemove.value.full_name || pendingRemove.value.username}」从当前工作区移除，该成员将立即失去当前工作区访问权限。`
    : ''
))

function showBlockingError(message: string) {
  toast.add({ title: message, color: 'error', icon: 'i-lucide-circle-alert' })
}

function initials(member: WorkspaceMemberDetailResponse) {
  return (member.full_name || member.username).slice(0, 1).toUpperCase()
}

function validateInvite(values: Partial<typeof inviteForm>): FormError[] {
  if (!values.email?.trim()) return [{ name: 'email', message: '请输入成员邮箱' }]
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
    return [{ name: 'email', message: '请输入有效的邮箱' }]
  }
  return []
}

function openInvite() {
  if (actionDisabled.value) return
  inviteForm.email = ''
  error.value = ''
  inviteOpen.value = true
}

async function refreshAuthWorkspaces() {
  await authStore.loadWorkspaces()
}

async function onInvite() {
  if (inviting.value || actionDisabled.value) return
  inviting.value = true
  error.value = ''
  const message = await workspacesStore.inviteMember({
    email: inviteForm.email.trim(),
  })
  if (!message) await refreshAuthWorkspaces()
  inviting.value = false
  if (message) {
    error.value = message
    return
  }
  inviteOpen.value = false
  toast.add({ title: '邀请已发送', color: 'success', icon: 'i-lucide-mail-check' })
}

function canRemove(member: WorkspaceMemberDetailResponse) {
  if (member.user_id === currentUserId.value || !permissions.value.includes('member.remove')) return false
  return !member.roles.some(role => role.is_system) || permissions.value.includes('role.manage')
}

async function onRemove() {
  const member = pendingRemove.value
  if (!member || removing.value || actionDisabled.value) return
  removing.value = true
  error.value = ''
  const message = await workspacesStore.removeMember(member.user_id)
  if (!message) await refreshAuthWorkspaces()
  removing.value = false
  if (message) {
    showBlockingError(message)
    return
  }
  pendingRemove.value = null
  toast.add({ title: '成员已移除', color: 'success', icon: 'i-lucide-user-minus' })
}
</script>

<template>
  <section :class="$style.group" aria-labelledby="workspace-members-title">
    <header :class="$style.groupHeader">
      <h3 id="workspace-members-title" :class="$style.groupTitle">
        成员
        <span :class="$style.count">{{ workspacesStore.state.members.length }}</span>
      </h3>
      <UButton
        v-if="canInvite"
        icon="i-lucide-user-plus"
        label="邀请成员"
        :disabled="actionDisabled"
        @click="openInvite"
      />
    </header>

    <UAlert
      v-if="error"
      :class="$style.feedback"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :description="error"
    />

    <UCard v-if="permissions.includes('member.read')" :ui="{ body: 'py-0 sm:py-0' }">
      <ul v-if="workspacesStore.state.loading" :class="$style.rows" aria-busy="true">
        <li v-for="index in 3" :key="index" :class="$style.row">
          <USkeleton class="size-8 rounded-full" />
          <div :class="$style.rowMain">
            <USkeleton class="h-4 w-32" />
            <USkeleton class="h-4 w-48" />
          </div>
        </li>
      </ul>
      <UEmpty
        v-else-if="!workspacesStore.state.members.length"
        variant="naked"
        icon="i-lucide-users"
        title="暂无成员"
      />
      <ul v-else :class="$style.rows">
        <li
          v-for="member in workspacesStore.state.members"
          :key="member.id"
          :class="$style.row"
        >
          <UAvatar
            :src="member.avatar_url || undefined"
            :alt="member.full_name || member.username"
            :text="initials(member)"
            size="md"
          />
          <div :class="$style.rowMain">
            <span :class="$style.rowTitle">
              {{ member.full_name || member.username }}
              <span v-if="member.user_id === currentUserId" :class="$style.self">我</span>
              <UBadge size="xs" v-if="!member.joined_at" label="待接受" color="warning" variant="soft" />
            </span>
            <span :class="$style.rowMeta">{{ member.email }}</span>
          </div>
          <div :class="[$style.rowActions, $style.editableActions]">
            <MemberRoles :member="member" :disabled="actionDisabled" @saved="workspacesStore.reloadMembers()" />
            <span v-if="permissions.includes('member.remove')" :class="$style.removeSlot">
              <UButton
                v-if="canRemove(member)"
                color="neutral"
                variant="ghost"
                label="移除"
                :disabled="actionDisabled"
                :aria-label="`移除 ${member.username}`"
                @click="pendingRemove = member"
              />
            </span>
          </div>
        </li>
      </ul>
    </UCard>

    <UModal
      v-model:open="inviteOpen"
      title="邀请工作区成员"
      description="请将工作区 ID 告知对方。接受邀请后需另行分配角色。"
      :close="!inviting"
      :dismissible="!inviting"
    >
      <template #body>
        <UForm
          id="workspace-invite-form"
          :state="inviteForm"
          :validate="validateInvite"
          :disabled="inviting"
          :class="$style.inviteForm"
          @submit="onInvite"
        >
          <UFormField label="用户邮箱" name="email" required>
            <UInput v-model="inviteForm.email" class="w-full" type="email" autocomplete="email" />
          </UFormField>
        </UForm>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          label="取消"
          :disabled="inviting"
          @click="inviteOpen = false"
        />
        <UButton
          type="submit"
          form="workspace-invite-form"
          icon="i-lucide-send"
          label="发送邀请"
          :loading="inviting"
        />
      </template>
    </UModal>

    <UModal
      :open="Boolean(pendingRemove)"
      title="移除工作区成员"
      :description="removeDescription"
      :close="!removing"
      :dismissible="!removing"
      @update:open="(open) => { if (!open && !removing) pendingRemove = null }"
    >
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          label="取消"
          :disabled="removing"
          @click="pendingRemove = null"
        />
        <UButton color="error" label="确认移除" :loading="removing" @click="onRemove" />
      </template>
    </UModal>
  </section>
</template>

<style module src="./index.module.css"></style>
