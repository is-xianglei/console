// 哨兵面板的数据与操作，照 OpenOntology useSentinelPanelController.ts。
// 草稿态的增删改、启停都写进图谱草稿（store.replaceSentinels，可撤销），随图谱一起保存；
// 当前发布读线上哨兵与触发记录，可以启停、静默和手动触发；试跑态展示冻结定义和本次隔离试跑的评估结果。

import { computed, ref, shallowRef, watch } from 'vue'
import { ApiError } from '@/http'
import * as governanceApi from '@/http/ontology/governance'
import type { Sentinel, SentinelCdcStatus } from '@/interfaces/ontology/model'
import { newId } from '../../model'
import { draftToSentinel, sentinelStatus, type SentinelDraft } from '../../sentinel-draft'
import {
  attachActionLogs,
  firingFromApi,
  firingsFromTrial,
  manualRunFiringIds as firingIdsOf,
  SENTINEL_STATE_REFRESH_CODES,
  type SentinelFiringView,
} from '../../sentinel-firings'
import type { GraphWorkspaceStore } from '../../store'

export type SentinelPanelTab = 'list' | 'firings'
export type DefinitionLoadState = 'idle' | 'loading' | 'ready' | 'error'

/** 动作日志接口允许的上限，触发记录里更早的动作结果查不到效果。 */
const ACTION_LOG_LIMIT = 500

const errorText = (error: unknown) => (error instanceof Error ? error.message : '请求失败')

