import { ApiError } from '@/http'
import type { InstanceCatalog, OntologyOverview, OntologyWorkspace, RuntimeDay } from '@/interfaces/ontology/model'

// 本体还没有发布版本时，各标签按「空的发布版本」展示：布局照常，各区块显示自己的空态。
// 现在新建本体和参考项目一样自带空的 v0 发布；这里兜底的是改动之前建的本体（只有 v0 草稿、没有发布），
// 给它们补同样的空数据，不发必然 409 的请求。

const DAY_MS = 24 * 60 * 60 * 1000

function isoDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10)
}

/** 后端报「本体还没有发布」（发布指针刚被撤掉、页面还拿着旧的本体详情时会遇到）。 */
export function isReleaseMissing(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'current_release_missing'
}

/** start～end（含两端，UTC 日期 YYYY-MM-DD）每天一个零值桶，趋势图照常画出坐标轴。 */
export function emptyRuntimeDays(start: string, end: string): RuntimeDay[] {
  const days: RuntimeDay[] = []
  const last = Date.parse(`${end}T00:00:00Z`)
  for (let time = Date.parse(`${start}T00:00:00Z`); time <= last; time += DAY_MS) {
    days.push({ date: isoDate(time), firings: { fired: 0, error: 0 }, action_runs: { success: 0, failed: 0 } })
  }
  return days
}

export function emptyOverview(now: Date = new Date()): OntologyOverview {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return {
    release: { id: 0, version: '', published_at: null },
    model: {
      object_types: 0,
      link_types: 0,
      actions: 0,
      actions_requiring_approval: 0,
      functions: 0,
      sentinels: { total: 0, enabled: 0, muted: 0 },
    },
    data: {
      instances: 0,
      instances_by_source: {},
      link_instances: 0,
      mappings: { total: 0, bound: 0, name_match: 0, auto_create: 0, auto_apply: 0 },
      top_types: [],
    },
    runtime: {
      pending_approvals: 0,
      decisions: { total: 0, approved: 0, rejected: 0, recent_approval_rate: null },
      firings_7d: { total: 0, fired: 0, error: 0 },
      action_runs_7d: { total: 0, success: 0, failed: 0 },
      daily_7d: emptyRuntimeDays(isoDate(today - 6 * DAY_MS), isoDate(today)),
    },
    facts: { total: 0, by_kind: {} },
    health: [],
  }
}

export function emptyCatalog(): InstanceCatalog {
  return {
    release: { id: 0, version: '', published_at: null },
    object_types: [],
    link_types: [],
    legacy_projection: {
      object_instances: 0,
      link_instances: 0,
      total: 0,
      can_adopt: false,
      recommended_action: 'none',
      blocking_reasons: [],
    },
  }
}

export function emptyReleaseWorkspace(ontology: { id: number; name: string }): OntologyWorkspace {
  return {
    id: ontology.id,
    name: ontology.name,
    version: '',
    version_id: 0,
    revision: '',
    workspace_mode: 'release',
    editable: false,
    is_current_release: false,
    node_kind: 'release',
    lifecycle_status: 'released',
    published_at: null,
    object_types: [],
    link_types: [],
    actions: [],
    functions: [],
    sentinels: [],
    mappings: [],
    link_mappings: [],
    canvas_layout: {},
    instances: [],
    link_instances: [],
    execution_logs: [],
    trial_run: null,
  }
}
