<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from 'vue'
import type { DropdownMenuItem, FormError } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables'
import { useRoute, useRouter } from 'vue-router'
import WorkspaceSelector from '@/components/workspace-selector/index.vue'
import { WORKBENCH_APPS } from '@/constants'
import { createApplicationDevelopmentSession } from '@/http/applications'
import type { CustomWorkbenchApp, Session } from '@/interfaces'
import { useConsoleStore } from '@/stores/console'
import { useTeamsStore } from '@/stores/teams'
import { useWorkbenchAppsStore } from '@/stores/workbench-apps'
import { parseShareIdList } from '@/utils/session-share'
import CreateAppDialog from '../create-app-dialog/index.vue'
import SidebarDialog from '../sidebar-dialog/index.vue'
import SidebarSection from '../sidebar-section/index.vue'
import SidebarSessionRow from '../sidebar-session-row/index.vue'

defineOptions({ name: 'SessionSidebar' })

const emit = defineEmits<{ navigate: [] }>()
const router = useRouter()
const route = useRoute()
const toast = useToast()
const consoleStore = useConsoleStore()
const teamsStore = useTeamsStore()
const workbenchApps = useWorkbenchAppsStore()
const { state, selectSession, newSession, openApp, renameSession, deleteSessions } = consoleStore
const panelId = useId()

const appsOpen = ref(true)
const generalOpen = ref(true)
const createOpen = ref(false)
const expandedApps = ref(new Set<string>())
const managing = ref<'apps' | 'general' | null>(null)
const selected = ref(new Set<string>())
const editingId = ref<string | null>(null)
const editingText = ref('')
const deleteConfirmOpen = ref(false)
const pendingDelete = ref<{ sessionIds: string[]; appIds: string[]; appName?: string } | null>(null)
const deleting = ref(false)
const sharingSession = ref<Session | null>(null)
const sharing = ref(false)
const shareForm = reactive({
  visibility: 'private' as 'private' | 'workspace' | 'public',
  users: '', departments: '', groups: '',
})
const visibilityItems = [
  { value: 'private', label: '仅自己' },
  { value: 'workspace', label: '当前工作区' },
  { value: 'public', label: '公开' },
]

const generalSessions = computed(() => state.sessions.filter((session) => !session.appId))
const appGroups = computed(() => {
  const definitions = [
    ...workbenchApps.apps.map((app) => ({ id: app.id, name: app.name, icon: 'boxes', status: null })),
    ...WORKBENCH_APPS.filter((app) => !workbenchApps.hiddenAppIds.includes(app.id))
      .map((app) => ({ id: app.id, name: app.name, icon: app.icon, status: app.status })),
  ]
  const groups = definitions.map((app) => ({
    ...app, available: true, sessions: state.sessions.filter((session) => session.appId === app.id),
  }))
  const known = new Set(groups.map((group) => group.id))
  const remaining = state.sessions.filter((session) => session.appId && !known.has(session.appId))
  if (remaining.length) {
    groups.push({ id: 'other', name: '其他应用会话', icon: 'blocks', status: null, available: false, sessions: remaining })
  }
  return groups
})

function canDeleteSession(session: Session) {
  return !session.readOnly && !(session.id === state.activeSessionId && state.busy && !/^\d+$/.test(session.id))
}
const selectableApps = computed(() => workbenchApps.scope
  ? appGroups.value.filter((app) => app.available && app.sessions.every(canDeleteSession))
  : [])
const selectableGeneral = computed(() => generalSessions.value.filter(canDeleteSession))
const selectable = computed(() => (managing.value === 'apps' ? selectableApps.value : selectableGeneral.value).map((item) => item.id))
const allSelected = computed(() => selectable.value.length > 0 && selectable.value.every((id) => selected.value.has(id)))
const selectionCount = computed(() => selectable.value.filter((id) => selected.value.has(id)).length)
const activeGroupId = computed(() => {
  if (!state.activeAppId) return null
  return appGroups.value.some((group) => group.id === state.activeAppId) ? state.activeAppId : 'other'
})

watch(() => [...new Set(state.sessions.map((session) => session.teamDefinitionId).filter((id): id is number => id != null))], (ids) => {
  for (const id of ids) void teamsStore.resolveTeamName(id)
}, { immediate: true })

