// 图谱编辑器的工作区状态：加载、结构编辑、撤销重做、保存、布局保存。
// 用 composable 而不是 pinia store，作用域天然限定在页面实例内，离开即销毁。

import { computed, ref, shallowRef } from 'vue'
import { ApiError } from '@/http'
import * as ontologiesApi from '@/http/ontology/ontologies'
import * as versionsApi from '@/http/ontology/versions'
import * as workspaceApi from '@/http/ontology/workspace'
import type { OntologyDetail, OntologyWorkspace } from '@/interfaces/ontology/model'
import type { WorkspaceSavePayload } from '@/interfaces/ontology/api'
import { applyLayout, fillMissingPositions, type LayoutAlgorithm, type LayoutDirection } from './layout'
import { estimateNodeSize } from './types'
import { createHistory } from './history'
import {
  addElement,
  applyDelete,
  buildExportPackage,
  createAction,
  createFunction,
  createLinkType,
  createObjectType,
  deleteImpact,
  EMPTY_STRUCTURE,
  findElement,
  kindLabel,
  layoutFromPositions,
  patchProperty,
  positionsFromLayout,
  removeProperty,
  structureOf,
  updateAction,
  updateFunction,
  updateLinkType,
  updateObjectType,
  type DeleteImpact,
  type ElementRef,
  type GraphStructure,
  type ImportResult,
  type LinkTypeInput,
  type Positions,
} from './model'

/** 画布节点卡片的近似尺寸，用于首次布局；实际尺寸由 xyflow 测量后回填。 */
export { NODE_WIDTH } from './types'

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict'
type LayoutStatus = 'idle' | 'saving' | 'saved' | 'error'

interface Snapshot {
  structure: GraphStructure
  positions: Positions
}

export interface LoadError {
  message: string
  code: string
  /** 未发布本体且未指定版本：引导去历史版本。 */
  missingRelease: boolean
  notFound: boolean
}

function toLoadError(error: unknown): LoadError {
  if (error instanceof ApiError) {
    return {
      message: error.message,
      code: error.code,
      missingRelease: error.code === 'current_release_missing',
      notFound: error.status === 404,
    }
  }
  return { message: error instanceof Error ? error.message : '加载失败', code: 'unknown', missingRelease: false, notFound: false }
}

