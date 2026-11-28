<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import * as mappingApi from '@/http/ontology/mapping'
import * as ontologyApi from '@/http/ontology/ontologies'
import * as workspaceApi from '@/http/ontology/workspace'
import type { DatasetPreview, OntologyWorkspace, WorkspaceMode } from '@/interfaces/ontology/model'
import { useUnsavedGuard } from '@/hooks/useFormHelpers'
import AssetPanel from './components/asset-panel/index.vue'
import MappingCanvas from './components/mapping-canvas/index.vue'
import OntologyPanel from './components/ontology-panel/index.vue'
import PreviewPanel from './components/preview-panel/index.vue'
import {
  autoLayout,
  buildCanvas,
  buildMappingDatasets,
  canvasSignature,
  createDatasetNode,
  createObjectNode,
  createRelationNode,
  focusToNodeId,
  layoutKey,
  linkMappingFor,
  mappingTargetId,
  nextLanePosition,
  planMappingSave,
  referencedDatasetIds,
  toNodeId,
  type MappingDataset,
  type MappingEdge,
  type MappingNode,
  type MappingWorkspaceInput,
  type SaveIssue,
} from './mapping-model'

defineOptions({ name: 'OntologyMappingPage' })

interface MappingState extends MappingWorkspaceInput {
  name: string
  version: string
  versionId: string
  revision: string
  workspaceMode: WorkspaceMode
  editable: boolean
}

const MODE_LABEL: Record<WorkspaceMode, string> = {
  runtime: '运行态',
  draft: '草稿',
  trial: '试跑快照',
  release: '发布快照',
  archived: '归档快照',
}

const route = useRoute()
const router = useRouter()
const toast = useToast()

const ontologyId = computed(() => String(route.params.id ?? ''))
const requestedVersionId = computed(() => (typeof route.query.versionId === 'string' && route.query.versionId ? route.query.versionId : null))

const state = ref<MappingState | null>(null)
const ontologyName = ref('')
const datasets = ref<MappingDataset[]>([])
const nodes = ref<MappingNode[]>([])
const edges = ref<MappingEdge[]>([])
const autoApply = ref<Set<string>>(new Set())

const loading = ref(true)
const loadError = ref<string | null>(null)
const missingRelease = ref(false)
const saving = ref(false)

const leftSearch = ref('')
const rightSearch = ref('')
const previewDatasetId = ref<string | null>(null)
const previewData = ref<DatasetPreview | null>(null)
const previewLoading = ref(false)
const previewError = ref<string | null>(null)
const saveIssues = ref<SaveIssue[]>([])
const conflict = ref<string | null>(null)
const clearOpen = ref(false)
const leftOpen = ref(false)
const rightOpen = ref(false)
const canvasRef = ref<InstanceType<typeof MappingCanvas> | null>(null)

const editable = computed(() => state.value?.editable === true)

/** 未保存改动只看连线和自动灌入开关；节点位置属于布局，单独保存。 */
const baseline = ref('')
const dirty = computed(() => editable.value && canvasSignature(edges.value, autoApply.value) !== baseline.value)

const detailTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'data-mapping' } }))
const versionsTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'versions' } }))
const guard = useUnsavedGuard(dirty, {
  navigate: (target) => void router.push(target as Parameters<typeof router.push>[0]),
})
const { pending: leavePending, requestLeave, cancelLeave, confirmLeave } = guard

const nodeIdSet = computed(() => new Set(nodes.value.map((node) => node.id)))
const autoApplySet = computed(() => new Set([...autoApply.value]))
const unmappedCount = computed(() => {
  const current = state.value
  if (!current) return 0
  const objects = current.objectTypes.filter((item) => {
    const id = toNodeId('object', item.id)
    return !nodeIdSet.value.has(id) && !current.mappings.some((mapping) => mappingTargetId(mapping, current.objectTypes) === item.id)
  })
  const relations = current.linkTypes.filter((item) => !nodeIdSet.value.has(toNodeId('relation', item.id)) && !linkMappingFor(item, current.linkMappings))
  return objects.length + relations.length
})

const searchAll = computed({
  get: () => (leftSearch.value === rightSearch.value ? leftSearch.value : ''),
  set: (value: string) => {
    leftSearch.value = value
    rightSearch.value = value
  },
})

