<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GraphWorkspaceStore } from '../../store'
import InstanceBrowser from '../runtime/instance-browser.vue'
import RunHistory from '../runtime/run-history.vue'
import AutonomyPanel from '../runtime/autonomy-panel.vue'
import ActionRunner from '../runtime/action-runner.vue'
import FunctionTester from '../runtime/function-tester.vue'

defineOptions({ name: 'OntologyRuntimeMenu' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const store = props.workspace

type Panel = 'instances' | 'history' | 'autonomy' | 'actions' | 'functions' | null
const panel = ref<Panel>(null)
const instanceObjectTypeId = ref<string | undefined>(undefined)
const runnerActionId = ref<string | undefined>(undefined)
const runnerInstanceId = ref<string | undefined>(undefined)
const testerFunctionId = ref<string | undefined>(undefined)

const runtime = computed(() => store.isRuntime.value)
const reason = computed(() => '仅当前发布可查看运行数据与执行动作')

function openInstances(objectTypeId?: string) {
  if (!runtime.value) return
  instanceObjectTypeId.value = objectTypeId
  panel.value = 'instances'
}

function openRunner(actionId?: string, instanceId?: string) {
  if (!runtime.value) return
  runnerActionId.value = actionId
  runnerInstanceId.value = instanceId
  panel.value = 'actions'
}

function openTester(functionId?: string) {
  if (!runtime.value) return
  testerFunctionId.value = functionId
  panel.value = 'functions'
}

const items = computed(() => [
  [
    { label: '实例浏览', icon: 'i-lucide-table', disabled: !runtime.value, onSelect: () => openInstances() },
    { label: '运行历史', icon: 'i-lucide-history', disabled: !runtime.value, onSelect: () => (panel.value = 'history') },
    { label: '自治等级', icon: 'i-lucide-gauge', disabled: !runtime.value, onSelect: () => (panel.value = 'autonomy') },
  ],
  [
    { label: '执行动作', icon: 'i-lucide-play', disabled: !runtime.value, onSelect: () => openRunner() },
    { label: '函数测试', icon: 'i-lucide-flask-conical', disabled: !runtime.value, onSelect: () => openTester() },
  ],
])

function onBrowseFromInstance(objectTypeId: string, instanceId: string) {
  const action = store.structure.value.actions.find((item) => item.objectTypeId === objectTypeId)
  panel.value = null
  openRunner(action?.id, instanceId)
}

defineExpose({ openInstances, openRunner, openTester })
</script>

<template>
  <div>
    <UTooltip :text="runtime ? '运行时' : reason">
      <UDropdownMenu :items="items" :content="{ side: 'top', align: 'end' }">
        <button type="button" :class="$style.fab" aria-label="运行时菜单">
          <i class="icon icon-circle-dot" />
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
    <ActionRunner
      v-else-if="panel === 'actions'"
      :store="store"
      :initial-action-id="runnerActionId"
      :initial-instance-id="runnerInstanceId"
      @close="panel = null"
    />
    <FunctionTester v-else-if="panel === 'functions'" :store="store" :initial-function-id="testerFunctionId" @close="panel = null" />
  </div>
</template>

<style module src="./index.module.css"></style>