export function useSentinelPanel(store: GraphWorkspaceStore) {
  const runtimeAccessible = computed(() => store.isRuntime.value)
  const definitionEditable = computed(() => store.editable.value)
  /** 同参考：当前发布态只能改运行开关（启停、静默），定义要进草稿改。 */
  const operationalEditable = runtimeAccessible
  /** 横幅按阶段区分：当前发布一律按 runtime 处理。 */
  const workspaceMode = computed(() => (runtimeAccessible.value ? 'runtime' : store.mode.value))

  const runtimeList = shallowRef<Sentinel[]>([])
  const runtimeFirings = shallowRef<SentinelFiringView[]>([])
  /** 变化执行链状态，只在当前发布态读。 */
  const cdcStatus = shallowRef<SentinelCdcStatus | null>(null)
  const definitionLoadState = ref<DefinitionLoadState>('idle')
  const error = ref<string | null>(null)
  const draft = shallowRef<SentinelDraft | null>(null)
  const tab = ref<SentinelPanelTab>('list')
  /** 手动触发进行中。 */
  const busy = ref(false)
  const operationalBusyId = ref<string | null>(null)
  /** 最近一次手动触发产生的触发记录，在触发日志里标「本次手动触发」。 */
  const manualRunFiringIds = shallowRef<Set<string>>(new Set())

  /** 非当前发布直接读工作区里的定义（草稿含未保存的修改）。 */
  const list = computed<Sentinel[]>(() => (runtimeAccessible.value ? runtimeList.value : store.structure.value.sentinels))
  const firings = computed<SentinelFiringView[]>(() => {
    if (runtimeAccessible.value) return runtimeFirings.value
    return workspaceMode.value === 'trial' ? firingsFromTrial(store.workspace.value?.trial_run) : []
  })

  const objectTypes = computed(() => store.structure.value.objectTypes)
  const linkTypes = computed(() => store.structure.value.linkTypes)
  const actions = computed(() => store.structure.value.actions)

  const objectTypeName = (id: string) => {
    const item = objectTypes.value.find((objectType) => objectType.id === id)
    return item ? item.display_name || item.name : '未选择'
  }
  const propertiesOf = (objectTypeId: string) => objectTypes.value.find((objectType) => objectType.id === objectTypeId)?.properties ?? []

  let requestSeq = 0

  async function refresh() {
    if (!runtimeAccessible.value) {
      definitionLoadState.value = 'ready'
      error.value = null
      cdcStatus.value = null
      return
    }
    const ontologyId = store.ontology.value?.id
    if (!ontologyId) return
    const releaseId = store.workspace.value?.version_id
    const seq = ++requestSeq
    // 失败必须可见：吞掉错误会把「后端挂了」伪装成「没有哨兵」；触发记录失败不挡定义展示
    definitionLoadState.value = 'loading'
    error.value = null
    // 动作日志只用来给触发记录补效果和错误，取不到不报错
    // 同参考：CDC 状态不带发布 ID，后端按当前发布统计
    const [definitions, history, actionLogs, cdc] = await Promise.allSettled([
      governanceApi.listSentinels(ontologyId, releaseId),
      governanceApi.listSentinelFirings(ontologyId, releaseId),
      governanceApi.listExecutionLogs(ontologyId, ACTION_LOG_LIMIT),
      governanceApi.getSentinelCdcStatus(ontologyId),
    ])
    if (seq !== requestSeq) return
    const loadErrors: string[] = []
    if (definitions.status === 'fulfilled') {
      runtimeList.value = definitions.value ?? []
      definitionLoadState.value = 'ready'
    } else {
      runtimeList.value = []
      definitionLoadState.value = 'error'
      loadErrors.push(`加载哨兵定义失败：${errorText(definitions.reason)}`)
    }
    if (history.status === 'fulfilled') {
      const views = (history.value ?? []).map(firingFromApi)
      runtimeFirings.value = actionLogs.status === 'fulfilled' ? attachActionLogs(views, actionLogs.value ?? []) : views
    } else {
      loadErrors.push(`加载触发日志失败：${errorText(history.reason)}`)
    }
    if (cdc.status === 'fulfilled') {
      cdcStatus.value = cdc.value
    } else {
      loadErrors.push(`加载变化执行链状态失败：${errorText(cdc.reason)}`)
    }
    error.value = loadErrors.length > 0 ? loadErrors.join('；') : null
  }

  watch([runtimeAccessible, () => store.ontology.value?.id, () => store.workspace.value?.version_id], () => void refresh(), { immediate: true })

  watch(definitionEditable, (editable) => {
    if (!editable) draft.value = null
  })

  function saveDraft() {
    const current = draft.value
    const ontologyId = store.ontology.value?.id
    if (!current || !ontologyId || !definitionEditable.value) return
    const id = current.id || newId()
    const sentinels = store.structure.value.sentinels
    const previous = sentinels.find((item) => item.id === id)
    const next = draftToSentinel(current, { id, ontologyId, previous })
    store.replaceSentinels(previous ? sentinels.map((item) => (item.id === id ? next : item)) : [...sentinels, next])
    draft.value = null
    error.value = null
  }

  function toggleDraftSentinel(sentinel: Sentinel) {
    if (!definitionEditable.value) return
    store.replaceSentinels(
      store.structure.value.sentinels.map((item) =>
        item.id === sentinel.id ? { ...item, enabled: !item.enabled, status: sentinelStatus(!item.enabled, item.muted) } : item,
      ),
    )
  }

  async function runNow() {
    const ontologyId = store.ontology.value?.id
    if (!ontologyId || !runtimeAccessible.value || busy.value) return
    busy.value = true
    manualRunFiringIds.value = new Set()
    try {
      const result = await governanceApi.runSentinels(ontologyId)
      await refresh()
      manualRunFiringIds.value = firingIdsOf(result)
      tab.value = 'firings'
    } catch (requestError) {
      error.value = `手动触发失败：${errorText(requestError)}`
    } finally {
      busy.value = false
    }
  }

  async function updateOperationalState(sentinel: Sentinel, patch: { enabled?: boolean; muted?: boolean }) {
    const ontologyId = store.ontology.value?.id
    if (!ontologyId || !operationalEditable.value) return
    if (!sentinel.release_id) {
      await refresh()
      error.value = '运行态列表缺少发布版本标识，已自动刷新；请确认后端发布状态'
      return
    }
    operationalBusyId.value = sentinel.id
    try {
      const updated = await governanceApi.updateSentinelState(ontologyId, sentinel.id, {
        ...patch,
        expected_release_id: sentinel.release_id,
        expected_generation: sentinel.enable_generation ?? 0,
      })
      runtimeList.value = runtimeList.value.map((item) => (item.id === updated.id ? updated : item))
      error.value = null
    } catch (requestError) {
      // 发布或代次已变：先刷新拿到最新状态，再显示原因
      if (requestError instanceof ApiError && requestError.code && SENTINEL_STATE_REFRESH_CODES.has(requestError.code)) await refresh()
      error.value = `修改运行状态失败：${errorText(requestError)}`
    } finally {
      operationalBusyId.value = null
    }
  }

  function removeSentinel(sentinel: Sentinel) {
    if (!definitionEditable.value) return
    store.replaceSentinels(store.structure.value.sentinels.filter((item) => item.id !== sentinel.id))
  }

  return {
    workspaceMode,
    runtimeAccessible,
    definitionEditable,
    operationalEditable,
    operationalBusyId,
    busy,
    manualRunFiringIds,
    definitionLoadState,
    error,
    list,
    firings,
    cdcStatus,
    draft,
    tab,
    objectTypes,
    linkTypes,
    actions,
    objectTypeName,
    propertiesOf,
    refresh,
    saveDraft,
    toggleDraftSentinel,
    updateOperationalState,
    runNow,
    removeSentinel,
  }
}

export type SentinelPanelController = ReturnType<typeof useSentinelPanel>