const headTitle = computed(() => `${ontologyName.value || state.value?.name || '本体'} · 数据映射`)
const previewDataset = computed(() => datasets.value.find((item) => item.id === previewDatasetId.value) ?? null)

// ---------- 加载 ----------

function applyWorkspace(workspace: OntologyWorkspace | MappingState) {
  state.value = {
    name: workspace.name,
    version: workspace.version,
    versionId: workspace.versionId,
    revision: workspace.revision,
    workspaceMode: workspace.workspaceMode,
    editable: workspace.editable,
    objectTypes: workspace.objectTypes,
    linkTypes: workspace.linkTypes,
    mappings: workspace.mappings,
    linkMappings: workspace.linkMappings,
    canvasLayout: workspace.canvasLayout ?? state.value?.canvasLayout,
  }
  if (!ontologyName.value) ontologyName.value = workspace.name
}

function rebuildCanvas() {
  const current = state.value
  if (!current) return
  const built = buildCanvas(current, datasets.value)
  nodes.value = built.nodes
  edges.value = built.edges
  autoApply.value = built.autoApply
  baseline.value = canvasSignature(built.edges, built.autoApply)
}

async function loadDatasets(workspace: MappingWorkspaceInput) {
  const [curated, overview] = await Promise.all([datasetsApi.listCurated(), datasetsApi.getDatasetsOverview()])
  const referenced = referencedDatasetIds(workspace)
  const base = buildMappingDatasets(curated, overview.items, referenced)
    // 数据湖是全局的，当前版本已经用到的数据集排前面
    .sort((left, right) => Number(referenced.has(right.id)) - Number(referenced.has(left.id)))
  const schemas = await Promise.all(base.map(async (item) => {
    try {
      return (await datasetsApi.getDatasetSchema(item.id)).columns
    } catch {
      return []
    }
  }))
  datasets.value = base.map((item, index) => ({ ...item, columns: schemas[index] ?? [] }))
}

let loadSeq = 0

async function load() {
  const id = ontologyId.value
  if (!id) return
  const seq = ++loadSeq
  loading.value = true
  loadError.value = null
  missingRelease.value = false
  conflict.value = null
  saveIssues.value = []
  previewDatasetId.value = null
  try {
    const [workspaceResult, detailResult] = await Promise.allSettled([
      requestedVersionId.value
        ? workspaceApi.getVersionWorkspace(id, requestedVersionId.value)
        : workspaceApi.getCurrentReleaseWorkspace(id),
      ontologyApi.get(id),
    ])
    if (seq !== loadSeq) return
    if (detailResult.status === 'fulfilled') ontologyName.value = detailResult.value.name
    if (workspaceResult.status === 'rejected') {
      const error = workspaceResult.reason
      if (error instanceof ApiError && error.code === 'current_release_missing') {
        missingRelease.value = true
        return
      }
      loadError.value = error instanceof Error ? error.message : '映射工作台加载失败'
      return
    }
    applyWorkspace(workspaceResult.value)
    await loadDatasets(workspaceResult.value)
    if (seq !== loadSeq) return
    rebuildCanvas()
  } catch (error) {
    if (seq !== loadSeq) return
    loadError.value = error instanceof Error ? error.message : '映射工作台加载失败'
  } finally {
    if (seq === loadSeq) loading.value = false
  }
  // 画布在 loading 结束后才挂载，视口要等它渲染出来再对齐
  if (seq !== loadSeq || !state.value) return
  await nextTick()
  if (focusToNodeId(route.query.focus)) await revealFocus()
  else canvasRef.value?.fit()
}

// ---------- 画布操作 ----------

function addDataset(dataset: MappingDataset) {
  if (!editable.value || nodeIdSet.value.has(toNodeId('dataset', dataset.id))) return
  nodes.value = [...nodes.value, createDatasetNode(dataset, nextLanePosition(nodes.value, 'dataset'))]
  leftOpen.value = false
  void revealNode(toNodeId('dataset', dataset.id))
}

