<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import * as mappingApi from '@/http/ontology/mapping'
import * as ontologyApi from '@/http/ontology/ontologies'
import * as workspaceApi from '@/http/ontology/workspace'
import type { DatasetPreview, OntologyWorkspace, WorkspaceMode } from '@/interfaces/ontology/model'
import { useUnsavedGuard } from '@/hooks/useFormHelpers'
import { createUuidV4 } from '@/utils/uuid'
import AssetPanel from './components/asset-panel/index.vue'
import MappingCanvas from './components/mapping-canvas/index.vue'
import OntologyPanel from './components/ontology-panel/index.vue'
import PreviewPanel from './components/preview-panel/index.vue'
import {
  autoLayout,
  buildCanvas,
  buildMappingDatasets,
  createDatasetNode,
  createObjectNode,
  createRelationNode,
  focusToNodeId,
  layoutPositions,
  mappingTargetId,
  nextLanePosition,
  persistableNodeIds,
  planMappingSave,
  referencedDatasetIds,
  toNodeId,
  unconfiguredCounts,
  type MappingDataset,
  type MappingEdge,
  type MappingNode,
  type MappingNotice,
  type MappingWorkspaceInput,
  type SaveIssue,
} from './mapping-model'

defineOptions({ name: 'OntologyMappingPage' })

const props = withDefaults(defineProps<{
  embedded?: boolean
  ontologyId?: number
  versionId?: number | null
  refreshKey?: number
  readOnly?: boolean
}>(), { embedded: false, versionId: null, refreshKey: 0, readOnly: false })

const emit = defineEmits<{
  saved: []
  dirtyChange: [dirty: boolean]
  model: []
}>()

interface MappingState extends MappingWorkspaceInput {
  name: string
  version: string
  version_id: number
  revision: string
  workspace_mode: WorkspaceMode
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

// 路由里的 ID 是字符串，接口要 number
const ontologyId = computed(() => props.embedded ? props.ontologyId ?? NaN : Number(route.params.id))
const requestedVersionId = computed(() => props.embedded ? props.versionId : (typeof route.query.versionId === 'string' && route.query.versionId ? Number(route.query.versionId) : null))
const active = ref(true)
let pendingRefresh = false

const state = ref<MappingState | null>(null)
const ontologyName = ref('')
const datasets = ref<MappingDataset[]>([])
const nodes = ref<MappingNode[]>([])
const edges = ref<MappingEdge[]>([])
const autoApply = ref<Set<number>>(new Set())

const loading = ref(true)
const loadError = ref<string | null>(null)
const missingRelease = ref(false)
const saving = ref(false)

const leftSearch = ref('')
const rightSearch = ref('')
const previewDatasetId = ref<number | null>(null)
const previewData = ref<DatasetPreview | null>(null)
const previewLoading = ref(false)
const previewError = ref<string | null>(null)
const saveIssues = ref<SaveIssue[]>([])
const conflict = ref<string | null>(null)
/** 头部下方的常驻提示条（同参考 notice）：连线被拒、保存结果、位置保存失败、历史映射待补齐，手动关闭。 */
const notice = ref<MappingNotice | null>(null)
const clearOpen = ref(false)
const leftOpen = ref(false)
const rightOpen = ref(false)
const canvasRef = ref<InstanceType<typeof MappingCanvas> | null>(null)

const editable = computed(() => state.value?.editable === true && !props.readOnly)

/**
 * 同参考：加节点、删节点、连线增删、清空画布、切换自动灌入都算未保存改动，加载和保存成功后清零。
 * 节点位置属于布局，拖完单独保存，不算改动。
 */
const changed = ref(false)
const dirty = computed(() => editable.value && changed.value)
watch(dirty, (value) => emit('dirtyChange', value), { immediate: true })

function markChanged() {
  changed.value = true
}

const detailTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'data-mapping' } }))
const versionsTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'versions' } }))
/** 模型结构：回图谱编辑器，带上当前查看的版本 */
const graphTarget = computed(() => ({
  name: 'ontology-graph',
  params: { id: ontologyId.value },
  query: requestedVersionId.value ? { versionId: requestedVersionId.value } : {},
}))
const guard = useUnsavedGuard(computed(() => !props.embedded && dirty.value), {
  navigate: (target) => void router.push(target as Parameters<typeof router.push>[0]),
  // 确认放弃后清掉改动标记，否则跳转时路由守卫会再拦一次
  onConfirm: () => { changed.value = false },
})
const { pending: leavePending, requestLeave, cancelLeave, confirmLeave } = guard

