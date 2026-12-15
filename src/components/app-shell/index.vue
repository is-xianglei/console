<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem, DropdownMenuItem } from '@nuxt/ui'
import { defineShortcuts } from '@nuxt/ui/composables'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { GOVERNANCE_SECTIONS } from '@/constants/governance'
import type { PlatformModuleKey } from '@/interfaces/platform/model'
import AgentSidebar from '@/routes/chat/components/agent-sidebar/index.vue'
import SessionSidebar from '@/routes/chat/components/session-sidebar/index.vue'
import { useAuthStore } from '@/stores/auth'
import { useConsoleStore } from '@/stores/console'
import { useTeamRuntimeStore } from '@/stores/team-runtime'
import ActivityRail from '../activity-rail/index.vue'
import ModuleSidebar from '../module-sidebar/index.vue'

defineOptions({ name: 'AppShell' })

const router = useRouter()
const route = useRoute()
const consoleStore = useConsoleStore()
const teamRuntime = useTeamRuntimeStore()
const { state, toggleTheme, toggleLeft, toggleRight, selectSession, resetConsole } = consoleStore
const authStore = useAuthStore()
const paletteOpen = ref(false)
const isMobile = ref(false)
const mobileContextOpen = ref(false)
const mobileRightOpen = ref(false)

const commandItems = [
  { label: '应用会话工作台', meta: 'WORKBENCH', icon: 'message-square-more', to: '/chat' },
  { label: '长期记忆', meta: 'MEMORY', icon: 'brain', to: '/memories' },
  { label: 'Agents', meta: 'BUILD RESOURCE', icon: 'bot', to: '/platform/build/agents' },
  { label: 'Teams', meta: 'BUILD RESOURCE', icon: 'network', to: '/platform/build/teams' },
  { label: 'Models', meta: 'BUILD RESOURCE', icon: 'cpu', to: '/platform/build/models' },
  { label: 'Skills', meta: 'BUILD RESOURCE', icon: 'wrench', to: '/skills' },
  { label: 'MCP Servers', meta: 'BUILD RESOURCE', icon: 'server-cog', to: '/platform/build/mcp' },
  { label: '本体管理', meta: 'ONTOLOGY', icon: 'network', to: '/ontology/ontologies' },
  { label: '本体网络', meta: 'ONTOLOGY', icon: 'share-2', to: '/ontology/network' },
  { label: '领域管理', meta: 'ONTOLOGY', icon: 'tags', to: '/ontology/domains' },
  { label: '数据流水线', meta: 'DATA INTEGRATION', icon: 'git-branch', to: '/data/pipelines' },
  { label: '数据任务池', meta: 'DATA INTEGRATION', icon: 'repeat', to: '/data/pipelines/sync-tasks' },
  { label: '数据资产湖', meta: 'DATA INTEGRATION', icon: 'table-2', to: '/data/structured' },
  ...GOVERNANCE_SECTIONS.flatMap((section) => section.items.map((item) => ({
    label: item.label, meta: `治理控制台 · ${section.label}`, icon: item.icon, to: `/platform/governance/${item.key}`,
  }))),
  { label: '部门', meta: 'ORGANIZATION', icon: 'building-2', to: '/platform/organization/departments' },
  { label: '角色', meta: 'ACCESS CONTROL', icon: 'badge-check', to: '/platform/organization/roles' },
  { label: '权限策略', meta: 'ACCESS CONTROL', icon: 'key-round', to: '/platform/organization/permissions' },
  { label: '访问申请', meta: 'ACCESS CONTROL', icon: 'inbox', to: '/platform/organization/requests' },
  { label: '应用市场', meta: 'MARKET', icon: 'store', to: '/apps' },
  { label: '设置', meta: 'SETTINGS', icon: 'settings', to: '/settings' },
]

/** 运行中的子代理加上有运行中激活的队友。 */
const agentCount = computed(() =>
  state.agents.filter((agent) => agent.status === 'think' || agent.status === 'run').length
  + teamRuntime.state.members.filter((member) => member.status === 'working'
    && teamRuntime.state.activations.some((activation) => activation.id === member.activation_id && activation.status === 'running')).length,
)
/** 有子代理、有队友，或已发出第一条消息的 Team 会话时右栏可用；草稿的名单显示在对话区。 */
const rightAvailable = computed(() => route.name === 'chat' && state.workbenchMode === 'chat'
  && (state.agents.length > 0 || teamRuntime.hasTeam
    || state.sessions.find((session) => session.id === state.activeSessionId)?.teamDefinitionId != null))
