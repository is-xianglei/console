<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GraphWorkspaceStore } from '../../store'
import { readOnlyHint, runtimeCapabilities, runtimeStage } from '../runtime/runtime-model'
import InstanceBrowser from '../runtime/instance-browser.vue'
import RunHistory from '../runtime/run-history.vue'
import AutonomyPanel from '../runtime/autonomy-panel.vue'
import ActionRunner from '../runtime/action-runner.vue'
import FunctionTester from '../runtime/function-tester.vue'
import SentinelPanel from '../sentinel-panel/index.vue'
import GraphDatabaseView from '../graph-database/index.vue'

defineOptions({ name: 'OntologyRuntimeMenu' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const store = props.workspace

type Panel = 'instances' | 'history' | 'autonomy' | 'sentinels' | 'actions' | 'functions' | null
const panel = ref<Panel>(null)
const instanceObjectTypeId = ref<string | undefined>(undefined)
const runnerActionId = ref<string | undefined>(undefined)
const runnerInstanceId = ref<string | undefined>(undefined)
const testerFunctionId = ref<string | undefined>(undefined)
/** 图数据库视图纯前端计算，各阶段都能打开。 */
const graphDatabaseOpen = ref(false)
/** 菜单按钮随展开状态切换图标和提示（参考 FloatingMenu.tsx:205-218）。 */
const menuOpen = ref(false)

/** 入口各阶段都能点，不可用的标「仅查看 · 原因」，面板以只读打开（参考 FloatingMenu.tsx、workspaceCapabilities.ts）。 */
const capabilities = computed(() => runtimeCapabilities(runtimeStage(store.mode.value, store.isRuntime.value)))

function openInstances(objectTypeId?: string) {
  instanceObjectTypeId.value = objectTypeId
  panel.value = 'instances'
}

function openRunner(actionId?: string, instanceId?: string) {
  runnerActionId.value = actionId
  runnerInstanceId.value = instanceId
  panel.value = 'actions'
}

function openTester(functionId?: string) {
  testerFunctionId.value = functionId
  panel.value = 'functions'
}

/** 哨兵各阶段都能打开：草稿态可编辑，其余阶段只读查看。 */
function openSentinels() {
  panel.value = 'sentinels'
}

const items = computed(() => {
  const { canBrowseInstances, canViewRunHistory, canManageAutonomy, canRunActions, canTestFunctions, runtimeDisabledReason: reason } = capabilities.value
  return [
    [
      { label: '实例数据', icon: 'i-lucide-table', description: readOnlyHint(canBrowseInstances, reason), onSelect: () => openInstances() },
      { label: '图数据库视图', icon: 'i-lucide-database', onSelect: () => (graphDatabaseOpen.value = true) },
      { label: '运行历史', icon: 'i-lucide-clock', description: readOnlyHint(canViewRunHistory, reason), onSelect: () => (panel.value = 'history') },
      { label: '自治等级', icon: 'i-lucide-rocket', description: readOnlyHint(canManageAutonomy, reason), onSelect: () => (panel.value = 'autonomy') },
      { label: '哨兵引擎', icon: 'i-lucide-shield-alert', onSelect: openSentinels },
    ],
    [
      { label: '执行动作', icon: 'i-lucide-play', description: readOnlyHint(canRunActions, reason), onSelect: () => openRunner() },
      { label: '测试函数', icon: 'i-lucide-square-terminal', description: readOnlyHint(canTestFunctions, reason), onSelect: () => openTester() },
    ],
  ]
})

function onBrowseFromInstance(objectTypeId: string, instanceId: string) {
  const action = store.structure.value.actions.find((item) => item.object_type_id === objectTypeId)
  panel.value = null
  openRunner(action?.id, instanceId)
}

defineExpose({ openInstances, openRunner, openTester, openSentinels })
</script>

<template>
  <div>
    <UTooltip :text="menuOpen ? '关闭菜单' : '打开菜单'">
      <UDropdownMenu v-model:open="menuOpen" :items="items" :content="{ side: 'top', align: 'end' }">
        <button type="button" :class="$style.fab" :aria-label="menuOpen ? '关闭菜单' : '打开菜单'">
          <i :class="['icon', menuOpen ? 'icon-x' : 'icon-menu']" />
        </button>
      </UDropdownMenu>
    </UTooltip>

    <InstanceBrowser
      v-if="panel === 'instances'"
      :store="store"
      :initial-object-type-id="instanceObjectTypeId"
      @close="panel = null"
      @run-action="onBrowseFromInstance"
    />
    <RunHistory v-else-if="panel === 'history'" :store="store" @close="panel = null" />
    <AutonomyPanel v-else-if="panel === 'autonomy'" :store="store" @close="panel = null" />
    <SentinelPanel v-else-if="panel === 'sentinels'" :store="store" @close="panel = null" />
    <ActionRunner
      v-else-if="panel === 'actions'"
      :store="store"
      :initial-action-id="runnerActionId"
      :initial-instance-id="runnerInstanceId"
      @close="panel = null"
    />
    <FunctionTester v-else-if="panel === 'functions'" :store="store" :initial-function-id="testerFunctionId" @close="panel = null" />
    <GraphDatabaseView v-model:open="graphDatabaseOpen" :store="store" />
  </div>
</template>

<style module src="./index.module.css"></style>