watch(activeGroupId, (id) => {
  if (id) expandedApps.value.add(id)
}, { immediate: true })

watch(() => workbenchApps.scope, () => {
  expandedApps.value.clear()
  exitManage()
  createOpen.value = false
  deleteConfirmOpen.value = false
  sharingSession.value = null
})

function teamLabel(teamId: number | null | undefined) {
  if (teamId == null) return undefined
  const name = teamsStore.teamName(teamId)
  return name === null ? 'Team 已删除' : `Team · ${name ?? teamId}`
}

function toggleApp(id: string) {
  if (expandedApps.value.has(id)) expandedApps.value.delete(id)
  else expandedApps.value.add(id)
}

function navigateToChat() {
  void router.push({ name: 'chat', params: state.activeSessionId ? { sessionId: state.activeSessionId } : {} })
  emit('navigate')
}

function onItemClick(session: Session) {
  if (managing.value === 'general' && !session.appId) {
    toggleSelect(session.id)
    return
  }
  selectSession(session.id)
  navigateToChat()
}

function onOpenApp(appId: string) {
  if (workbenchApps.apps.some((app) => app.id === appId) && !state.sessions.some((session) => session.appId === appId)) {
    onNewAppSession(appId)
    return
  }
  expandedApps.value.add(appId)
  openApp(appId)
  navigateToChat()
}

function onNewSession() {
  exitManage()
  generalOpen.value = true
  newSession()
  navigateToChat()
}