const showRight = computed(() => rightAvailable.value && (isMobile.value ? mobileRightOpen.value : !state.rightCollapsed))
const hasContextSidebar = computed(() => route.name === 'chat' || route.path.startsWith('/skills') || route.name === 'platform-resource' || route.meta.platform === true)
const showContextSidebar = computed(() => hasContextSidebar.value && (isMobile.value ? mobileContextOpen.value : !state.leftCollapsed))
const moduleContext = computed<PlatformModuleKey | null>(() => {
  if (route.path.startsWith('/skills')) return 'build'
  if (route.meta.platform === true) {
    const module = String(route.meta.module ?? route.params.module ?? '')
    return module === 'build' || module === 'governance' || module === 'organization' || module === 'ontology' || module === 'data' ? module : null
  }
  if (route.name !== 'platform-resource') return null
  const module = String(route.params.module)
  return module === 'build' || module === 'organization' ? module : null
})
const healthDot = computed(() => state.health === 'ok' ? 'nominal' : state.health === 'degraded' ? 'warning' : state.health === 'unknown' ? 'idle' : 'error')
const healthText = computed(() => state.health === 'ok' ? 'SYSTEM NOMINAL' : state.health === 'degraded' ? 'PARTIAL SERVICE' : state.health === 'unknown' ? 'CONNECTING…' : 'BACKEND OFFLINE')
/** 图标仍用 lucide 字体，放在 iconClass 里由 item-leading 插槽渲染。 */
const commandGroups: CommandPaletteGroup<CommandPaletteItem>[] = [{
  id: 'navigate',
  label: 'NAVIGATE',
  items: commandItems.map((item) => ({
    label: item.label,
    description: item.meta,
    iconClass: `icon icon-${item.icon}`,
    onSelect: () => openCommand(item.to),
  })),
}]

watch(() => [route.params.sessionId, state.sessionsLoading, state.sessions.map((session) => session.id).join('|')] as const, ([sessionId, sessionsLoading]) => {
  if (route.name !== 'chat' || sessionsLoading || typeof sessionId !== 'string') return
  if (sessionId === state.activeSessionId) return
  // 流式进行中由 store 主导会话归属:草稿升级瞬间地址栏仍是上一个会话,
  // 跟随路由会把本轮回复整个 loadMessages 冲掉。地址栏交给 App.vue 规范化。
  if (state.busy) return
  // 本地草稿会话还没有后端 id,地址栏必然滞留在上一个会话。此时跟随路由会把草稿
  // (含 Agent/Workflow 选择)整个顶掉;等 SSE 返回真实 id 后由 App.vue 统一规范化地址。
  if (state.activeSessionId.startsWith('sess-')) return
  if (state.sessions.some((session) => session.id === sessionId)) selectSession(sessionId)
}, { immediate: true })

watch(() => route.fullPath, () => {
  mobileContextOpen.value = false
  mobileRightOpen.value = false
})

async function onLogout() {
  resetConsole()
  authStore.logout()
  await router.replace({ name: 'login' })
}

const userMenuItems: DropdownMenuItem[][] = [
  [{ label: '设置', icon: 'i-lucide-settings', onSelect: () => { void router.push('/settings/profile') } }],
  [{ label: '退出登录', icon: 'i-lucide-log-out', onSelect: () => { void onLogout() } }],
]

function openCommand(to: string) {
  paletteOpen.value = false
  void router.push(to)
}

function toggleContextSidebar() {
  if (isMobile.value) mobileContextOpen.value = !mobileContextOpen.value
  else toggleLeft()
}

function toggleRuntimePanel() {
  if (isMobile.value) mobileRightOpen.value = !mobileRightOpen.value
  else toggleRight()
}

function closeMobilePanels() {
  mobileContextOpen.value = false
  mobileRightOpen.value = false
}

function updateViewport() {
  isMobile.value = window.matchMedia('(max-width: 760px)').matches
  if (!isMobile.value) closeMobilePanels()
}

defineShortcuts({
  meta_k: () => { paletteOpen.value = !paletteOpen.value },
})

onMounted(() => {
  updateViewport()
  window.addEventListener('resize', updateViewport)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewport)
})
</script>