function addTarget(kind: 'object' | 'relation', targetId: string) {
  const current = state.value
  if (!editable.value || !current || nodeIdSet.value.has(toNodeId(kind, targetId))) return
  const position = nextLanePosition(nodes.value, kind)
  if (kind === 'object') {
    const object = current.objectTypes.find((item) => item.id === targetId)
    if (object) nodes.value = [...nodes.value, createObjectNode(object, position)]
  } else {
    const relation = current.linkTypes.find((item) => item.id === targetId)
    if (relation) nodes.value = [...nodes.value, createRelationNode(relation, current.objectTypes, position)]
  }
  rightOpen.value = false
  void revealNode(toNodeId(kind, targetId))
}

async function revealNode(nodeId: string) {
  await nextTick()
  canvasRef.value?.reveal(nodeId)
}

/** focus 参数指向的元素不在画布上时（尚未配置），临时放上来并把它已映射的数据集一起带出。 */
function ensureFocusNodes(nodeId: string) {
  const current = state.value
  if (!current || nodeIdSet.value.has(nodeId)) return
  if (nodeId.startsWith('object:')) {
    const object = current.objectTypes.find((item) => item.id === nodeId.slice('object:'.length))
    if (!object) return
    nodes.value = [...nodes.value, createObjectNode(object, nextLanePosition(nodes.value, 'object'))]
    for (const mapping of current.mappings) {
      if (mappingTargetId(mapping, current.objectTypes) !== object.id || !mapping.curatedDatasetId) continue
      const dataset = datasets.value.find((item) => item.id === mapping.curatedDatasetId)
      if (dataset && !nodes.value.some((node) => node.id === toNodeId('dataset', dataset.id))) {
        nodes.value = [...nodes.value, createDatasetNode(dataset, nextLanePosition(nodes.value, 'dataset'))]
      }
    }
  } else if (nodeId.startsWith('relation:')) {
    const relation = current.linkTypes.find((item) => item.id === nodeId.slice('relation:'.length))
    if (relation) nodes.value = [...nodes.value, createRelationNode(relation, current.objectTypes, nextLanePosition(nodes.value, 'relation'))]
  }
}

async function revealFocus() {
  const nodeId = focusToNodeId(route.query.focus)
  if (!nodeId) return
  ensureFocusNodes(nodeId)
  await nextTick()
  canvasRef.value?.focusNode(nodeId)
}

function syncAutoApply(datasetId: string, enabled: boolean) {
  const next = new Set(autoApply.value)
  if (enabled) next.add(datasetId)
  else next.delete(datasetId)
  autoApply.value = next
}

function applyAutoLayout() {
  if (!nodes.value.length) return
  const positions = autoLayout(nodes.value, edges.value)
  nodes.value = nodes.value.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position }))
  persistLayout()
  void nextTick(() => canvasRef.value?.fit())
}

function confirmClear() {
  if (!editable.value || !nodes.value.length) return
  clearOpen.value = true
}

function clearCanvas() {
  clearOpen.value = false
  nodes.value = []
  edges.value = []
  previewDatasetId.value = null
  canvasRef.value?.clearFocus()
}

/** 位置是与映射无关的展示元数据：拖完就写，不算未保存改动。失败只提示，不阻塞。 */
function persistLayout() {
  const current = state.value
  if (!current) return
  const positions = Object.fromEntries(nodes.value.map((node) => [layoutKey(node.id), { x: Math.round(node.position.x), y: Math.round(node.position.y) }]))
  if (!Object.keys(positions).length) return
  // 本地也记一份：保存映射后重建画布时沿用刚拖好的位置，不回到旧布局
  current.canvasLayout = { ...current.canvasLayout, ...positions }
  workspaceApi.saveLayout(ontologyId.value, { versionId: current.versionId, positions }).catch(() => {
    toast.add({ title: '节点位置保存失败', description: '再拖动一次可重试', color: 'warning', icon: 'i-lucide-triangle-alert' })
  })
}

// ---------- 预览 ----------

async function togglePreview(datasetId: string) {
  if (previewDatasetId.value === datasetId) {
    previewDatasetId.value = null
    return
  }
  previewDatasetId.value = datasetId
  await loadPreview(datasetId)
}

async function loadPreview(datasetId: string) {
  previewLoading.value = true
  previewError.value = null
  previewData.value = null
  try {
    const result = await datasetsApi.previewDataset(datasetId, { limit: 8 })
    if (previewDatasetId.value === datasetId) previewData.value = result
  } catch (error) {
    if (previewDatasetId.value !== datasetId) return
    previewError.value = error instanceof Error ? error.message : '读取数据集预览失败'
  } finally {
    if (previewDatasetId.value === datasetId) previewLoading.value = false
  }
}

