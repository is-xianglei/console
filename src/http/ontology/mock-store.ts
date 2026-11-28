// 本体模块 mock 的内存库与公共工具：所有 src/http/ontology/*.ts 共享同一份模拟世界，
// 写操作直接改这里，读接口返回深拷贝。后端就绪后各 http 函数改为 request<T>()，本文件随之删除。

import { buildOntologyWorld, ontologyKey, type MockOntology, type MockOntologyWorld, type MockVersion } from '@/constants/ontology'
import type { OntologyListItem } from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { seedTrialRuns } from './mock-engine'

let mockDelay = 300
let world: MockOntologyWorld = createWorld(new Date())
/** 本体 ID → 已用过的版本号（删除后不复用）。 */
let retiredNumbers = new Map<string, Set<string>>()
let seq = 0

function createWorld(now: Date): MockOntologyWorld {
  const created = structuredClone(buildOntologyWorld(now))
  seedTrialRuns(created)
  return created
}

/** 测试用：设置模拟延迟（毫秒），传 0 跳过等待。 */
export function setOntologyMockDelay(ms: number): void {
  mockDelay = ms
}

/** 测试用：按给定时间重建模拟世界。 */
export function resetOntologyMockStore(now: Date = new Date()): void {
  world = createWorld(now)
  retiredNumbers = new Map()
  seq = 0
}

export function store(): MockOntologyWorld {
  return world
}

/** 模拟网络延迟后返回值的深拷贝。 */
export function respond<T>(value: T): Promise<T> {
  const copy = structuredClone(value)
  return new Promise((resolve) => setTimeout(() => resolve(copy), mockDelay))
}

/** 写操作前的模拟网络延迟。 */
export function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, mockDelay))
}

export function nextSeq(): number {
  seq += 1
  return seq
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function retired(ontologyId: string): Set<string> {
  const set = retiredNumbers.get(ontologyId) ?? new Set<string>()
  retiredNumbers.set(ontologyId, set)
  return set
}

// ---------- 查找 ----------

export function findOntology(ontologyId: string): MockOntology {
  const ontology = world.ontologies.find((item) => item.info.id === ontologyId)
  if (!ontology) throw new ApiError('本体不存在或已删除', 'ontology_not_found', 404)
  return ontology
}

export function findVersion(ontology: MockOntology, versionId: string): MockVersion {
  const version = ontology.versions.find((item) => item.node.id === versionId)
  if (!version) throw new ApiError('版本不存在或已删除', 'version_not_found', 404)
  return version
}

export function currentRelease(ontology: MockOntology): MockVersion | null {
  const id = ontology.info.current_release_id
  return id ? ontology.versions.find((item) => item.node.id === id) ?? null : null
}

/** 治理、实例、总览等运行态接口的前置：本体必须已有当前发布。 */
export function requireCurrentRelease(ontology: MockOntology, expectedReleaseId?: string | null): MockVersion {
  const release = currentRelease(ontology)
  if (!release) {
    throw new ApiError('本体尚未建立当前发布指针，治理数据已拒绝加载', 'current_release_missing', 409)
  }
  if (expectedReleaseId && expectedReleaseId !== release.node.id) {
    throw new ApiError('当前发布版本已变化，请刷新页面', 'release_context_changed', 409, {
      expectedReleaseId,
      currentReleaseId: release.node.id,
    })
  }
  return release
}

/** 当前发布；从未发布时取最近创建的版本（用于列表计数与导出）。 */
export function effectiveVersion(ontology: MockOntology): MockVersion | null {
  return currentRelease(ontology)
    ?? [...ontology.versions].sort((a, b) => b.node.created_at.localeCompare(a.node.created_at))[0]
    ?? null
}

export function toListItem(ontology: MockOntology): OntologyListItem {
  const snapshot = effectiveVersion(ontology)?.snapshot
  return {
    ...ontology.info,
    entity_count: snapshot?.objectTypes.length ?? 0,
    relation_count: snapshot?.linkTypes.length ?? 0,
    action_count: snapshot?.actions.length ?? 0,
    sentinel_count: snapshot?.sentinels.length ?? 0,
  }
}

export function keyOf(ontology: MockOntology): string {
  return ontologyKey(ontology.info.id)
}
