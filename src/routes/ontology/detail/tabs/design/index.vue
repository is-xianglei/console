<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'
import * as workspaceApi from '@/http/ontology/workspace'
import type { DynamicSentinel, OntologyWorkspace } from '@/interfaces/ontology/model'
import type { OntologyTabProps } from '../../types'
import { isReleaseMissing } from '../../empty-release'
import { mergeSentinels, type StructureWorkspace } from './structure-graph'
import StructureCanvas from './components/structure-canvas/index.vue'

defineOptions({ name: 'OntologyDesignTab' })

const props = defineProps<OntologyTabProps>()
defineEmits<{ openVersions: []; refresh: [] }>()

const loading = ref(false)
/**
 * 读取失败分两种（照参考）：发布快照读取失败，或者返回的不是当前发布的只读快照；
 * 动态哨兵读取失败时不展示不完整的哨兵覆盖。
 */
const loadError = ref<{ kind: 'release' | 'sentinels'; message: string } | null>(null)
/** 还没有发布版本：和空的发布版本一样，显示「还没有对象实体」。 */
const unreleased = ref(false)
const workspace = shallowRef<OntologyWorkspace | null>(null)
const dynamicSentinels = shallowRef<DynamicSentinel[]>([])
let requestId = 0

const structure = computed<StructureWorkspace | null>(() => {
  const value = workspace.value
  if (!value) return null
  return {
    version: value.version,
    versionId: value.version_id,
    objectTypes: value.object_types,
    linkTypes: value.link_types,
    actions: value.actions,
    functions: value.functions,
    sentinels: mergeSentinels(value.sentinels, dynamicSentinels.value),
    canvasLayout: value.canvas_layout,
  }
})

async function load(silent = false) {
  const token = ++requestId
  loadError.value = null
  if (props.ontology.current_release_id == null) {
    workspace.value = null
    dynamicSentinels.value = []
    unreleased.value = true
    loading.value = false
    return
  }
  if (!silent) loading.value = true
  let stage: 'release' | 'sentinels' = 'release'
  try {
    const release = await workspaceApi.getCurrentReleaseWorkspace(props.ontology.id)
    if (token !== requestId) return
    // 不是当前发布的只读快照：和读取失败一样处理，没有后端原因可展示
    if (!isReleaseSnapshot(release)) throw new Error()
    stage = 'sentinels'
    // 动态哨兵与发布哨兵合并展示；读取失败时不展示不完整的覆盖情况
    const dynamic = await workspaceApi.getDynamicSentinels(props.ontology.id, release.version_id)
    if (token !== requestId) return
    // 静默刷新只在发布指针变了时换数据：换了会让画布重排、丢掉用户手上的位置
    if (silent && workspace.value?.version_id === release.version_id) return
    workspace.value = release
    dynamicSentinels.value = dynamic
    unreleased.value = false
  } catch (error) {
    if (token !== requestId || silent) return
    workspace.value = null
    dynamicSentinels.value = []
    unreleased.value = stage === 'release' && isReleaseMissing(error)
    if (!unreleased.value) loadError.value = { kind: stage, message: error instanceof Error ? error.message : '' }
  } finally {
    if (token === requestId && !silent) loading.value = false
  }
}

/** 结构标签只展示当前发布的只读快照（照参考的 isCurrentRelease / workspaceMode / editable 校验）。 */
function isReleaseSnapshot(value: OntologyWorkspace) {
  return value.is_current_release && value.workspace_mode === 'release' && value.editable === false
}

watch(() => props.ontology.id, () => void load(), { immediate: true })
// 版本弹窗里发布/切换了当前发布，外壳刷新本体详情后这里要跟着换快照；已经静默换到这个发布时不再重载
watch(() => props.ontology.current_release_id, (value, previous) => {
  if (value !== previous && value !== workspace.value?.version_id) void load()
})

/** 布局保存 404：发布版本已变，后台静默重取快照，画布不换成骨架、层级不回到 L1。 */
function reload() {
  void load(true)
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
      v-else-if="loadError"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-circle-alert"
      :avatar="{ color: loadError.kind === 'release' ? 'error' : 'warning' }"
      :title="loadError.kind === 'release' ? '当前发布快照读取失败，已停止展示可变模型数据。' : '动态哨兵读取失败，已停止展示不完整的哨兵覆盖数据。'"
      :description="loadError.message"
      role="alert"
    >
      <template #actions>
        <UButton icon="i-lucide-refresh-cw" label="重新加载" color="neutral" variant="outline" @click="load()" />
      </template>
    </UEmpty>

    <UEmpty
      v-else-if="unreleased || (structure && structure.objectTypes.length === 0)"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-database"
      title="当前发布版还没有对象实体"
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
