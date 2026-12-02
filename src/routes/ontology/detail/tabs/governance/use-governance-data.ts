import { computed, ref } from 'vue'
import * as datasetsApi from '@/http/ontology/datasets'
import * as governanceApi from '@/http/ontology/governance'
import * as instancesApi from '@/http/ontology/instances'
import * as overviewApi from '@/http/ontology/overview'
import * as workspaceApi from '@/http/ontology/workspace'
import { emptyCatalog, emptyOverview, emptyReleaseWorkspace } from '../../empty-release'
import { createQuery, type Query } from './query'

/**
 * 治理推演页的全部数据源。按刷新节奏分两组：
 * - 运行态（待审批、自治、哨兵、触发、事实、日志、总览）：后台轮询与「立即刷新」都会重拉；
 * - 结构与上游（发布快照、实例目录、数据集、管道）：只在进入页面、换发布版或手动重试时拉，发布期内基本不变。
 * 还没有发布版本时，发布相关的查询直接给空数据（同空的发布版本），各区块照常显示自己的空态。
 */
export function useGovernanceData(ontologyId: number, releaseId: () => number | null) {
  const factKind = ref('')

  function released<T>(fetcher: () => Promise<T>, empty: () => T): () => Promise<T> {
    return () => (releaseId() == null ? Promise.resolve(empty()) : fetcher())
  }

  const pending = createQuery(released(() => governanceApi.listPendingActions(ontologyId, releaseId()), () => []))
  const autonomy = createQuery(released(() => governanceApi.getAutonomy(ontologyId, releaseId()), () => []))
  const sentinels = createQuery(released(() => governanceApi.listSentinels(ontologyId, releaseId()), () => []))
  const firings = createQuery(released(() => governanceApi.listSentinelFirings(ontologyId, releaseId()), () => []))
  const facts = createQuery(released(
    () => governanceApi.listRecentFacts(ontologyId, { limit: 50, kind: factKind.value || undefined, release_id: releaseId() }),
    () => [],
  ))
  const logs = createQuery(released(() => governanceApi.listExecutionLogs(ontologyId), () => []))
  const overview = createQuery(released(() => overviewApi.getOverview(ontologyId), () => emptyOverview()))

  const workspace = createQuery(released(
    () => workspaceApi.getCurrentReleaseWorkspace(ontologyId),
    () => emptyReleaseWorkspace({ id: ontologyId, name: '' }),
  ))
  const catalog = createQuery(released(() => instancesApi.getCatalog(ontologyId), emptyCatalog))
  const curated = createQuery(() => datasetsApi.listCurated())
  const datasetsOverview = createQuery(() => datasetsApi.getDatasetsOverview())
  const pipelines = createQuery(() => datasetsApi.listPipelines())

  const polled: Array<Query<unknown>> = [pending, autonomy, sentinels, firings, facts, logs, overview]
  const structural: Array<Query<unknown>> = [workspace, catalog, curated, datasetsOverview, pipelines]
  const all = [...polled, ...structural]

  const fetching = computed(() => polled.some((query) => query.fetching.value))
  const failed = computed(() => polled.some((query) => query.error.value !== null))
  const lastUpdatedAt = computed(() => Math.max(0, ...polled.map((query) => query.updatedAt.value)))
  /** 任一查询报发布版已变化（release_context_changed）时的错误原因：页面提示后由用户点「重新加载」。 */
  const releaseContextError = computed(() => all.find((query) => query.errorCode.value === 'release_context_changed')?.error.value ?? null)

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
    releaseContextError,
    refreshPolled,
    loadAll,
    resetAll,
    setFactKind,
    retry,
  }
}

export type GovernanceData = ReturnType<typeof useGovernanceData>
