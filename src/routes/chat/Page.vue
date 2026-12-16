<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch, watchPostEffect } from 'vue'
import { useElementSize, useEventListener, usePreferredReducedMotion } from '@vueuse/core'
import { getWorkbenchApp } from '@/constants'
import { useRuntimePaneResize } from '@/hooks'
import type { WorkbenchMode } from '@/interfaces'
import type { AppPreviewSelection, CustomWorkbenchApp } from '@/interfaces/app/model'
import type { ApplicationRuntimeResponse } from '@/interfaces/application/model'
import { useAgentsStore } from '@/stores/agents'
import { useConsoleStore } from '@/stores/console'
import { useTeamsStore } from '@/stores/teams'
import { useWorkbenchAppsStore } from '@/stores/workbench-apps'
import AppRuntimePanel from './components/app-runtime-panel/index.vue'
import CustomAppWorkbench from './components/custom-app-workbench/index.vue'
import ConversationPane from './components/conversation-pane/index.vue'
import WorkbenchHeader from './components/workbench-header/index.vue'
import WorkflowGraph from './components/workflow-graph/index.vue'
import ApplicationRuntimeWorkbench from './components/application-runtime-workbench/index.vue'

defineOptions({ name: 'ChatPage' })

const { state, setWorkbenchMode, sessionTeamId } = useConsoleStore()
const agentsStore = useAgentsStore()
const teamsStore = useTeamsStore()
const workbenchApps = useWorkbenchAppsStore()
const { width } = useElementSize(useTemplateRef<HTMLElement>('workArea'))
const splitter = useTemplateRef('splitter')
const handle = useTemplateRef<HTMLSpanElement>('handle')
const { splitAvailable, splitItems, keyboardResizeBy, onDragging, resetWidth, resizeWithKeyboard, saveWidth } =
  useRuntimePaneResize(width, () => splitter.value?.panelsRef[1])

const activeSession = computed(() =>
  state.sessions.find((session) => session.id === state.activeSessionId),
)
const activeAgentLabel = computed(() => {
  const agentId = activeSession.value?.agentId ?? state.newSessionAgentId
  if (!agentId) return '平台默认 Agent'
  return agentsStore.state.items.find((agent) => agent.id === agentId)?.name ?? `Agent #${agentId}`
})
/** Team 会话的标识：名称经 Team 详情取，取不到时显示「Team 已删除」。 */
const activeTeamId = computed(() => sessionTeamId(state.activeSessionId))
watch(activeTeamId, (id) => { if (id != null) void teamsStore.resolveTeamName(id) }, { immediate: true })
const activeTeamLabel = computed(() => {
  const id = activeTeamId.value
  if (id == null) return null
  const name = teamsStore.teamName(id)
  return name === null ? 'Team 已删除' : name ?? 'Team'
})
const activeApp = computed(() => getWorkbenchApp(state.activeAppId))
const customApp = computed(() => workbenchApps.apps.find((app) => app.id === state.activeAppId))
const applicationRuntime = shallowRef<ApplicationRuntimeResponse | null>(null)
const applicationId = computed(() => customApp.value?.applicationId)
const applicationSendBlock = computed(() => {
  if (!applicationId.value) return undefined
  const runtime = applicationRuntime.value
  if (runtime?.source_ready === true) return undefined
  if (runtime?.status === 'failed') return '应用源码准备失败，请在右侧重试构建。'
  return '应用源码就绪后即可发送。'
})
watch(applicationId, () => { applicationRuntime.value = null }, { flush: 'sync' })
const previewSelection = ref<AppPreviewSelection | null>(null)
watch(() => [state.activeAppId, state.activeSessionId], () => { previewSelection.value = null }, { flush: 'sync' })

function setApplicationRuntime(runtime: ApplicationRuntimeResponse) {
  if (runtime.application_id === applicationId.value) applicationRuntime.value = runtime
}

function attachPreview(selection: AppPreviewSelection) {
  if (effectiveMode.value === 'app') setWorkbenchMode(splitAvailable.value ? 'split' : 'chat')
  previewSelection.value = selection
}

/** 当前会话绑定的 Workflow ID;本地草稿会话回退到 newSessionWorkflowId。 */
const activeWorkflowId = computed(() =>
  activeSession.value?.workflowId ?? state.newSessionWorkflowId,
)
const effectiveMode = computed<WorkbenchMode>(() => {
  // 执行图不依赖应用,只要会话绑定了 Workflow 就允许存活
  if (state.workbenchMode === 'graph') {
    return activeWorkflowId.value != null ? 'graph' : 'chat'
  }
  if (!activeApp.value && !customApp.value) return 'chat'
  return !splitAvailable.value && state.workbenchMode === 'split' ? 'app' : state.workbenchMode
})
const reducedMotion = usePreferredReducedMotion()
let pendingMode: WorkbenchMode | undefined
onScopeDispose(() => { pendingMode = undefined })