<template>
  <div :class="$style.shell">
    <header :class="$style['command-bar']">
      <div :class="$style['cmd-brand']">
        <svg :class="$style['cmd-hex']" viewBox="0 0 20 22" fill="none"><path d="M10 0L19.66 5.5V16.5L10 22L0.34 16.5V5.5L10 0Z" fill="currentColor" /></svg>
        <span :class="$style['cmd-title']">Hyperreal</span>
        <span :class="[$style['brand-env'], 'mono']">Enterprise</span>
      </div>
      <UButton
        v-if="hasContextSidebar"
        color="neutral"
        variant="ghost"
        square
        :class="[$style['cmd-btn'], 'context-toggle', { [$style.active]: showContextSidebar }]"
        :title="showContextSidebar ? '收起侧栏' : '展开侧栏'"
        :aria-label="showContextSidebar ? '收起侧栏' : '展开侧栏'"
        :aria-expanded="showContextSidebar"
        @click="toggleContextSidebar"
      >
        <i class="icon icon-panel-left"></i>
      </UButton>
      <UButton color="neutral" variant="ghost" :class="$style['command-search']" aria-label="搜索资源、应用和人员" @click="paletteOpen = true">
        <i class="icon icon-search" aria-hidden="true"></i>
        <span :class="$style['command-search-label']">搜索资源、应用和人员</span>
        <span :class="$style.kbds"><UKbd value="meta" /><UKbd value="K" /></span>
      </UButton>
      <div :class="$style['cmd-spacer']"></div>
      <div :class="[$style['cmd-stat'], 'mono']">
        <span :class="['dot', healthDot]" aria-hidden="true"></span>
        {{ healthText }}
      </div>
      <div :class="[$style['cmd-stat'], 'mono']">◇ {{ agentCount }} RUNNING</div>
      <UDropdownMenu v-if="authStore.state.user" :items="userMenuItems" :content="{ align: 'end', sideOffset: 6 }">
        <UButton color="neutral" variant="ghost" :class="$style['cmd-user']" aria-label="用户菜单">
          <span :class="$style['user-avatar']">{{ authStore.state.user.username.slice(0, 1).toUpperCase() }}</span>
          <span :class="$style['cmd-user-name']">{{ authStore.state.user.username }}</span>
        </UButton>
      </UDropdownMenu>
      <UButton color="neutral" variant="ghost" square :class="$style['cmd-btn']" :title="state.theme === 'dark' ? '切到亮色' : '切到暗色'" :aria-label="state.theme === 'dark' ? '切到亮色' : '切到暗色'" @click="toggleTheme"><i :class="`icon icon-${state.theme === 'dark' ? 'sun' : 'moon'}`"></i></UButton>
      <UButton v-if="rightAvailable" color="neutral" variant="ghost" square :class="[$style['cmd-btn'], { [$style.active]: isMobile ? mobileRightOpen : !state.rightCollapsed }]" :title="showRight ? '收起运行 Agent' : '展开运行 Agent'" :aria-label="showRight ? '收起运行 Agent' : '展开运行 Agent'" @click="toggleRuntimePanel"><i class="icon icon-panel-right"></i></UButton>
    </header>

    <div :class="$style['workspace-shell']">
      <ActivityRail />
      <Transition name="context-shell">
        <div v-if="showContextSidebar" :class="$style['context-sidebar-shell']">
          <div :class="$style['context-sidebar-content']">
            <SessionSidebar v-if="route.name === 'chat'" @navigate="closeMobilePanels" />
            <ModuleSidebar v-else-if="moduleContext" :module="moduleContext" />
          </div>
        </div>
      </Transition>
      <UButton v-if="isMobile && (mobileContextOpen || mobileRightOpen)" color="neutral" variant="ghost" :class="$style['mobile-panel-backdrop']" aria-label="关闭侧栏" @click="closeMobilePanels" />
      <div :class="$style['page-stage']">
        <router-view v-slot="{ Component, route: currentRoute }">
          <Transition name="page-fade">
            <div
              :key="currentRoute.name === 'platform-resource' ? `${String(currentRoute.name)}-${String(currentRoute.params.module)}-${String(currentRoute.params.resource)}` : String(currentRoute.name)"
              :class="$style['route-page']"
            >
              <component :is="Component" />
            </div>
          </Transition>
        </router-view>
      </div>
      <Transition name="right-slide"><AgentSidebar v-if="showRight" /></Transition>
    </div>

    <UModal v-model:open="paletteOpen" title="全局命令搜索" :ui="{ content: 'command-palette-content' }">
      <template #content>
        <UCommandPalette
          :groups="commandGroups"
          placeholder="输入资源、应用或人员名称…"
          :class="$style['command-palette']"
          @update:open="paletteOpen = $event"
        >
          <template #item-leading="{ item }"><i :class="[$style['palette-icon'], item.iconClass]"></i></template>
          <template #empty><UEmpty icon="i-lucide-search-x" title="没有匹配的资源" variant="naked" /></template>
        </UCommandPalette>
      </template>
    </UModal>
  </div>
</template>

<style module src="./index.module.css"></style>