const nodeIdSet = computed(() => new Set(nodes.value.map((node) => node.id)))
const autoApplySet = computed(() => new Set([...autoApply.value]))
const unmappedCount = computed(() => (state.value ? unconfiguredCounts(state.value, nodeIdSet.value) : { object: 0, relation: 0 }))

const NOTICE_STYLE = {
  good: { color: 'success', icon: 'i-lucide-circle-check' },
  bad: { color: 'error', icon: 'i-lucide-circle-alert' },
  warn: { color: 'warning', icon: 'i-lucide-circle-alert' },
} as const

const searchAll = computed({
  get: () => (leftSearch.value === rightSearch.value ? leftSearch.value : ''),
  set: (value: string) => {
    leftSearch.value = value
    rightSearch.value = value
  },
})

const headTitle = computed(() => props.embedded ? '数据映射' : `${ontologyName.value || state.value?.name || '本体'} · 数据映射`)
const previewDataset = computed(() => datasets.value.find((item) => item.id === previewDatasetId.value) ?? null)

// ---------- 加载 ----------

function applyWorkspace(workspace: OntologyWorkspace | MappingState) {
  state.value = {
    name: workspace.name,
    version: workspace.version,
    version_id: workspace.version_id,
    revision: workspace.revision,
    workspace_mode: workspace.workspace_mode,
    editable: workspace.editable,
    object_types: workspace.object_types,
    link_types: workspace.link_types,
    mappings: workspace.mappings,
    link_mappings: workspace.link_mappings,
    canvas_layout: workspace.canvas_layout ?? state.value?.canvas_layout,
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
  // 同参考：可编辑时发现历史映射没写稳定身份列，直接标为未保存，保存时由 planMappingSave 补上 __primary_key__
  const migrations = editable.value ? built.primaryKeyMigrations : 0
  changed.value = migrations > 0
  if (migrations > 0) notice.value = { tone: 'warn', text: `检测到 ${migrations} 个历史对象映射可补齐稳定身份列，请保存一次完成兼容升级。` }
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
  return base.map((item, index) => ({ ...item, columns: schemas[index] ?? [] }))
}

let loadSeq = 0

async function load(background = false) {
  const id = ontologyId.value
  if (!Number.isFinite(id) || id <= 0) {
    loading.value = false
    loadError.value = '请先将当前会话绑定到本体版本。'
    return
  }
  if (background && (loading.value || dirty.value || saving.value || !active.value)) {
    pendingRefresh = true
    return
  }
  pendingRefresh = false
  const seq = ++loadSeq
  if (!background) {
    loading.value = true
    loadError.value = null
    missingRelease.value = false
    conflict.value = null
    notice.value = null
    saveIssues.value = []
    previewDatasetId.value = null
  }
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
      if (background && state.value) {
        notice.value = { tone: 'warn', text: '映射更新读取失败，当前画布已保留。请稍后重试。' }
        return
      }
      if (error instanceof ApiError && error.code === 'current_release_missing') {
        missingRelease.value = true
        return
      }
      loadError.value = error instanceof Error ? error.message : '映射工作台加载失败'
      return
    }
    if (background && (dirty.value || saving.value || !active.value)) {
      pendingRefresh = true
      return
    }
    // 自己保存后也会收到会话刷新；版本未变时保留未连线节点、聚焦与视口。
    if (background && state.value?.version_id === workspaceResult.value.version_id && state.value.revision === workspaceResult.value.revision) {
      applyWorkspace(workspaceResult.value)
      return
    }
    const nextDatasets = await loadDatasets(workspaceResult.value)
    if (seq !== loadSeq) return
    if (background && (dirty.value || saving.value || !active.value)) {
      pendingRefresh = true
      return
    }
    applyWorkspace(workspaceResult.value)
    datasets.value = nextDatasets
    conflict.value = null
    loadError.value = null
    missingRelease.value = false
    saveIssues.value = []
    previewDatasetId.value = null
    rebuildCanvas()
  } catch (error) {
    if (seq !== loadSeq) return
    if (background && state.value) notice.value = { tone: 'warn', text: '映射更新读取失败，当前画布已保留。请稍后重试。' }
    else loadError.value = error instanceof Error ? error.message : '映射工作台加载失败'
  } finally {
    if (seq === loadSeq && !background) loading.value = false
  }
  // 画布在 loading 结束后才挂载，视口要等它渲染出来再居中
  if (seq !== loadSeq || !state.value) return
  await nextTick()
  if (active.value) canvasRef.value?.fit(!props.embedded)
  // 同参考：focus 指向的元素已在画布上才高亮，未配置的元素不在画布上，静默忽略
  const focusId = props.embedded ? null : focusToNodeId(route.query.focus)
  if (focusId && nodeIdSet.value.has(focusId)) canvasRef.value?.highlightNode(focusId)
}