export function useGraphWorkspace() {
  const ontology = shallowRef<OntologyDetail | null>(null)
  const workspace = shallowRef<OntologyWorkspace | null>(null)
  const structure = shallowRef<GraphStructure>(EMPTY_STRUCTURE)
  const positions = shallowRef<Positions>({})
  const loading = ref(false)
  const loadError = ref<LoadError | null>(null)

  const saveStatus = ref<SaveStatus>('idle')
  const saveError = ref('')
  /** 409 时服务端给出的最新修订戳。 */
  const conflictRevision = ref('')

  const layoutStatus = ref<LayoutStatus>('idle')
  const layoutError = ref('')

  const selected = shallowRef<ElementRef | null>(null)

  /** 与后端一致的基线结构，用来判断是否有未保存修改。 */
  let savedStructure: GraphStructure = EMPTY_STRUCTURE
  const revision = ref('')
  /** 坐标被整体替换（加载/撤销/布局/导入）时自增，画布据此重建节点数组。 */
  const layoutGeneration = ref(0)
  /** 只有用户主动跑自动布局时自增，画布据此把新布局贴合到视口。 */
  const autoLayoutGeneration = ref(0)

  const history = createHistory<Snapshot>()
  const historyState = ref({ canUndo: false, canRedo: false })

  let layoutTimer: ReturnType<typeof setTimeout> | null = null
  let layoutQueue: Promise<void> = Promise.resolve()
  let savedResetTimer: ReturnType<typeof setTimeout> | null = null

  const dirty = computed(() => structure.value !== savedStructure)
  const mode = computed(() => workspace.value?.workspaceMode ?? 'release')
  const editable = computed(() => Boolean(workspace.value?.editable))
  /** 当前发布既可能是 runtime 投影，也可能是 release 快照，两者都承载正式运行数据。 */
  const isCurrent = computed(() => Boolean(workspace.value?.isCurrentRelease))
  const isRuntime = computed(() => mode.value === 'runtime' || (mode.value === 'release' && isCurrent.value))

  /** 布局用的节点尺寸：按属性数与动作数估算，避免首次打开时卡片互相压住。 */
  function layoutNodes() {
    const actions = structure.value.actions
    return structure.value.objectTypes.map((item) => ({
      id: item.id,
      ...estimateNodeSize(item.properties.length, actions.filter((action) => action.objectTypeId === item.id).length),
    }))
  }

  const counts = computed(() => ({
    object: structure.value.objectTypes.length,
    link: structure.value.linkTypes.length,
    action: structure.value.actions.length,
    function: structure.value.functions.length,
  }))

  function refreshHistoryState() {
    historyState.value = { canUndo: history.canUndo, canRedo: history.canRedo }
  }

  /** 记录改动前的快照；key 用于把同一编辑框里的连续输入合并成一步。 */
  function mutate(next: Partial<Snapshot> & { structure: GraphStructure }, key?: string, moveLayout = false) {
    history.record({ structure: structure.value, positions: positions.value }, key)
    structure.value = next.structure
    if (next.positions) {
      positions.value = next.positions
      layoutGeneration.value += 1
    } else if (moveLayout) {
      layoutGeneration.value += 1
    }
    refreshHistoryState()
    if (saveStatus.value === 'saved') saveStatus.value = 'idle'
  }

  function applySnapshot(snapshot: Snapshot) {
    structure.value = snapshot.structure
    positions.value = snapshot.positions
    layoutGeneration.value += 1
    if (saveStatus.value === 'saved') saveStatus.value = 'idle'
  }

  function undo() {
    const snapshot = history.undo({ structure: structure.value, positions: positions.value })
    if (!snapshot) return
    applySnapshot(snapshot)
    refreshHistoryState()
    // 位置可能被撤销回旧值，画布与后端布局要跟着同步
    scheduleLayoutSave()
  }

  function redo() {
    const snapshot = history.redo({ structure: structure.value, positions: positions.value })
    if (!snapshot) return
    applySnapshot(snapshot)
    refreshHistoryState()
    scheduleLayoutSave()
  }

  function clearLayoutTimer() {
    if (layoutTimer !== null) {
      clearTimeout(layoutTimer)
      layoutTimer = null
    }
  }

  async function load(ontologyId: string, versionId: string | null) {
    loading.value = true
    loadError.value = null
    saveStatus.value = 'idle'
    saveError.value = ''
    selected.value = null
    clearLayoutTimer()
    try {
      const [detail, loaded] = await Promise.all([
        ontologiesApi.get(ontologyId),
        versionId
          ? workspaceApi.getVersionWorkspace(ontologyId, versionId)
          : workspaceApi.getCurrentReleaseWorkspace(ontologyId),
      ])
      ontology.value = detail
      workspace.value = loaded
      structure.value = structureOf(loaded)
      savedStructure = structure.value
      revision.value = loaded.revision
      const stored = positionsFromLayout(loaded.canvasLayout)
      // 从未排过版的对象和新建但没存过位置的对象，补到已有布局右侧
      const actionCount = new Map<string, number>()
      for (const action of loaded.actions) actionCount.set(action.objectTypeId, (actionCount.get(action.objectTypeId) ?? 0) + 1)
      const nodes = loaded.objectTypes.map((item) => ({ id: item.id, ...estimateNodeSize(item.properties.length, actionCount.get(item.id) ?? 0) }))
      const edges = loaded.linkTypes.map((item) => ({ source: item.sourceObjectTypeId, target: item.targetObjectTypeId }))
      const filled = fillMissingPositions(nodes, edges, stored)
      positions.value = filled
      layoutGeneration.value += 1
      history.clear()
      refreshHistoryState()
    } catch (error) {
      ontology.value = null
      workspace.value = null
      structure.value = EMPTY_STRUCTURE
      positions.value = {}
      loadError.value = toLoadError(error)
    } finally {
      loading.value = false
    }
  }

  async function save(): Promise<boolean> {
    const current = workspace.value
    const target = ontology.value
    if (!current || !target || !editable.value) return false
    if (saveStatus.value === 'saving') return false
    saveStatus.value = 'saving'
    saveError.value = ''
    const payload: WorkspaceSavePayload = {
      baseRevision: revision.value,
      objectTypes: structure.value.objectTypes,
      linkTypes: structure.value.linkTypes,
      actions: structure.value.actions,
      functions: structure.value.functions,
      sentinels: structure.value.sentinels,
      mappings: structure.value.mappings,
      linkMappings: structure.value.linkMappings,
    }
    try {
      const saved = await workspaceApi.saveVersionWorkspace(target.id, current.versionId, payload)
      workspace.value = saved
      revision.value = saved.revision
      savedStructure = structure.value
      saveStatus.value = 'saved'
      if (savedResetTimer !== null) clearTimeout(savedResetTimer)
      savedResetTimer = setTimeout(() => {
        savedResetTimer = null
        if (saveStatus.value === 'saved' && !dirty.value) saveStatus.value = 'idle'
      }, 3000)
      return true
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') {
        conflictRevision.value = String(error.details.currentRevision ?? '')
        saveStatus.value = 'conflict'
        saveError.value = error.message
        return false
      }
      saveError.value = error instanceof Error ? error.message : '保存失败'
      saveStatus.value = 'error'
      return false
    }
  }

  /** 冲突对话框里选择「取消」：留在本地改动，等用户自己决定下一步。 */
  function dismissConflict() {
    if (saveStatus.value !== 'conflict') return
    saveStatus.value = 'idle'
    saveError.value = ''
  }

  /** 所有状态（含只读）都允许保存布局：它是画布元数据，不是结构修改。 */
  function scheduleLayoutSave() {
    const current = workspace.value
    const target = ontology.value
    if (!current || !target) return
    clearLayoutTimer()
    layoutTimer = setTimeout(() => {
      layoutTimer = null
      const payload = layoutFromPositions(positions.value, structure.value.objectTypes.map((item) => item.id))
      const versionId = current.versionId
      layoutStatus.value = 'saving'
      layoutError.value = ''
      // 串行排队：拖动结束后连续触发多次时，后一次请求不会先落地覆盖新位置
      layoutQueue = layoutQueue
        .catch(() => undefined)
        .then(async () => {
          try {
            await workspaceApi.saveLayout(target.id, { versionId, positions: payload })
            if (workspace.value?.versionId !== versionId) return
            layoutStatus.value = 'saved'
            setTimeout(() => {
              if (layoutStatus.value === 'saved') layoutStatus.value = 'idle'
            }, 1800)
          } catch (error) {
            if (workspace.value?.versionId !== versionId) return
            layoutStatus.value = 'error'
            layoutError.value = error instanceof Error ? error.message : '布局保存失败'
          }
        })
    }, 650)
  }

  function select(ref_: ElementRef | null) {
    selected.value = ref_
  }

  function labelOf(id: string): string {
    return structure.value.objectTypes.find((item) => item.id === id)?.displayName ?? id
  }

  // ---------- 结构编辑 ----------

  function addObject(position?: { x: number; y: number }): string {
    const created = createObjectType(structure.value)
    const nextPositions = { ...positions.value }
    // 没有指定落点时放在已有布局右侧一列，避免新卡片叠在旧卡片上
    const known = Object.values(nextPositions)
    const anchor = position ?? {
      x: known.length ? Math.max(...known.map((point) => point.x)) + 300 : 80,
      y: known.length ? Math.min(...known.map((point) => point.y)) : 80,
    }
    nextPositions[created.id] = anchor
    mutate({ structure: addElement(structure.value, 'object', created), positions: nextPositions })
    select({ kind: 'object', id: created.id })
    return created.id
  }

  function addLink(input: LinkTypeInput): string {
    const created = createLinkType(input)
    mutate({ structure: addElement(structure.value, 'link', created) })
    select({ kind: 'link', id: created.id })
    return created.id
  }

  function addAction(objectTypeId: string): string {
    const created = createAction(structure.value, objectTypeId)
    mutate({ structure: addElement(structure.value, 'action', created) })
    select({ kind: 'action', id: created.id })
    return created.id
  }

  function addFunction(objectTypeId: string | undefined): string {
    const created = createFunction(structure.value, objectTypeId)
    mutate({ structure: addElement(structure.value, 'function', created) })
    select({ kind: 'function', id: created.id })
    return created.id
  }

  function patchObject(id: string, patch: Parameters<typeof updateObjectType>[2], key?: string) {
    mutate({ structure: updateObjectType(structure.value, id, patch) }, key)
  }

  function patchObjectProperty(objectId: string, propertyId: string, patch: Partial<Parameters<typeof patchProperty>[2]> & Record<string, unknown>) {
    const objectType = structure.value.objectTypes.find((item) => item.id === objectId)
    if (!objectType) return
    const nextPatch = patchProperty(objectType, propertyId, patch)
    mutate({ structure: updateObjectType(structure.value, objectId, nextPatch) }, `property:${propertyId}`)
  }

  function deleteObjectProperty(objectId: string, propertyId: string) {
    const objectType = structure.value.objectTypes.find((item) => item.id === objectId)
    if (!objectType) return
    mutate({ structure: updateObjectType(structure.value, objectId, removeProperty(objectType, propertyId)) })
  }

  function patchLink(id: string, patch: Parameters<typeof updateLinkType>[2], key?: string) {
    mutate({ structure: updateLinkType(structure.value, id, patch) }, key)
  }

  function patchAction(id: string, patch: Parameters<typeof updateAction>[2], key?: string) {
    mutate({ structure: updateAction(structure.value, id, patch) }, key)
  }

  function patchFunction(id: string, patch: Parameters<typeof updateFunction>[2], key?: string) {
    mutate({ structure: updateFunction(structure.value, id, patch) }, key)
  }

  function deleteElement(ref_: ElementRef): void {
    if (ref_.kind === 'sentinel') return
    const removedObjectIds = structure.value.objectTypes
      .filter((item) => item.id === ref_.id && ref_.kind === 'object')
      .map((item) => item.id)
    const nextStructure = applyDelete(structure.value, ref_)
    const nextPositions = { ...positions.value }
    for (const id of removedObjectIds) delete nextPositions[id]
    mutate({ structure: nextStructure, positions: nextPositions })
    if (selected.value && selected.value.kind === ref_.kind && selected.value.id === ref_.id) selected.value = null
  }

  function impactOf(ref_: ElementRef): DeleteImpact | null {
    return deleteImpact(structure.value, ref_)
  }

  function elementLabelOf(ref_: ElementRef): string {
    const element = findElement(structure.value, ref_)
    if (!element) return ''
    return `${kindLabel(ref_.kind)}「${element.displayName || element.name}」`
  }

  function autoLayout(algorithm: LayoutAlgorithm, direction: LayoutDirection = 'TB') {
    const edges = structure.value.linkTypes.map((item) => ({ source: item.sourceObjectTypeId, target: item.targetObjectTypeId }))
    const next = applyLayout(layoutNodes(), edges, { algorithm, direction })
    mutate({ structure: structure.value, positions: next }, `layout:${algorithm}:${direction}`, false)
    autoLayoutGeneration.value += 1
    scheduleLayoutSave()
  }

  /** 拖动结束后写回坐标：不进「未保存修改」，但可以撤销。 */
  function moveNodes(moves: Record<string, { x: number; y: number }>) {
    const changed = Object.entries(moves).some(([id, point]) => {
      const previous = positions.value[id]
      return !previous || previous.x !== point.x || previous.y !== point.y
    })
    if (!changed) return
    const next = { ...positions.value }
    for (const [id, point] of Object.entries(moves)) next[id] = point
    history.record({ structure: structure.value, positions: positions.value }, `move:${Object.keys(moves).join(',')}`)
    positions.value = next
    refreshHistoryState()
    scheduleLayoutSave()
  }

  function applyImport(result: Extract<ImportResult, { ok: true }>) {
    const nextStructure: GraphStructure = {
      ...structure.value,
      objectTypes: result.structure.objectTypes,
      linkTypes: result.structure.linkTypes,
      actions: result.structure.actions,
      functions: result.structure.functions,
      // 导入结构后，指向旧元素的对象/关系映射与哨兵都会悬空：保留会让保存被后端拒绝
      mappings: structure.value.mappings.filter((item) => !item.targetObjectTypeId || result.structure.objectTypes.some((type) => type.id === item.targetObjectTypeId)),
      linkMappings: structure.value.linkMappings.filter((item) => !item.linkTypeId || result.structure.linkTypes.some((type) => type.id === item.linkTypeId)),
      sentinels: structure.value.sentinels.filter((item) => item.bindings.every((binding) => result.structure.objectTypes.some((type) => type.id === binding.objectTypeId))),
    }
    const nodes = nextStructure.objectTypes.map((item) => ({ id: item.id, ...estimateNodeSize(item.properties.length, 0) }))
    const edges = nextStructure.linkTypes.map((item) => ({ source: item.sourceObjectTypeId, target: item.targetObjectTypeId }))
    const nextPositions = fillMissingPositions(nodes, edges, result.positions)
    mutate({ structure: nextStructure, positions: nextPositions })
    select(null)
  }

  function exportJson(): { fileName: string; content: string } | null {
    const target = ontology.value
    if (!target) return null
    const pkg = buildExportPackage(
      { id: target.id, name: target.name, domain: target.domain, description: target.description, icon: target.icon, version: workspace.value?.version ?? target.version, status: target.status },
      structure.value,
      positions.value,
    )
    const suffix = workspace.value?.version ?? 'current'
    return { fileName: `${target.name}-${suffix}-structure.json`, content: JSON.stringify(pkg, null, 2) }
  }

  /** 「当前发布 → 草稿」：找到可用基线并创建草稿，返回新草稿 ID。 */
  async function createDraftFrom(versionId: string): Promise<string> {
    const target = ontology.value
    if (!target) throw new Error('本体尚未加载')
    const tree = await versionsApi.getVersionTree(target.id)
    const source = tree.versions.find((item) => item.id === versionId)
    const label = source?.version_number ?? tree.current_release_version ?? '版本'
    const draft = await versionsApi.createDraft(target.id, versionId, {
      versionLabel: '模型修改',
      description: `基于 ${label} 创建`,
    })
    return draft.id
  }

  return {
    // 数据
    ontology,
    workspace,
    structure,
    positions,
    loading,
    loadError,
    counts,
    mode,
    editable,
    isRuntime,
    isCurrent,
    dirty,
    saveStatus,
    saveError,
    conflictRevision,
    layoutStatus,
    layoutError,
    layoutGeneration,
    autoLayoutGeneration,
    selection: selected,
    history: historyState,
    // 动作
    load,
    save,
    dismissConflict,
    undo,
    redo,
    select,
    labelOf,
    addObject,
    addLink,
    addAction,
    addFunction,
    patchObject,
    patchObjectProperty,
    deleteObjectProperty,
    patchLink,
    patchAction,
    patchFunction,
    deleteElement,
    impactOf,
    elementLabelOf,
    autoLayout,
    moveNodes,
    applyImport,
    exportJson,
    createDraftFrom,
    scheduleLayoutSave,
  }
}

export type GraphWorkspaceStore = ReturnType<typeof useGraphWorkspace>
