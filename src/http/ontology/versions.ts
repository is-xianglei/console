import type { MockVersion } from '@/constants/ontology'
import { fingerprint } from '@/constants/ontology/random'
import type { DraftCreatePayload, PromotePayload } from '@/interfaces/ontology/api'
import type {
  ImpactReport,
  TrialPreflight,
  TrialRun,
  VersionDeleteResult,
  VersionNode,
  VersionTree,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { buildTrialRun, impactReport, preflight, reprojectRuntime } from './mock-engine'
import { currentRelease, findOntology, findVersion, keyOf, nowIso, respond, retired, settle, store } from './mock-store'

// 当前为 mock 实现（v2 版本接口，字段沿用后端 snake_case）。后端就绪后改为 request<T>('/v2/ontologies/...')，签名与返回值不变。

/** v3 → v3.N：同一父版本下取最大序号 +1，删除过的编号不复用。 */
function nextDraftNumber(parentNumber: string, used: string[]): string {
  const prefix = `${parentNumber}.`
  const taken = used.filter((item) => item.startsWith(prefix)).map((item) => item.slice(prefix.length)).filter((tail) => /^\d+$/.test(tail)).map(Number)
  return `${parentNumber}.${Math.max(0, ...taken) + 1}`
}

/** v3 → v4（取主版本号 +1）。 */
function nextReleaseNumber(current: string | null): string {
  const major = Number((current ?? 'v0').replace(/^v/, '').split('.')[0]) || 0
  return `v${major + 1}`
}

function versionIdFor(ontologyKey: string, number: string): string {
  return `ver-${ontologyKey}-${number.replace(/\./g, '-')}`
}

/** 版本树（GET /api/v2/ontologies/{id}/version-tree）。从未发布的本体 current_release_* 为 null。 */
export async function getVersionTree(id: string): Promise<VersionTree> {
  const ontology = findOntology(id)
  const release = currentRelease(ontology)
  return respond({
    current_release_id: release?.node.id ?? null,
    current_release_number: release?.node.version_number ?? null,
    current_release_version: release?.node.version_number ?? null,
    versions: [...ontology.versions].sort((a, b) => a.node.created_at.localeCompare(b.node.created_at)).map((item) => item.node),
  })
}

/** 从任意版本创建草稿（POST /api/v2/ontologies/{id}/versions/{sourceVersionId}/drafts），复制结构、布局与业务文档。 */
export async function createDraft(id: string, sourceVersionId: string, payload: DraftCreatePayload = {}): Promise<VersionNode> {
  await settle()
  const ontology = findOntology(id)
  const source = findVersion(ontology, sourceVersionId)
  const used = [...ontology.versions.map((item) => item.node.version_number), ...retired(id)]
  const number = nextDraftNumber(source.node.version_number, used)
  const version: MockVersion = {
    node: {
      id: versionIdFor(keyOf(ontology), number),
      version_number: number,
      version_label: payload.versionLabel?.trim() ?? '',
      description: payload.description?.trim() ?? '',
      parent_version_id: source.node.id,
      base_release_id: source.node.node_kind === 'release' ? source.node.id : source.node.base_release_id,
      promoted_from_id: null,
      node_kind: 'draft',
      lifecycle_status: 'editing',
      revision: 1,
      snapshot_hash: source.node.snapshot_hash,
      hasSemanticLayer: Boolean(source.semantic),
      semanticRevision: source.semantic?.semanticRevision ?? 0,
      created_by: 'admin',
      created_at: nowIso(),
      published_at: null,
      latest_trial: null,
    },
    snapshot: structuredClone(source.snapshot),
    canvasLayout: structuredClone(source.canvasLayout),
    semantic: structuredClone(source.semantic),
    semanticStale: source.semanticStale,
  }
  ontology.versions.push(version)
  ontology.info.updated_at = nowIso()
  return structuredClone(version.node)
}

/** 删除版本（DELETE /api/v2/ontologies/{id}/versions/{versionId}）：只能删没有下级分支的草稿/试跑版本，否则 409 version_not_deletable。 */
export async function deleteVersion(id: string, versionId: string): Promise<VersionDeleteResult> {
  await settle()
  const ontology = findOntology(id)
  const version = findVersion(ontology, versionId)
  const deletable = version.node.node_kind === 'draft' && (version.node.lifecycle_status === 'editing' || version.node.lifecycle_status === 'trial_ready')
  if (!deletable) throw new ApiError('发布版与已发布的分支不可删除', 'version_not_deletable', 409)
  if (ontology.versions.some((item) => item.node.parent_version_id === versionId)) {
    throw new ApiError('该版本下还有分支，不能删除', 'version_not_deletable', 409)
  }
  if (ontology.versions.length === 1) throw new ApiError('本体至少保留一个版本', 'version_not_deletable', 409)
  ontology.versions = ontology.versions.filter((item) => item.node.id !== versionId)
  retired(id).add(version.node.version_number)
  return { id: version.node.id, version_number: version.node.version_number }
}

/**
 * 隔离试跑（POST /api/v2/ontologies/{id}/versions/{versionId}/trial-runs）。只有编辑中的草稿可试跑（否则 409 trial_requires_editing_draft）。
 * 门禁不通过时返回 status=failed、result.errors 非空，版本仍为 editing；通过后版本变为 trial_ready，latest_trial 为本次结果。
 */
export async function runTrial(id: string, versionId: string): Promise<TrialRun> {
  await settle()
  const ontology = findOntology(id)
  const version = findVersion(ontology, versionId)
  if (version.node.node_kind !== 'draft' || version.node.lifecycle_status !== 'editing') {
    throw new ApiError('只有编辑中的草稿可以试跑；试跑通过的版本已冻结，如需修改请从它创建新草稿', 'trial_requires_editing_draft', 409)
  }
  const run = buildTrialRun(store(), ontology, version, nowIso())
  version.node.latest_trial = run
  if (run.status === 'passed') version.node.lifecycle_status = 'trial_ready'
  ontology.info.updated_at = nowIso()
  return structuredClone(run)
}

/** 试跑前置检查（POST /api/v2/ontologies/{id}/versions/{versionId}/trial-preflight）：逐项给出 pass / fail 与问题。 */
export async function trialPreflight(id: string, versionId: string): Promise<TrialPreflight> {
  await settle()
  const ontology = findOntology(id)
  return structuredClone(preflight(store(), ontology, findVersion(ontology, versionId)))
}

/**
 * 发布前影响分析（GET /api/v2/ontologies/{id}/versions/{versionId}/impact）。
 * total 为 +新增 ~修改 -删除；releaseReadiness.errors 按 targetId 归组即「按元素归组的问题」；只对草稿可用。
 */
export async function getImpact(id: string, versionId: string): Promise<ImpactReport> {
  const ontology = findOntology(id)
  const version = findVersion(ontology, versionId)
  if (version.node.node_kind !== 'draft') throw new ApiError('发布版没有影响分析，请选择草稿或试跑版本', 'impact_requires_draft', 409)
  return respond(impactReport(store(), ontology, version))
}

/**
 * 发布（POST /api/v2/ontologies/{id}/versions/{versionId}/promote）。需 trial_ready、trialRunId 与 impactHash 都与最新一致、无阻断项。
 * 成功后新建发布节点 vN（promoted_from_id=草稿），草稿与旧发布变为 superseded，本体 current_release_* / version 同步更新。返回新发布节点。
 */
export async function promote(id: string, versionId: string, payload: PromotePayload): Promise<VersionNode> {
  await settle()
  const world = store()
  const ontology = findOntology(id)
  const draft = findVersion(ontology, versionId)
  if (draft.node.node_kind !== 'draft') throw new ApiError('只能晋级草稿分支', 'promotion_requires_draft', 409)
  if (draft.node.lifecycle_status !== 'trial_ready') throw new ApiError('只有已通过并冻结的试跑态版本可以转为发布态', 'trial_ready_required', 409)
  const report = impactReport(world, ontology, draft)
  if (payload.trialRunId !== draft.node.latest_trial?.id) throw new ApiError('试跑记录已变化，请刷新后重试', 'trial_run_mismatch', 409)
  if (payload.impactHash !== report.impactHash) throw new ApiError('影响分析已变化，请重新查看发布前检查', 'impact_hash_mismatch', 409, { impactHash: report.impactHash })
  if (report.baseOutdated) throw new ApiError('草稿基线不是当前发布版', 'draft_base_outdated', 409)
  if (!report.releaseReadiness.ready) {
    throw new ApiError(`仍有 ${report.releaseReadiness.blockingCount} 项发布条件未满足`, 'release_blocked', 409, { errors: report.releaseReadiness.errors })
  }
  const previous = currentRelease(ontology)
  const number = nextReleaseNumber(previous?.node.version_number ?? null)
  const releaseId = versionIdFor(keyOf(ontology), number)
  const now = new Date()
  const release: MockVersion = {
    node: {
      id: releaseId,
      version_number: number,
      version_label: payload.versionLabel?.trim() || draft.node.version_label,
      description: draft.node.description,
      parent_version_id: previous?.node.id ?? null,
      base_release_id: releaseId,
      promoted_from_id: draft.node.id,
      node_kind: 'release',
      lifecycle_status: 'released',
      revision: 0,
      snapshot_hash: fingerprint(draft.snapshot),
      hasSemanticLayer: Boolean(draft.semantic),
      semanticRevision: draft.semantic?.semanticRevision ?? 0,
      created_by: 'admin',
      created_at: now.toISOString(),
      published_at: now.toISOString(),
      latest_trial: null,
    },
    snapshot: structuredClone(draft.snapshot),
    canvasLayout: structuredClone(draft.canvasLayout),
    semantic: structuredClone(draft.semantic),
    semanticStale: draft.semanticStale,
  }
  ontology.versions.push(release)
  draft.node.lifecycle_status = 'superseded'
  if (previous) previous.node.lifecycle_status = 'superseded'
  ontology.info.current_release_id = releaseId
  ontology.info.current_release_version = number
  ontology.info.version = number
  ontology.info.status = 'published'
  ontology.info.updated_at = now.toISOString()
  reprojectRuntime(world, ontology, release.snapshot, now)
  for (const item of ontology.runtime.dynamicSentinels) {
    item.trialCurrent = false
    item.canEnable = false
  }
  return structuredClone(release.node)
}
