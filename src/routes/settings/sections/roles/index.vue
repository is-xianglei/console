<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { deleteRole, listPermissions, listRoles, saveRole } from '@/http/workspace'
import type { PermissionPoint, RoleDetail } from '@/interfaces/workspace/model'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const toast = useToast()
const roles = ref<RoleDetail[]>([])
const catalog = ref<PermissionPoint[]>([])
const busy = ref(false)
const error = ref('')
const dialogError = ref('')
const editing = ref<RoleDetail>()
const open = ref(false)
const removing = ref(false)
const search = ref('')
const form = reactive({ name: '', description: '', permission_codes: [] as string[] })
const groups = computed(() => {
  const result = new Map<string, PermissionPoint[]>()
  const query = search.value.trim().toLowerCase()
  for (const item of catalog.value) {
    if (!item.delegable && !editing.value?.is_system) continue
    if (!(item.name + item.code + item.category).toLowerCase().includes(query)) continue
    const group = result.get(item.category) ?? []
    group.push(item)
    result.set(item.category, group)
  }
  return Array.from(result.entries())
})
let generation = 0
async function load() {
  const id = auth.currentWorkspaceId
  const current = ++generation
  open.value = removing.value = false
  roles.value = []
  catalog.value = []
  error.value = ''
  if (!id) return
  busy.value = true
  try {
    const [items, points] = await Promise.all([listRoles(id), listPermissions(id)])
    if (current !== generation) return
    roles.value = items
    catalog.value = points
  } catch (cause) {
    if (current === generation) error.value = cause instanceof Error ? cause.message : '角色加载失败'
  } finally {
    if (current === generation) busy.value = false
  }
}
watch(() => auth.currentWorkspaceId, load, { immediate: true })

function edit(role?: RoleDetail, remove = false) {
  editing.value = role
  form.name = role?.name ?? ''
  form.description = role?.description ?? ''
  form.permission_codes = [...(role?.permission_codes ?? [])]
  search.value = dialogError.value = ''
  removing.value = remove
  open.value = !remove
}

async function submit() {
  const id = auth.currentWorkspaceId
  const current = generation
  if (busy.value || !id || editing.value?.is_system || !form.name.trim()) return
  busy.value = true
  dialogError.value = ''
  try {
    if (removing.value && editing.value) await deleteRole(id, editing.value.id)
    else await saveRole(id, editing.value?.id, form)
    if (current !== generation) return
    toast.add({ title: removing.value ? '角色已删除' : '角色已保存', color: 'success' })
    await Promise.all([load(), auth.loadWorkspaces()])
  } catch (cause) {
    if (current === generation) dialogError.value = cause instanceof Error ? cause.message : '操作失败'
  } finally {
    if (current === generation) busy.value = false
  }
}
</script>

<template>
  <section class="space-y-5">
    <header class="flex items-center justify-between gap-3">
      <div>
        <h2 class="font-semibold text-highlighted">角色管理</h2>
        <p class="text-sm text-muted mt-1">{{ auth.currentWorkspace?.display_name }} · 角色仅在此工作区生效</p>
      </div>
      <UButton icon="i-lucide-plus" label="创建角色" :disabled="busy || !catalog.length" @click="edit()" />
    </header>
    <UAlert v-if="error" color="error" variant="soft" :description="error" :actions="[{ label: '重试', onClick: load }]" />
    <USkeleton v-if="busy && !roles.length" class="h-24" />
    <UCard v-else-if="roles.length" :ui="{ body: 'py-0 sm:py-0 divide-y divide-default' }">
      <div v-for="role in roles" :key="role.id" class="flex flex-wrap items-center gap-3 py-4">
        <UIcon :name="role.is_system ? 'i-lucide-shield-check' : 'i-lucide-users-round'" class="size-5 text-primary" />
        <div class="min-w-32 flex-1 break-words">
          <strong class="text-sm">{{ role.name }}</strong>
          <UBadge v-if="role.is_system" color="neutral" variant="subtle" class="ml-2" label="系统内置" />
          <p class="text-muted text-sm">{{ role.permission_codes.length }} 项权限 {{ role.description }}</p>
        </div>
        <UButton color="neutral" variant="ghost" :label="role.is_system ? '查看' : '编辑'" :disabled="busy" @click="edit(role)" />
        <UButton v-if="!role.is_system" color="error" variant="ghost" label="删除" :disabled="busy" @click="edit(role, true)" />
      </div>
    </UCard>
    <UButton to="/settings/workspaces" label="前往成员列表分配角色" variant="link" trailing-icon="i-lucide-arrow-right" />
    <UModal v-model:open="open" :title="editing?.is_system ? 'Admin 权限' : editing ? '编辑角色' : '创建角色'"
      :ui="{ content: 'max-w-2xl' }" :close="!busy" :dismissible="!busy">
      <template #body>
        <UForm id="role-form" :state="form" class="space-y-4" @submit="submit">
          <UFormField label="角色名称" required><UInput v-model="form.name" class="w-full" :disabled="busy || editing?.is_system" required :maxlength="100" placeholder="例如 数据分析师" /></UFormField>
          <UFormField label="说明"><UInput v-model="form.description" class="w-full" :disabled="busy || editing?.is_system" :maxlength="500" /></UFormField>
          <UInput v-model="search" icon="i-lucide-search" class="w-full" placeholder="搜索权限名称或编码" aria-label="搜索权限" />
          <p v-if="!groups.length" class="text-muted text-sm">没有匹配的权限</p>
          <fieldset v-for="[category, items] in groups" :key="category" class="border-t border-default pt-2">
            <legend class="pr-3 font-medium text-sm">{{ category }}</legend>
            <div class="grid gap-3 sm:grid-cols-2">
              <UCheckbox v-for="point in items" :key="point.code" :label="point.name" :description="point.code"
                :disabled="busy || editing?.is_system" :model-value="form.permission_codes.includes(point.code)"
                @update:model-value="checked => form.permission_codes = checked ? [...form.permission_codes, point.code] : form.permission_codes.filter(code => code !== point.code)" />
            </div>
          </fieldset>
        </UForm>
      </template>
      <template #footer>
        <div class="flex-1 text-sm" :class="dialogError ? 'text-error' : 'text-muted'">{{ dialogError || '已选 ' + form.permission_codes.length + ' 项权限' }}</div>
        <UButton color="neutral" variant="outline" label="关闭" :disabled="busy" @click="open = false" />
        <UButton v-if="!editing?.is_system" type="submit" form="role-form" :disabled="!form.name.trim()" :loading="busy" label="保存" />
      </template>
    </UModal>
    <UModal v-model:open="removing" title="删除角色" :description="'删除「' + editing?.name + '」将同时撤销所有成员通过该角色获得的权限。'" :close="!busy" :dismissible="!busy">
      <template #footer>
        <span class="text-sm text-error flex-1">{{ dialogError }}</span>
        <UButton label="取消" color="neutral" variant="outline" :disabled="busy" @click="removing = false" />
        <UButton label="确认删除" color="error" :loading="busy" @click="submit" />
      </template>
    </UModal>
  </section>
</template>
