import { computed, ref } from 'vue'
import * as datasetsApi from '@/http/ontology/datasets'
import * as governanceApi from '@/http/ontology/governance'
import * as instancesApi from '@/http/ontology/instances'
import * as overviewApi from '@/http/ontology/overview'
import * as workspaceApi from '@/http/ontology/workspace'
import { createQuery, type Query } from './query'

/**
 * 治理推演页的全部数据源。按刷新节奏分两组：
 * - 运行态（待审批、自治、哨兵、触发、事实、日志、总览）：后台轮询与「立即刷新」都会重拉；
 * - 结构与上游（发布快照、实例目录、数据集、管道）：只在进入页面、换发布版或手动重试时拉，发布期内基本不变。
 */
export function useGovernanceData(ontologyId: string, releaseId: () => string | null) {
  const factKind = ref('')

  const pending = createQuery(() => governanceApi.listPendingActions(ontologyId, releaseId()))
  const autonomy = createQuery(() => governanceApi.getAutonomy(ontologyId, releaseId()))
  const sentinels = createQuery(() => governanceApi.listSentinels(ontologyId, releaseId()))
  const firings = createQuery(() => governanceApi.listSentinelFirings(ontologyId, releaseId()))
  const facts = createQuery(() => governanceApi.listRecentFacts(ontologyId, { limit: 50, kind: factKind.value || undefined, release_id: releaseId() }))
  const logs = createQuery(() => governanceApi.listExecutionLogs(ontologyId))
  const overview = createQuery(() => overviewApi.getOverview(ontologyId))

  const workspace = createQuery(() => workspaceApi.getCurrentReleaseWorkspace(ontologyId))
  const catalog = createQuery(() => instancesApi.getCatalog(ontologyId))
  const curated = createQuery(() => datasetsApi.listCurated())
  const datasetsOverview = createQuery(() => datasetsApi.getDatasetsOverview())
  const pipelines = createQuery(() => datasetsApi.listPipelines())

  const polled: Array<Query<unknown>> = [pending, autonomy, sentinels, firings, facts, logs, overview]
  const structural: Array<Query<unknown>> = [workspace, catalog, curated, datasetsOverview, pipelines]
  const all = [...polled, ...structural]

  const fetching = computed(() => polled.some((query) => query.fetching.value))
  const failed = computed(() => polled.some((query) => query.error.value !== null))
  const lastUpdatedAt = computed(() => Math.max(0, ...polled.map((query) => query.updatedAt.value)))
  /** 任一查询报发布版已变化：外壳需要重新拉本体，换到新的发布指针。 */
  const releaseChanged = computed(() => all.some((query) => query.errorCode.value === 'release_context_changed'))

  async function refreshPolled() {
    // 结构类查询失败过的也一并重试，「立即刷新」后不该还挂着错误
    await Promise.all([...polled, ...structural.filter((query) => query.error.value)].map((query) => query.run()))
  }

  async function loadAll() {
    await Promise.all(all.map((query) => query.run()))
  }

  function resetAll() {
    for (const query of all) query.reset()
  }

  async function setFactKind(kind: string) {
    if (factKind.value === kind) return
    factKind.value = kind
    facts.reset()
    await facts.run()
  }

  /** 只重试给定区块里失败或还没数据的查询。 */
  async function retry(queries: Array<Query<unknown>>) {
    await Promise.all(queries.filter((query) => query.error.value || query.data.value === null).map((query) => query.run()))
  }

  return {
    factKind,
    pending,
    autonomy,
    sentinels,
    firings,
    facts,
    logs,
    overview,
    workspace,
    catalog,
    curated,
    datasetsOverview,
    pipelines,
    fetching,
    failed,
    lastUpdatedAt,
    releaseChanged,
    refreshPolled,
    loadAll,
    resetAll,
    setFactKind,
    retry,
  }
}

export type GovernanceData = ReturnType<typeof useGovernanceData>
