<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'
import { ApiError } from '@/http'
import * as workspaceApi from '@/http/ontology/workspace'
import type { DynamicSentinel, OntologyWorkspace } from '@/interfaces/ontology/model'
import type { OntologyTabProps } from '../../types'
import { mergeSentinels, type StructureWorkspace } from './structure-graph'
import StructureCanvas from './components/structure-canvas/index.vue'

defineOptions({ name: 'OntologyDesignTab' })

const props = defineProps<OntologyTabProps>()
const emit = defineEmits<{ openVersions: []; refresh: [] }>()

const loading = ref(false)
const loadError = ref<string | null>(null)
const unreleased = ref(false)
const workspace = shallowRef<OntologyWorkspace | null>(null)
const dynamicSentinels = shallowRef<DynamicSentinel[]>([])
let requestId = 0

const structure = computed<StructureWorkspace | null>(() => {
  const value = workspace.value
  if (!value) return null
  return {
    version: value.version,
    versionId: value.versionId,
    objectTypes: value.objectTypes,
    linkTypes: value.linkTypes,
    actions: value.actions,
    functions: value.functions,
    sentinels: mergeSentinels(value.sentinels, dynamicSentinels.value),
    canvasLayout: value.canvasLayout,
  }
})

async function load(silent = false) {
  const token = ++requestId
  if (!silent) loading.value = true
  loadError.value = null
  unreleased.value = false
  try {
    const release = await workspaceApi.getCurrentReleaseWorkspace(props.ontology.id)
    if (token !== requestId) return
    // 动态哨兵与发布哨兵合并展示；读取失败时不展示不完整的覆盖情况
    const dynamic = await workspaceApi.getDynamicSentinels(props.ontology.id, release.versionId)
    if (token !== requestId) return
    // 静默刷新只在发布指针变了时换数据：换了会让画布重排、丢掉用户手上的位置
    if (silent && workspace.value?.versionId === release.versionId) return
    workspace.value = release
    dynamicSentinels.value = dynamic
  } catch (error) {
    if (token !== requestId || silent) return
    workspace.value = null
    dynamicSentinels.value = []
    if (error instanceof ApiError && error.code === 'current_release_missing') unreleased.value = true
    else loadError.value = error instanceof Error ? error.message : '结构图谱加载失败'
  } finally {
    if (token === requestId && !silent) loading.value = false
  }
}

watch(() => props.ontology.id, () => void load(), { immediate: true })
// 版本弹窗里发布/切换了当前发布，外壳刷新本体详情后这里要跟着换快照
watch(() => props.ontology.current_release_id, (value, previous) => {
  if (value !== previous) void load()
})

/** 布局保存 404：发布版本已变，重取快照。 */
function reload() {
  void load()
}

// KeepAlive 缓存标签：重新激活时静默核对发布指针，变了才换数据
onActivated(() => {
  // 首次加载被切走作废时没有数据，回来要重新拉
  if (!workspace.value) void load()
  else void load(true)
})
onDeactivated(() => {
  // 进行中的请求作废，避免切走后回写
  requestId += 1
  loading.value = false
})
</script>

<template>
  <div :class="$style.root">
    <div v-if="loading" :class="$style.skeleton" aria-busy="true">
      <span class="sr-only">正在构建本体结构图谱…</span>
      <div :class="$style.skeletonToolbar">
        <USkeleton :class="$style.skeletonLevel" />
        <USkeleton :class="$style.skeletonSearch" />
        <USkeleton :class="$style.skeletonPicker" />
        <USkeleton :class="$style.skeletonPicker" />
      </div>
      <USkeleton :class="$style.skeletonCanvas" />
    </div>

    <UEmpty
      v-else-if="unreleased"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-git-branch"
      title="当前本体还没有发布版本"
    >
      <template #actions>
        <UButton icon="i-lucide-plug" label="打开历史版本" color="neutral" variant="outline" @click="emit('openVersions')" />
      </template>
    </UEmpty>

    <UEmpty
      v-else-if="loadError"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-cloud-off"
      title="结构图谱加载失败"
      :description="loadError"
    >
      <template #actions>
        <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load()" />
      </template>
    </UEmpty>

    <UEmpty
      v-else-if="structure && structure.objectTypes.length === 0"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-box"
      title="当前发布版还没有对象"
    />

    <StructureCanvas
      v-else-if="structure"
      :ontology-id="ontology.id"
      :ontology-name="ontology.name"
      :workspace="structure"
      @reload="reload"
    />
  </div>
</template>

<style module src="./index.module.css"></style>