// ---------- 画布操作 ----------

function addDataset(dataset: MappingDataset) {
  if (!editable.value || nodeIdSet.value.has(toNodeId('dataset', dataset.id))) return
  nodes.value = [...nodes.value, createDatasetNode(dataset, nextLanePosition(nodes.value, 'dataset'))]
  markChanged()
  leftOpen.value = false
  void revealNode(toNodeId('dataset', dataset.id))
}

function addTarget(kind: 'object' | 'relation', targetId: string) {
  const current = state.value
  if (!editable.value || !current || nodeIdSet.value.has(toNodeId(kind, targetId))) return
  const position = nextLanePosition(nodes.value, kind)
  if (kind === 'object') {
    const object = current.object_types.find((item) => item.id === targetId)
    if (!object) return
    nodes.value = [...nodes.value, createObjectNode(object, position)]
  } else {
    const relation = current.link_types.find((item) => item.id === targetId)
    if (!relation) return
    nodes.value = [...nodes.value, createRelationNode(relation, current.object_types, position)]
  }
  markChanged()
  rightOpen.value = false
  void revealNode(toNodeId(kind, targetId))
}

async function revealNode(nodeId: string) {
  await nextTick()
  canvasRef.value?.reveal(nodeId)
}

/** 点击的保存问题指向的节点已不在画布上时，临时放上来并把它已映射的数据集一起带出。 */
function ensureIssueNodes(nodeId: string) {
  const current = state.value
  if (!current || nodeIdSet.value.has(nodeId)) return
  if (nodeId.startsWith('object:')) {
    const object = current.object_types.find((item) => item.id === nodeId.slice('object:'.length))
    if (!object) return
    nodes.value = [...nodes.value, createObjectNode(object, nextLanePosition(nodes.value, 'object'))]
    for (const mapping of current.mappings) {
      if (mappingTargetId(mapping, current.object_types) !== object.id || !mapping.curated_dataset_id) continue
      const dataset = datasets.value.find((item) => item.id === mapping.curated_dataset_id)
      if (dataset && !nodes.value.some((node) => node.id === toNodeId('dataset', dataset.id))) {
        nodes.value = [...nodes.value, createDatasetNode(dataset, nextLanePosition(nodes.value, 'dataset'))]
      }
    }
  } else if (nodeId.startsWith('relation:')) {
    const relation = current.link_types.find((item) => item.id === nodeId.slice('relation:'.length))
    if (relation) nodes.value = [...nodes.value, createRelationNode(relation, current.object_types, nextLanePosition(nodes.value, 'relation'))]
  }
}

function syncAutoApply(datasetId: number, enabled: boolean) {
  const next = new Set(autoApply.value)
  if (enabled) next.add(datasetId)
  else next.delete(datasetId)
  autoApply.value = next
  markChanged()
}

function applyAutoLayout() {
  if (!nodes.value.length) return
  const positions = autoLayout(nodes.value, edges.value)
  nodes.value = nodes.value.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position }))
  // 同参考：自动布局只改位置，不动视口
  persistLayout()
}

function confirmClear() {
  if (!editable.value || !nodes.value.length) return
  clearOpen.value = true
}

function clearCanvas() {
  clearOpen.value = false
  nodes.value = []
  edges.value = []
  markChanged()
  previewDatasetId.value = null
  canvasRef.value?.clearFocus()
}