function selectMode(mode: WorkbenchMode) {
  // 自动激活的标签在按下和聚焦时可能连续发出同一个选择。
  if (mode === (pendingMode ?? effectiveMode.value)) return
  if (!document.startViewTransition || reducedMotion.value === 'reduce') {
    pendingMode = undefined
    setWorkbenchMode(mode)
    return
  }

  // 只在新旧布局之间做快照过渡，避免离场的长对话被逐帧挤到零宽。
  const sessionId = state.activeSessionId
  pendingMode = mode
  const transition = document.startViewTransition(async () => {
    if (pendingMode !== mode) return
    pendingMode = undefined
    if (state.activeSessionId !== sessionId) return
    setWorkbenchMode(mode)
    await nextTick()
  })
  // 快速切换时，新过渡会跳过前一个快照动画。
  void transition.ready.catch(() => {})
}

const sideBySide = computed(() =>
  effectiveMode.value === 'split' || effectiveMode.value === 'graph',
)

// 从分屏进应用时保留对话栏原有尺寸，返回时无需重新排版整段历史。
const retainSplit = computed<boolean>((previous) =>
  effectiveMode.value === 'app' ? Boolean(previous && splitAvailable.value) : sideBySide.value,
)

// USplitter 只开放了分隔条的内容插槽，名称和方向需要标在实际的 separator 上。
const separator = computed(() => handle.value?.parentElement)
watchPostEffect(() => {
  separator.value?.setAttribute('aria-orientation', 'vertical')
  separator.value?.setAttribute('aria-label', effectiveMode.value === 'graph' ? '调整执行图宽度' : '调整应用区域宽度')
})

useEventListener(separator, 'keydown', resizeWithKeyboard, { capture: true })
function saveKeyboardWidth(event: KeyboardEvent) {
  // 在冒泡阶段读取 USplitter 处理完方向键之后的宽度。
  if (event.target === separator.value && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) saveWidth()
}
</script>

<template>
  <main ref="workArea" :class="[$style.center, $style[`mode-${effectiveMode}`]]">
    <WorkbenchHeader
      :active-app="activeApp"
      :custom-app="customApp"
      :active-session="activeSession"
      :agent-label="activeAgentLabel"
      :team-label="activeTeamLabel"
      :mode="effectiveMode"
      :split-available="splitAvailable"
      :plan-bound="activeWorkflowId != null"
      @select-mode="selectMode"
    />

    <USplitter
      ref="splitter"
      :class="[$style['work-area'], { [$style.split]: retainSplit }]"
      :items="splitItems"
      :disabled="!sideBySide"
      :keyboard-resize-by="keyboardResizeBy"
      :ui="{ handle: $style.handle }"
      @dragging="onDragging"
      @keydown="saveKeyboardWidth"
    >
      <template #panel-0>
        <ConversationPane
          :class="$style.conversation"
          v-model:preview-selection="previewSelection"
          :active-app="activeApp"
          :custom-app="customApp"
          :application-send-block="applicationSendBlock"
          :split="sideBySide"
          :aria-hidden="effectiveMode === 'app'"
          :inert="effectiveMode === 'app'"
        />
      </template>

      <template #resize-handle>
        <span
          ref="handle"
          :class="$style.divider"
          title="拖动调整侧栏宽度，双击恢复默认"
          @dblclick="resetWidth"
        />
      </template>

      <template #panel-1>
        <div
          v-if="activeApp || customApp"
          v-show="effectiveMode !== 'chat' && effectiveMode !== 'graph'"
          :key="activeApp?.id ?? customApp?.id"
          :class="$style['runtime-pane']"
          :aria-hidden="effectiveMode === 'chat' || effectiveMode === 'graph'"
          :inert="effectiveMode === 'chat' || effectiveMode === 'graph'"
        >
          <AppRuntimePanel v-if="activeApp" :app="activeApp" />
          <ApplicationRuntimeWorkbench
            v-else-if="customApp?.applicationId"
            :app="customApp as CustomWorkbenchApp & { applicationId: string }"
            @runtime-updated="setApplicationRuntime"
          />
          <CustomAppWorkbench v-else-if="customApp" :app="customApp" @attach="attachPreview" />
        </div>
        <WorkflowGraph v-if="effectiveMode === 'graph'" :workflow-id="activeWorkflowId" />
      </template>
    </USplitter>
  </main>
</template>

<style module src="./index.module.css"></style>