async function onNewAppSession(appId: string) {
  exitManage()
  appsOpen.value = true
  expandedApps.value.add(appId)

  const app = workbenchApps.apps.find((item) => item.id === appId)
  if (app?.applicationId == null) {
    newSession(appId)
    navigateToChat()
    return
  }

  try {
    const session = await createApplicationDevelopmentSession(app.applicationId)
    const loaded = await consoleStore.reloadConsole(String(session.id))
    if (!loaded) throw new Error('应用开发会话加载失败')
  } catch (error) {
    toast.add({
      title: '应用开发会话创建失败',
      description: error instanceof Error ? error.message : '请稍后重试。',
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
    return
  }
  navigateToChat()
}

function onAppCreated(app: CustomWorkbenchApp) {
  onNewAppSession(app.id)
}

function replaceActiveChatRoute() {
  if (route.name !== 'chat') return
  void router.replace({ name: 'chat', params: state.activeSessionId ? { sessionId: state.activeSessionId } : {} })
}

function exitManage() {
  managing.value = null
  selected.value.clear()
  editingId.value = null
}

function toggleManage(section: 'apps' | 'general') {
  if (managing.value === section) {
    exitManage()
    return
  }
  exitManage()
  managing.value = section
  if (section === 'apps') appsOpen.value = true
  else generalOpen.value = true
}

function toggleSelect(id: string) {
  if (!selectable.value.includes(id)) return
  if (selected.value.has(id)) selected.value.delete(id)
  else selected.value.add(id)
}

function toggleSelectAll() {
  selected.value = allSelected.value ? new Set() : new Set(selectable.value)
}

function requestDelete(ids: string[]) {
  if (!ids.length || state.sessions.some((session) => ids.includes(session.id) && !canDeleteSession(session))) return
  pendingDelete.value = { sessionIds: ids, appIds: [] }
  deleteConfirmOpen.value = true
}

function requestBatchDelete() {
  const ids = selectable.value.filter((id) => selected.value.has(id))
  if (!ids.length) return
  if (managing.value === 'general') {
    requestDelete(ids)
    return
  }
  const groups = selectableApps.value.filter((app) => ids.includes(app.id))
  pendingDelete.value = {
    appIds: ids,
    sessionIds: groups.flatMap((app) => app.sessions.map((session) => session.id)),
    appName: groups.length === 1 ? groups[0]?.name : undefined,
  }
  deleteConfirmOpen.value = true
}

const deleteTitle = computed(() => {
  const target = pendingDelete.value
  if (target?.appName) return `删除「${target.appName}」？`
  if (target?.appIds.length) return `删除 ${target.appIds.length} 个应用？`
  return (target?.sessionIds.length ?? 0) > 1 ? `删除 ${target?.sessionIds.length} 条会话？` : '删除会话？'
})
const deleteDescription = computed(() => {
  const target = pendingDelete.value
  if (target?.appIds.length) {
    const appImpact = '所选应用将从当前浏览器的工作区侧栏移除。'
    const sessionImpact = target.sessionIds.length ? `同时删除其下全部 ${target.sessionIds.length} 条会话。删除后无法恢复。` : ''
    return appImpact + sessionImpact
  }
  return '删除后无法恢复。'
})

function startRename(session: Session) {
  if (session.readOnly) return
  editingId.value = session.id
  editingText.value = session.title
}

function commitRename() {
  const id = editingId.value
  if (!id) return
  editingId.value = null
  void renameSession(id, editingText.value)
}

async function confirmDelete() {
  const target = pendingDelete.value
  if (!target || deleting.value) return
  const scope = workbenchApps.scope
  const activeBefore = state.activeSessionId
  deleting.value = true
  try {
    const ok = await deleteSessions(target.sessionIds, target.appIds)
    if (scope !== workbenchApps.scope) return
    if (!ok) {
      toast.add({ title: '删除失败', description: target.appIds.length ? '应用会话可能已发生变化，请刷新后重试。' : '请检查会话权限或稍后重试。', color: 'error' })
      return
    }
    if (state.activeSessionId !== activeBefore) replaceActiveChatRoute()
    if (target.appIds.length) workbenchApps.removeApps(target.appIds, target.sessionIds)
    deleteConfirmOpen.value = false
    exitManage()
    toast.add({ title: target.appIds.length ? '应用已删除' : '会话已删除', color: 'success' })
  } catch {
    deleteConfirmOpen.value = false
    toast.add({ title: '应用未能移除', description: target.sessionIds.length ? '关联会话已删除。请检查浏览器存储设置后重新移除应用。' : '请检查浏览器存储设置后重试。', color: 'error' })
  } finally {
    deleting.value = false
  }
}

function openShare(session: Session) {
  if (session.readOnly) return
  sharingSession.value = session
  shareForm.visibility = session.visibility ?? 'private'
  shareForm.users = (session.sharedWith ?? []).join(', ')
  shareForm.departments = (session.sharedWithDepartments ?? []).join(', ')
  shareForm.groups = (session.sharedWithGroups ?? []).join(', ')
}

function validateShare(values: Partial<typeof shareForm>): FormError[] {
  const fields = [
    ['users', '用户 ID'],
    ['departments', '部门 ID'],
    ['groups', '群组 ID'],
  ] as const
  return fields.flatMap(([name, label]) => (
    parseShareIdList(values[name] ?? '') === null
      ? [{ name, message: `${label}必须是用逗号分隔的正整数` }]
      : []
  ))
}

async function confirmShare() {
  const session = sharingSession.value
  if (!session || sharing.value) return
  const users = parseShareIdList(shareForm.users)
  const departments = parseShareIdList(shareForm.departments)
  const groups = parseShareIdList(shareForm.groups)
  if (!users || !departments || !groups) return
  sharing.value = true
  const ok = await consoleStore.shareSession(session.id, {
    visibility: shareForm.visibility,
    share_with: {
      users,
      departments,
      groups,
    },
  })
  sharing.value = false
  if (ok) {
    sharingSession.value = null
    toast.add({ title: '会话共享范围已更新', color: 'success', icon: 'i-lucide-share-2' })
  } else {
    toast.add({ title: '共享设置失败', color: 'error', icon: 'i-lucide-circle-alert' })
  }
}

async function confirmArchive(session: Session) {
  const wasActive = session.id === state.activeSessionId
  const ok = await consoleStore.archiveSession(session.id)
  if (!ok) {
    toast.add({ title: '归档失败', color: 'error', icon: 'i-lucide-circle-alert' })
    return
  }
  if (wasActive) replaceActiveChatRoute()
  toast.add({ title: '会话已归档', color: 'success', icon: 'i-lucide-archive' })
}

function sessionMenuItems(session: Session): DropdownMenuItem[] {
  const backendSession = /^\d+$/.test(session.id)
  return [
    {
      label: '共享设置',
      icon: 'i-lucide-share-2',
      disabled: !backendSession || session.readOnly,
      onSelect: () => openShare(session),
    },
    {
      label: '归档会话',
      icon: 'i-lucide-archive',
      disabled: !backendSession || session.readOnly,
      onSelect: () => { void confirmArchive(session) },
    },
  ]
}

</script>

<template>
  <aside :class="[$style['left-bar'], 'left-bar']">
    <WorkspaceSelector />

    <div :class="$style['quick-actions']">
      <UButton color="neutral" variant="ghost" icon="i-lucide-square-pen" label="新建对话" :class="$style['quick-action']" @click="onNewSession" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-plus" label="创建应用" :class="$style['quick-action']" @click="createOpen = true" />
    </div>

    <div :class="$style['sidebar-content']">
      <SidebarSection v-model:open="appsOpen" title="应用" :managing="managing === 'apps'" :can-manage="selectableApps.length > 0" @manage="toggleManage('apps')">
        <div v-if="managing === 'apps'" :class="$style['batch-bar']">
          <UButton color="neutral" variant="ghost" size="xs" :label="allSelected ? '取消全选' : '全选'" :disabled="!selectable.length" @click="toggleSelectAll" />
          <span aria-live="polite">已选 {{ selectionCount }} 个</span>
          <UButton color="error" variant="ghost" size="xs" icon="i-lucide-trash-2" label="删除" aria-label="删除所选应用" :disabled="!selectionCount" @click="requestBatchDelete" />
        </div>
        <p v-if="!appGroups.length" :class="$style.empty">暂无应用</p>
        <div v-for="app in appGroups" :key="app.id">
          <div v-if="managing === 'apps' && app.available" :class="$style['app-choice']">
            <UCheckbox
              :model-value="selected.has(app.id) && selectable.includes(app.id)"
              :disabled="!selectable.includes(app.id)"
              :label="app.name"
              :ui="{ root: $style['app-check'], wrapper: $style['app-check-label'], label: $style['item-text'] }"
              :title="!selectable.includes(app.id) ? '包含只读或正在创建的会话' : undefined"
              @update:model-value="toggleSelect(app.id)"
            />
            <span :class="$style['app-count']">{{ app.sessions.length }} 条会话</span>
          </div>
          <template v-else-if="managing !== 'apps'">
            <div :class="[$style['app-row'], { [$style['app-active']]: activeGroupId === app.id }]">
              <UButton
                color="neutral" variant="ghost" size="xs" square
                :icon="expandedApps.has(app.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                :class="$style['app-toggle']"
                :aria-label="`${app.name}会话`" :aria-expanded="expandedApps.has(app.id)" :aria-controls="`${panelId}-${app.id}`"
                @click="toggleApp(app.id)"
              />
              <UButton v-if="app.available" color="neutral" variant="ghost" :class="$style['app-main']" :aria-current="activeGroupId === app.id ? 'true' : undefined" @click="onOpenApp(app.id)">
                <span :class="$style['app-icon']"><i :class="`icon icon-${app.icon}`" aria-hidden="true" /></span>
                <span :class="$style['item-text']" :title="app.name">{{ app.name }}</span>
              </UButton>
              <span v-else :class="[$style['app-main'], $style['item-text']]">{{ app.name }}</span>
              <div v-if="app.available" :class="$style['app-trailing']">
                <span v-if="app.status" role="img" :class="[$style['status-dot'], app.status === 'warning' ? $style.warning : $style.nominal]" :aria-label="app.status === 'warning' ? '存在告警' : '运行正常'" :title="app.status === 'warning' ? '存在告警' : '运行正常'" />
                <UButton color="neutral" variant="ghost" size="xs" square icon="i-lucide-plus" :class="$style['app-new']" :aria-label="`在${app.name}中新建会话`" :title="`在${app.name}中新建会话`" @click="onNewAppSession(app.id)" />
              </div>
            </div>
            <div :id="`${panelId}-${app.id}`" :hidden="!expandedApps.has(app.id)" :class="$style['session-list']">
              <p v-if="!app.sessions.length" :class="$style.empty">暂无会话</p>
              <SidebarSessionRow
                v-for="session in app.sessions" :key="session.id" v-model:text="editingText" :session="session"
                :active="session.id === state.activeSessionId" :editing="editingId === session.id" :team-label="teamLabel(session.teamDefinitionId)" :menu-items="sessionMenuItems(session)" :deletable="canDeleteSession(session)" nested
                @activate="onItemClick(session)" @rename="startRename(session)" @commit="commitRename" @cancel="editingId = null" @remove="requestDelete([session.id])"
              />
            </div>
          </template>
        </div>
      </SidebarSection>

      <SidebarSection v-model:open="generalOpen" title="普通对话" :count="generalSessions.length" :managing="managing === 'general'" :can-manage="selectableGeneral.length > 0" @manage="toggleManage('general')">
        <div v-if="managing === 'general'" :class="$style['batch-bar']">
          <UButton color="neutral" variant="ghost" size="xs" :label="allSelected ? '取消全选' : '全选'" :disabled="!selectable.length" @click="toggleSelectAll" />
          <span aria-live="polite">已选 {{ selectionCount }} 条</span>
          <UButton color="error" variant="ghost" size="xs" icon="i-lucide-trash-2" label="删除" aria-label="删除所选普通对话" :disabled="!selectionCount" @click="requestBatchDelete" />
        </div>
        <p v-if="!generalSessions.length" :class="$style.empty">暂无普通对话</p>
        <SidebarSessionRow
          v-for="session in generalSessions" :key="session.id" v-model:text="editingText" :session="session"
          :active="session.id === state.activeSessionId" :editing="editingId === session.id"
          :selecting="managing === 'general'" :selectable="canDeleteSession(session)" :selected="managing === 'general' && selected.has(session.id) && canDeleteSession(session)"
          :team-label="teamLabel(session.teamDefinitionId)" :menu-items="sessionMenuItems(session)" :deletable="canDeleteSession(session)"
          @activate="onItemClick(session)" @rename="startRename(session)" @commit="commitRename" @cancel="editingId = null" @remove="requestDelete([session.id])"
        />
      </SidebarSection>
    </div>

    <footer :class="$style['sidebar-foot']">
      <div :class="$style.capacity">
        <div :class="[$style['capacity-line'], 'mono']"><span>本月 Agent 用量</span><span>68%</span></div>
        <div :class="$style['capacity-track']"><div :class="$style['capacity-fill']" /></div>
      </div>
    </footer>

    <CreateAppDialog v-model:open="createOpen" @created="onAppCreated" />
    <SidebarDialog v-model:open="deleteConfirmOpen" :title="deleteTitle" :description="deleteDescription" :busy="deleting" compact>
      <template #actions>
        <UButton color="neutral" variant="outline" label="取消" autofocus :disabled="deleting" @click="deleteConfirmOpen = false" />
        <UButton color="error" label="确认删除" :loading="deleting" @click="confirmDelete" />
      </template>
    </SidebarDialog>

    <UModal
      :open="Boolean(sharingSession)"
      title="共享会话"
      :description="sharingSession ? `设置「${sharingSession.title}」的可见范围。` : ''"
      @update:open="(open) => { if (!open) sharingSession = null }"
    >
      <template #body>
        <UForm id="session-share-form" :state="shareForm" :validate="validateShare" :class="$style['share-form']" @submit="confirmShare">
          <UFormField label="可见性" name="visibility">
            <USelect v-model="shareForm.visibility" :items="visibilityItems" value-key="value" class="w-full" />
          </UFormField>
          <UFormField label="用户 ID" name="users" hint="多个 ID 用逗号分隔">
            <UInput v-model="shareForm.users" class="w-full" placeholder="12, 18" />
          </UFormField>
          <UFormField label="部门 ID" name="departments" hint="多个 ID 用逗号分隔">
            <UInput v-model="shareForm.departments" class="w-full" placeholder="3, 7" />
          </UFormField>
          <UFormField label="群组 ID" name="groups" hint="多个 ID 用逗号分隔">
            <UInput v-model="shareForm.groups" class="w-full" placeholder="5, 9" />
          </UFormField>
        </UForm>
      </template>
      <template #footer>
        <UButton color="neutral" variant="outline" label="取消" @click="sharingSession = null" />
        <UButton type="submit" form="session-share-form" label="保存共享" icon="i-lucide-share-2" :loading="sharing" />
      </template>
    </UModal>
  </aside>
</template>

<style module src="./index.module.css"></style>