// ---------- 保存 ----------

function locateIssue(issue: SaveIssue) {
  if (!issue.nodeId) return
  ensureFocusNodes(issue.nodeId)
  void nextTick(() => canvasRef.value?.focusNode(issue.nodeId!))
}

let idSeq = 0
function newId(prefix: 'map' | 'lm'): string {
  idSeq += 1
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${random}-${idSeq}`
}

async function save() {
  const current = state.value
  const versionId = requestedVersionId.value
  if (!current || !editable.value || !versionId || saving.value) return
  const plan = planMappingSave({
    workspace: current,
    datasets: datasets.value,
    nodes: nodes.value,
    edges: edges.value,
    autoApply: autoApply.value,
    newId,
  })
  conflict.value = null
  if (plan.issues.length) {
    saveIssues.value = plan.issues
    return
  }
  saveIssues.value = []
  saving.value = true
  try {
    const result = await mappingApi.saveMappings(ontologyId.value, versionId, {
      baseRevision: current.revision,
      mappings: plan.mappings,
      linkMappings: plan.linkMappings,
    })
    current.revision = result.revision
    current.mappings = result.mappings
    current.linkMappings = result.linkMappings
    rebuildCanvas()
    toast.add({ title: '映射已保存', description: `${plan.mappings.length} 个对象映射、${plan.linkMappings.length} 个关系映射`, color: 'success', icon: 'i-lucide-check' })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'conflict') {
      conflict.value = error.message
      return
    }
    toast.add({
      title: '保存失败',
      description: error instanceof Error ? error.message : undefined,
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  } finally {
    saving.value = false
  }
}

async function reload() {
  conflict.value = null
  await load()
}

function back() {
  requestLeave(detailTarget.value)
}

function goVersions() {
  void router.push(versionsTarget.value)
}

watch(ontologyId, () => {
  state.value = null
  nodes.value = []
  edges.value = []
  datasets.value = []
  void load()
})
watch(requestedVersionId, () => void load())

onMounted(() => void load())
</script>

<template>
  <div :class="$style.page">
    <header :class="$style.header">
      <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" square aria-label="返回本体详情" @click="back" />
      <h1 :class="$style.title">{{ headTitle }}</h1>
      <UBadge
        v-if="state"
        :label="`${state.version} ${MODE_LABEL[state.workspaceMode]}`"
        :color="state.editable ? 'primary' : 'neutral'"
        variant="subtle"
      />

      <div v-if="state" :class="$style.search">
        <UInput v-model="searchAll" icon="i-lucide-search" placeholder="搜索数据集、字段或本体元素" size="sm" class="w-full" aria-label="搜索数据集、字段或本体元素" />
      </div>

      <div :class="$style.actions">
        <UButton
          :class="$style.panelToggle"
          icon="i-lucide-database"
          label="数据资产"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="leftOpen = !leftOpen"
        />
        <UButton
          :class="$style.panelToggle"
          icon="i-lucide-boxes"
          label="本体清单"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="rightOpen = !rightOpen"
        />
        <UButton v-if="state" icon="i-lucide-layout-grid" label="自动布局" color="neutral" variant="outline" size="sm" :disabled="!nodes.length" @click="applyAutoLayout" />
        <UButton v-if="state" icon="i-lucide-trash-2" label="清空" color="neutral" variant="outline" size="sm" :disabled="!editable || !nodes.length" @click="confirmClear" />
        <UButton
          v-if="editable"
          icon="i-lucide-save"
          :label="saving ? '正在保存…' : '保存配置'"
          size="sm"
          :loading="saving"
          :disabled="!dirty || saving"
          @click="save"
        />
        <span v-else-if="state" :class="$style.readonly">
          <i :class="['icon', 'icon-eye']" aria-hidden="true"></i>
          只读快照
        </span>
      </div>
    </header>

    <div v-if="conflict || saveIssues.length" :class="$style.banners">
      <UAlert
        v-if="conflict"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="草稿已被其他人更新"
        :description="conflict"
      >
        <template #actions>
          <UButton label="重新加载" size="xs" color="warning" variant="outline" @click="reload" />
        </template>
      </UAlert>
      <UAlert
        v-if="saveIssues.length"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="保存前请处理以下问题"
        :close="true"
        @update:open="saveIssues = []"
      >
        <template #description>
          <ul :class="$style.issues">
            <li v-for="(issue, index) in saveIssues" :key="`${issue.title}:${index}`">
              <button type="button" :class="$style.issue" :disabled="!issue.nodeId" @click="locateIssue(issue)">
                <b>{{ issue.title }}</b>{{ issue.detail }}
              </button>
            </li>
          </ul>
        </template>
      </UAlert>
    </div>

    <div v-if="loading" :class="$style.state">
      <USkeleton :class="$style.skeleton" />
    </div>

    <div v-else-if="missingRelease" :class="$style.state">
      <UEmpty
        variant="naked"
        icon="i-lucide-git-branch"
        title="这个本体还没有发布版本"
        description="数据映射挂在版本上，请先在历史版本里从草稿开始配置。"
      >
        <template #actions>
          <UButton icon="i-lucide-history" label="打开历史版本" color="primary" variant="outline" @click="goVersions" />
          <UButton icon="i-lucide-arrow-left" label="返回本体详情" color="neutral" variant="ghost" @click="router.push(detailTarget)" />
        </template>
      </UEmpty>
    </div>

    <div v-else-if="loadError" :class="$style.state">
      <UEmpty variant="naked" icon="i-lucide-cloud-off" title="映射工作台加载失败" :description="loadError">
        <template #actions>
          <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load" />
          <UButton icon="i-lucide-arrow-left" label="返回本体详情" color="neutral" variant="ghost" @click="router.push(detailTarget)" />
        </template>
      </UEmpty>
    </div>

    <div v-else-if="state" :class="$style.workbench">
      <AssetPanel
        v-model:search="leftSearch"
        :class="[$style.asset, { [$style.open]: leftOpen }]"
        :datasets="datasets"
        :on-canvas="nodeIdSet"
        :auto-apply="autoApplySet"
        :editable="editable"
        :preview-id="previewDatasetId"
        @add="(datasetId) => { const dataset = datasets.find((item) => item.id === datasetId); if (dataset) addDataset(dataset) }"
        @preview="togglePreview"
        @auto-apply="syncAutoApply"
      />

      <main :class="$style.canvasArea">
        <div :class="$style.canvas">
          <MappingCanvas
            ref="canvasRef"
            v-model:nodes="nodes"
            v-model:edges="edges"
            :editable="editable"
            :preview-dataset-id="previewDatasetId"
            @preview="togglePreview"
            @layout="persistLayout"
          />
          <div v-if="!nodes.length" :class="$style.canvasEmpty">
            <p>从左侧加入数据集，从右侧加入对象或关系，然后拖动字段端口建立连线</p>
          </div>
        </div>
        <PreviewPanel
          v-if="previewDatasetId && previewDataset"
          :dataset-name="previewDataset.name"
          :columns="previewDataset.columns"
          :preview="previewData"
          :loading="previewLoading"
          :error="previewError"
          @close="previewDatasetId = null"
          @retry="loadPreview(previewDatasetId!)"
        />
      </main>

      <OntologyPanel
        :class="[$style.ontology, { [$style.open]: rightOpen }]"
        :object-types="state.objectTypes"
        :link-types="state.linkTypes"
        :edges="edges"
        :on-canvas="nodeIdSet"
        :editable="editable"
        :unmapped-count="unmappedCount"
        @add="addTarget"
      />
    </div>

    <UModal
      :open="clearOpen"
      title="清空画布"
      description="画布上的节点和连线会全部移除，保存配置后才会写入草稿。"
      @update:open="(open) => { if (!open) clearOpen = false }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="clearOpen = false" />
        <UButton label="清空画布" color="error" @click="clearCanvas" />
      </template>
    </UModal>

    <UModal
      :open="leavePending"
      title="离开映射工作台"
      description="当前还有未保存的映射更改，离开后这些改动会丢失。"
      @update:open="(open) => { if (!open) cancelLeave() }"
    >
      <template #footer>
        <UButton label="继续编辑" color="neutral" variant="outline" @click="cancelLeave" />
        <UButton label="放弃修改并离开" color="error" @click="confirmLeave" />
      </template>
    </UModal>
  </div>
</template>

<style module src="./index.module.css"></style>
