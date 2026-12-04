// 图谱编辑器的工作区状态：加载、结构编辑、撤销重做、保存、布局保存。
// 用 composable 而不是 pinia store，作用域天然限定在页面实例内，离开即销毁。

import { computed, ref, shallowRef } from 'vue'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import * as ontologiesApi from '@/http/ontology/ontologies'
import * as versionsApi from '@/http/ontology/versions'
import * as workspaceApi from '@/http/ontology/workspace'
import type { OntologyDetail, OntologyWorkspace } from '@/interfaces/ontology/model'
import type { WorkspaceSavePayload } from '@/interfaces/ontology/api'
import { applyLayout, fillMissingPositions, type LayoutAlgorithm, type LayoutDirection } from './layout'
import { estimateNodeSize } from './types'
import { createHistory } from './history'
import type { XY } from './edges'
import {
  addElement,
  applyDelete,
  buildExportPackage,
  collectionOf,
  createLinkType,
  deleteImpact,
  EMPTY_STRUCTURE,
  finalizeDefinition,
  findElement,
  kindLabel,
  layoutFromPositions,
  positionsFromLayout,
  structureOf,
  validationFailureMessage,
  type DefinitionElement,
  type DefinitionKind,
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

/**
 * 定义面板：和选中分开（单击只选中，双击才打开）。
 * create 打开空白表单，edit 编辑 id 对应的元素；position 是右键「在此新建对象」的落点。
 */
export interface DefinitionPanelState {
  mode: 'create' | 'edit'
  kind: DefinitionKind
  id?: string
  position?: XY
}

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

export function useGraphWorkspace(options?: { readOnly?: () => boolean }) {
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
  const panel = shallowRef<DefinitionPanelState | null>(null)
  /** 数据集 ID → 名称，属性来源字段血缘用；取不到时界面显示「数据集 #ID」。 */
  const datasetNames = shallowRef<Record<number, string>>({})

  /** 与后端一致的基线结构：布局只写其中已入库的对象。 */
  let savedStructure: GraphStructure = EMPTY_STRUCTURE
  /**
   * 有未保存修改（照参考 isDirty）：结构有过任何编辑就置真，撤销回原状也不清，只在保存、加载后清除。
   * 只动坐标（拖动、自动布局）不算，坐标走布局接口单独保存。
   */
  const dirtyFlag = ref(false)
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

  const dirty = computed(() => dirtyFlag.value)
  const mode = computed(() => workspace.value?.workspace_mode ?? 'release')
  const editable = computed(() => Boolean(workspace.value?.editable) && !options?.readOnly?.())
  /** 当前发布既可能是 runtime 投影，也可能是 release 快照，两者都承载正式运行数据。 */
  const isCurrent = computed(() => Boolean(workspace.value?.is_current_release))
  const isRuntime = computed(() => mode.value === 'runtime' || (mode.value === 'release' && isCurrent.value))

  /** 布局用的节点尺寸：按属性数与动作数估算，避免首次打开时卡片互相压住。 */
  function layoutNodes() {
    const actions = structure.value.actions
    return structure.value.objectTypes.map((item) => ({
      id: item.id,
      ...estimateNodeSize(item.properties.length, actions.filter((action) => action.object_type_id === item.id).length),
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
    if (next.structure !== structure.value) dirtyFlag.value = true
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
    if (snapshot.structure !== structure.value) dirtyFlag.value = true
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

  async function load(ontologyId: number, versionId: number | null) {
    loading.value = true
    loadError.value = null
    saveStatus.value = 'idle'
    saveError.value = ''
    selected.value = null
    panel.value = null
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
      dirtyFlag.value = false
      revision.value = loaded.revision
      const stored = positionsFromLayout(loaded.canvas_layout)
      // 从未排过版的对象和新建但没存过位置的对象，补到已有布局右侧
      const actionCount = new Map<string, number>()
      for (const action of loaded.actions) actionCount.set(action.object_type_id, (actionCount.get(action.object_type_id) ?? 0) + 1)
      const nodes = loaded.object_types.map((item) => ({ id: item.id, ...estimateNodeSize(item.properties.length, actionCount.get(item.id) ?? 0) }))
      const edges = loaded.link_types.map((item) => ({ source: item.source_object_type_id, target: item.target_object_type_id }))
      const filled = fillMissingPositions(nodes, edges, stored)
      positions.value = filled
      layoutGeneration.value += 1
      history.clear()
      refreshHistoryState()
      void loadDatasetNames(loaded)
    } catch (error) {
      ontology.value = null
      workspace.value = null
      structure.value = EMPTY_STRUCTURE
      savedStructure = EMPTY_STRUCTURE
      dirtyFlag.value = false
      positions.value = {}
      loadError.value = toLoadError(error)
    } finally {
      loading.value = false
    }
  }

  /** 映射引用的数据集名称：只为来源字段血缘显示，失败不影响画布。 */
  async function loadDatasetNames(loaded: OntologyWorkspace) {
    if (!loaded.mappings.some((item) => item.curated_dataset_id !== null)) {
      datasetNames.value = {}
      return
    }
    const [curated, overview] = await Promise.allSettled([datasetsApi.listCurated(), datasetsApi.getDatasetsOverview()])
    if (workspace.value?.version_id !== loaded.version_id) return
    const names: Record<number, string> = {}
    if (overview.status === 'fulfilled') for (const item of overview.value.items) names[item.id] = item.name
    if (curated.status === 'fulfilled') for (const item of curated.value) names[item.id] = item.name
    datasetNames.value = names
  }

  /** force：用户在冲突提示里选「强制覆盖」后才传，base_revision 置空，跳过版本比对（照参考 saveToBackend）。 */
  async function save(options: { force?: boolean } = {}): Promise<boolean> {
    const current = workspace.value
    const target = ontology.value
    if (!current || !target || !editable.value) return false
    if (saveStatus.value === 'saving') return false
    saveStatus.value = 'saving'
    saveError.value = ''
    // 保存请求期间仍可编辑：以发出去的结构为准，请求返回后还有新改动就继续算未保存
    const sent = structure.value
    const payload: WorkspaceSavePayload = {
      base_revision: options.force ? null : revision.value,
      object_types: sent.objectTypes,
      link_types: sent.linkTypes,
      actions: sent.actions,
      functions: sent.functions,
      sentinels: sent.sentinels,
      mappings: sent.mappings,
      link_mappings: sent.linkMappings,
    }
    try {
      const saved = await workspaceApi.saveVersionWorkspace(target.id, current.version_id, payload)
      workspace.value = saved
      revision.value = saved.revision
      const previous = new Set(savedStructure.objectTypes.map((item) => item.id))
      savedStructure = sent
      dirtyFlag.value = structure.value !== sent
      saveStatus.value = 'saved'
      // 新对象入库后才写它的坐标（照参考：布局只写已入库对象），否则重新打开会被重新排位
      if (sent.objectTypes.some((item) => !previous.has(item.id))) scheduleLayoutSave()
      if (savedResetTimer !== null) clearTimeout(savedResetTimer)
      savedResetTimer = setTimeout(() => {
        savedResetTimer = null
        if (saveStatus.value === 'saved' && !dirty.value) saveStatus.value = 'idle'
      }, 3000)
      return true
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') {
        conflictRevision.value = String(error.details.current_revision ?? '')
        saveStatus.value = 'conflict'
        saveError.value = error.message
        return false
      }
      if (error instanceof ApiError && error.code === 'validation_failed') {
        // 422：后端结构校验拒绝，提示带上前 3 条具体问题
        saveError.value = validationFailureMessage(error.message, error.details)
        saveStatus.value = 'error'
        return false
      }
      saveError.value = error instanceof Error ? error.message : '保存失败'
      saveStatus.value = 'error'
      return false
    }
  }

  /**
   * 所有状态（含只读）都允许保存布局：它是画布元数据，不是结构修改。
   * 只写已入库对象的坐标（照参考 Canvas persistedNodeIds），还没保存的新对象等保存成功后再写。
   */
  function scheduleLayoutSave() {
    const current = workspace.value
    const target = ontology.value
    if (!current || !target) return
    clearLayoutTimer()
    layoutTimer = setTimeout(() => {
      layoutTimer = null
      const payload = layoutFromPositions(positions.value, savedStructure.objectTypes.map((item) => item.id))
      if (Object.keys(payload).length === 0) return
      const versionId = current.version_id
      layoutStatus.value = 'saving'
      layoutError.value = ''
      // 串行排队：拖动结束后连续触发多次时，后一次请求不会先落地覆盖新位置
      layoutQueue = layoutQueue
        .catch(() => undefined)
        .then(async () => {
          try {
            await workspaceApi.saveLayout(target.id, { version_id: versionId, positions: payload })
            if (workspace.value?.version_id !== versionId) return
            layoutStatus.value = 'saved'
            setTimeout(() => {
              if (layoutStatus.value === 'saved') layoutStatus.value = 'idle'
            }, 1800)
          } catch (error) {
            if (workspace.value?.version_id !== versionId) return
            layoutStatus.value = 'error'
            layoutError.value = error instanceof Error ? error.message : '布局保存失败'
          }
        })
    }, 650)
  }

  function select(ref_: ElementRef | null) {
    selected.value = ref_
  }

  /** 打开空白创建表单；对象可带右键菜单的落点。 */
  function openCreate(kind: DefinitionKind, position?: XY) {
    if (!editable.value) return
    panel.value = { mode: 'create', kind, position }
  }

  /** 打开已有元素的定义面板，同时选中它。 */
  function openEdit(ref_: ElementRef) {
    if (ref_.kind === 'sentinel') return
    selected.value = ref_
    panel.value = { mode: 'edit', kind: ref_.kind, id: ref_.id }
  }

  function closePanel() {
    panel.value = null
  }

  function labelOf(id: string): string {
    return structure.value.objectTypes.find((item) => item.id === id)?.display_name ?? id
  }

  // ---------- 结构编辑 ----------

  /** 新对象的落点：没有指定时放在已有布局右侧一列，避免叠在旧卡片上。 */
  function nextObjectPosition(position?: XY): XY {
    if (position) return { x: Math.round(position.x), y: Math.round(position.y) }
    const known = Object.values(positions.value)
    return {
      x: known.length ? Math.max(...known.map((point) => point.x)) + 300 : 80,
      y: known.length ? Math.min(...known.map((point) => point.y)) : 80,
    }
  }

  /** 创建表单「应用到画布」：一次写入、一步撤销。返回新元素 ID。 */
  function commitCreate(kind: DefinitionKind, draft: DefinitionElement, position?: XY): string {
    const element = finalizeDefinition(kind, draft, 'create')
    const nextStructure = addElement(structure.value, kind, element)
    if (kind === 'object') {
      mutate({ structure: nextStructure, positions: { ...positions.value, [element.id]: nextObjectPosition(position) } })
    } else {
      mutate({ structure: nextStructure })
    }
    return element.id
  }

  /** 编辑表单「应用到画布」：整体替换该元素，一步撤销；没有实际改动时不记历史。 */
  function commitEdit(kind: DefinitionKind, draft: DefinitionElement) {
    const collection = collectionOf(kind)
    if (!collection) return
    const current = findElement(structure.value, { kind, id: draft.id })
    if (!current || JSON.stringify(current) === JSON.stringify(draft)) return
    const element = finalizeDefinition(kind, draft, 'edit')
    const items = structure.value[collection] as DefinitionElement[]
    mutate({ structure: { ...structure.value, [collection]: items.map((item) => (item.id === element.id ? element : item)) } })
  }

  /** 拖线确认框建关系（确认框保持原样，直接写入）。 */
  function addLink(input: LinkTypeInput): string {
    const created = createLinkType(input)
    mutate({ structure: addElement(structure.value, 'link', created) })
    select({ kind: 'link', id: created.id })
    return created.id
  }

  /**
   * 哨兵定义整体替换（哨兵面板专用）：新建、编辑、删除、草稿启停都走这里，一次调用记一步撤销。
   * 哨兵不画在画布上，不动坐标。
   */
  function replaceSentinels(next: GraphStructure['sentinels'], key?: string) {
    mutate({ structure: { ...structure.value, sentinels: next } }, key)
  }

  /**
   * 自治切换后同步动作的审批开关（照参考 AutonomyPanel.tsx:69-76）：改的是线上闸门，不进撤销栈、不标未保存，
   * 否则之后整体保存会用旧值把闸门改回去。
   */
  function syncActionApproval(actionId: string, requiresApproval: boolean) {
    const patch = (value: GraphStructure): GraphStructure => ({
      ...value,
      actions: value.actions.map((item) => (item.id === actionId ? { ...item, requires_approval: requiresApproval } : item)),
    })
    structure.value = patch(structure.value)
    savedStructure = patch(savedStructure)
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
    // 面板正在编辑的元素被删（含级联删掉的）就关掉面板
    const open = panel.value
    if (open?.mode === 'edit' && open.id && !findElement(nextStructure, { kind: open.kind, id: open.id })) panel.value = null
  }

  function impactOf(ref_: ElementRef): DeleteImpact | null {
    return deleteImpact(structure.value, ref_)
  }

  function elementLabelOf(ref_: ElementRef): string {
    const element = findElement(structure.value, ref_)
    if (!element) return ''
    return `${kindLabel(ref_.kind)}「${element.display_name || element.name}」`
  }

  function autoLayout(algorithm: LayoutAlgorithm, direction: LayoutDirection = 'TB') {
    const edges = structure.value.linkTypes.map((item) => ({ source: item.source_object_type_id, target: item.target_object_type_id }))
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
      mappings: structure.value.mappings.filter((item) => !item.target_object_type_id || result.structure.objectTypes.some((type) => type.id === item.target_object_type_id)),
      linkMappings: structure.value.linkMappings.filter((item) => !item.link_type_id || result.structure.linkTypes.some((type) => type.id === item.link_type_id)),
      sentinels: structure.value.sentinels.filter((item) => item.bindings.every((binding) => result.structure.objectTypes.some((type) => type.id === binding.object_type_id))),
    }
    const nodes = nextStructure.objectTypes.map((item) => ({ id: item.id, ...estimateNodeSize(item.properties.length, 0) }))
    const edges = nextStructure.linkTypes.map((item) => ({ source: item.source_object_type_id, target: item.target_object_type_id }))
    const nextPositions = fillMissingPositions(nodes, edges, result.positions)
    mutate({ structure: nextStructure, positions: nextPositions })
    select(null)
    closePanel()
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
  async function createDraftFrom(versionId: number): Promise<number> {
    const target = ontology.value
    if (!target) throw new Error('本体尚未加载')
    const tree = await versionsApi.getVersionTree(target.id)
    const source = tree.versions.find((item) => item.id === versionId)
    const label = source?.version_number ?? tree.current_release_version ?? '版本'
    const draft = await versionsApi.createDraft(target.id, versionId, {
      version_label: '模型修改',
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
    panel,
    datasetNames,
    history: historyState,
    // 动作
    load,
    save,
    undo,
    redo,
    select,
    openCreate,
    openEdit,
    closePanel,
    labelOf,
    commitCreate,
    commitEdit,
    addLink,
    replaceSentinels,
    syncActionApproval,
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