/**
 * 位置是与映射无关的展示元数据：拖完就写，不算未保存改动。失败只提示，不阻塞。
 * 同参考只写已保存映射引用到的节点，还没存过连线的草稿节点不写。
 */
function persistLayout() {
  const current = state.value
  if (!current) return
  const positions = layoutPositions(nodes.value, persistableNodeIds(current))
  if (!Object.keys(positions).length) return
  workspaceApi.saveLayout(ontologyId.value, { version_id: current.version_id, positions }).catch(() => {
    notice.value = { tone: 'warn', text: '节点位置保存失败，可再次拖动重试。' }
  })
}

// ---------- 预览 ----------

async function togglePreview(datasetId: number) {
  if (previewDatasetId.value === datasetId) {
    previewDatasetId.value = null
    return
  }
  previewDatasetId.value = datasetId
  await loadPreview(datasetId)
}

async function loadPreview(datasetId: number) {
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
  ensureIssueNodes(issue.nodeId)
  void nextTick(() => canvasRef.value?.focusNode(issue.nodeId!))
}

/** 新映射的元素 ID：UUID v4，非安全上下文时退回 getRandomValues（前缀参数只给测试注入固定值用，这里忽略）。 */
function newId(): string {
  return createUuidV4()
}

async function save() {
  const current = state.value
  const versionId = requestedVersionId.value
  if (!current || saving.value) return
  if (!editable.value || !versionId) {
    notice.value = { tone: 'bad', text: '只允许在可编辑的草稿版本中维护映射，请从版本演进创建草稿后重试。' }
    return
  }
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
    notice.value = { tone: 'bad', text: '当前草稿还有需要处理的问题，尚未写入数据库。' }
    return
  }
  saveIssues.value = []
  notice.value = null
  saving.value = true
  try {
    const result = await mappingApi.saveMappings(ontologyId.value, versionId, {
      base_revision: current.revision,
      mappings: plan.mappings,
      link_mappings: plan.linkMappings,
    })
    current.revision = result.revision
    current.mappings = result.mappings
    current.link_mappings = result.link_mappings
    // 同参考：画布保持原样（没连线的节点也留着），只清掉改动标记
    changed.value = false
    notice.value = { tone: 'good', text: `草稿映射已保存：${plan.mappings.length} 个对象映射、${plan.linkMappings.length} 个关系映射。` }
    emit('saved')
  } catch (error) {
    // 409 另有「草稿已被其他人更新」横幅和重新加载按钮
    if (error instanceof ApiError && error.code === 'conflict') {
      conflict.value = error.message
      return
    }
    notice.value = { tone: 'bad', text: error instanceof Error && error.message ? error.message : '保存失败，请检查映射配置后重试。' }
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

function openModelStructure() {
  if (props.embedded) {
    emit('model')
    return
  }
  requestLeave(graphTarget.value)
}

function goVersions() {
  void router.push(versionsTarget.value)
}

watch([ontologyId, requestedVersionId], () => {
  state.value = null
  nodes.value = []
  edges.value = []
  datasets.value = []
  changed.value = false
  void load()
})
watch(() => props.refreshKey, () => {
  if (props.embedded) void load(true)
})
watch([dirty, saving, loading], () => {
  if (pendingRefresh && !loading.value && !dirty.value && !saving.value && active.value) void load(true)
})

onActivated(() => {
  active.value = true
  if (pendingRefresh && !dirty.value && !saving.value) void load(true)
})
onDeactivated(() => { active.value = false })

onMounted(() => void load())
</script>

<template>
  <div :class="[$style.page, { [$style.embedded]: embedded }]">
    <header :class="$style.header">
      <UButton v-if="!embedded" icon="i-lucide-arrow-left" color="neutral" variant="ghost" square aria-label="返回本体详情" @click="back" />
      <div :class="$style.brand">
        <UIcon v-if="embedded" name="i-lucide-link" :class="$style.brandIcon" />
        <div :class="$style.brandText">
          <h1 :class="$style.title">{{ headTitle }}</h1>
          <p v-if="embedded" :class="$style.subtitle">{{ editable ? '草稿可编辑' : '只读查看' }} · 对象实体、实体关系与数据资产字段映射</p>
        </div>
      </div>
      <UBadge
        v-if="state && !embedded"
        :label="`${state.version} ${MODE_LABEL[state.workspace_mode]}`"
        :color="state.editable ? 'primary' : 'neutral'"
        variant="subtle"
      />

      <div v-if="state" :class="$style.search">
        <UInput v-model="searchAll" icon="i-lucide-search" placeholder="搜索画布节点、数据集或本体属性…" size="sm" class="w-full" aria-label="搜索画布节点、数据集或本体属性" />
      </div>

      <div :class="$style.actions">
        <UTooltip v-if="state && !embedded" text="返回模型结构">
          <UButton
            icon="i-lucide-boxes"
            label="模型结构"
            color="neutral"
            variant="outline"
            size="sm"
            @click="openModelStructure"
          />
        </UTooltip>
        <UButton
          :class="$style.panelToggle"
          icon="i-lucide-database"
          label="数据资产湖"
          aria-label="切换数据资产湖"
          color="neutral"
          variant="ghost"
          size="sm"
          :aria-expanded="leftOpen"
          :ui="{ label: $style.secondaryActionLabel }"
          @click="leftOpen = !leftOpen"
        />
        <UButton
          :class="$style.panelToggle"
          icon="i-lucide-boxes"
          label="本体清单"
          aria-label="切换本体清单"
          color="neutral"
          variant="ghost"
          size="sm"
          :aria-expanded="rightOpen"
          :ui="{ label: $style.secondaryActionLabel }"
          @click="rightOpen = !rightOpen"
        />
        <UButton v-if="state" icon="i-lucide-layout-grid" label="自动布局" aria-label="自动布局" color="neutral" variant="outline" size="sm" :ui="{ label: $style.secondaryActionLabel }" :disabled="!nodes.length" @click="applyAutoLayout" />
        <UButton v-if="editable" icon="i-lucide-trash-2" label="清空画布" aria-label="清空画布" color="neutral" variant="outline" size="sm" :ui="{ label: $style.secondaryActionLabel }" :disabled="!nodes.length" @click="confirmClear" />
        <UButton
          v-if="editable"
          icon="i-lucide-save"
          :label="saving ? '正在保存…' : dirty ? '保存配置' : '已保存'"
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

    <div v-if="conflict || notice || saveIssues.length" :class="$style.banners">
      <UAlert
        v-if="notice"
        :color="NOTICE_STYLE[notice.tone].color"
        variant="subtle"
        :icon="NOTICE_STYLE[notice.tone].icon"
        :title="notice.text"
        :close="true"
        role="status"
        @update:open="notice = null"
      />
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

    <div v-if="loading" :class="$style.state" role="status">
      <span :class="$style.loading">
        <UIcon name="i-lucide-loader-circle" :class="[$style.spinner, 'animate-spin']" />
        正在加载映射工作台…
      </span>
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
          <UButton v-if="!embedded" icon="i-lucide-arrow-left" label="返回本体详情" color="neutral" variant="ghost" @click="router.push(detailTarget)" />
        </template>
      </UEmpty>
    </div>

    <div v-else-if="loadError" :class="$style.state">
      <UEmpty variant="naked" icon="i-lucide-cloud-off" title="映射工作台加载失败" :description="loadError">
        <template #actions>
          <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load()" />
          <UButton v-if="!embedded" icon="i-lucide-arrow-left" label="返回本体详情" color="neutral" variant="ghost" @click="router.push(detailTarget)" />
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
            :dirty="dirty"
            :active="active"
            :fit-on-init="embedded"
            @preview="togglePreview"
            @layout="persistLayout"
            @change="markChanged"
            @notice="(value) => { notice = value }"
          />
          <div v-if="!nodes.length" :class="$style.canvasEmpty">
            <p>从左侧加入数据集，从右侧加入对象实体或实体关系，然后拖动字段端口建立连线</p>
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
        :object-types="state.object_types"
        :link-types="state.link_types"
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
      description="清空画布会把现有映射标记为待删除，只有点击“保存配置”后才会同步数据库。"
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
      description="当前还有未保存的映射更改，离开后这些前端草稿会丢失。确定离开吗？"
      @update:open="(open) => { if (!open) cancelLeave() }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="cancelLeave" />
        <UButton label="放弃修改并离开" color="error" @click="confirmLeave" />
      </template>
    </UModal>
  </div>
</template>

<style module src="./index.module.css"></style>
