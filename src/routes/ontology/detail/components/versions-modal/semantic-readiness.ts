import type { SemanticOverview } from '@/interfaces/ontology/model'

// 发布前检查里的「业务语义」区块纯逻辑：计数行、文档新鲜度、三面一致性。
// 后端字段可能缺项，统一先归一，脏数据不进展示层。

export interface SemanticCountRow {
  key: string
  label: string
  count: number
}

const CANVAS_LABELS: ReadonlyArray<[keyof SemanticOverview['canvas_counts'], string]> = [
  ['objects', '对象'],
  ['actors', '主体'],
  ['behaviors', '行为'],
  ['events', '事件'],
  ['rules', '规则'],
  ['processes', '流程'],
  ['scenarios', '场景'],
]

const STRUCTURE_LABELS: ReadonlyArray<[keyof SemanticOverview['structure_counts'], string]> = [
  ['object_types', '对象实体'],
  ['link_types', '实体关系'],
  ['actions', '执行动作'],
  ['functions', '激活函数'],
  ['sentinels', '哨兵'],
]

const ISSUE_CODE_LABELS: Record<string, string> = {
  semantic_business_missing: '结构缺业务语义',
  semantic_structure_missing: '画布模型未落地',
  semantic_signature_mismatch: '签名不一致',
  semantic_document_missing: '需求文档缺失',
  semantic_document_stale: '文档/画布已变更',
}

export function semanticIssueCodeLabel(code: string): string {
  return ISSUE_CODE_LABELS[code] || code
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/** 归一化：缺字段按 0 / 空集合兜底；结构不成对象时返回 null，调用方不渲染区块。 */
export function normalizeSemanticOverview(raw: unknown): SemanticOverview | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<SemanticOverview> & Record<string, unknown>
  const canvas = (value.canvas_counts ?? {}) as Record<string, unknown>
  const structure = (value.structure_counts ?? {}) as Record<string, unknown>
  const consistency = (value.consistency ?? {}) as { issue_count?: unknown; by_code?: Record<string, unknown> }
  const byCode: Record<string, number> = {}
  for (const [code, count] of Object.entries(consistency.by_code ?? {})) {
    const normalized = toCount(count)
    if (normalized > 0) byCode[code] = normalized
  }
  return {
    has_semantic_layer: Boolean(value.has_semantic_layer),
    document_title: typeof value.document_title === 'string' && value.document_title.trim() ? value.document_title : null,
    document_stale: Boolean(value.document_stale),
    canvas_counts: {
      objects: toCount(canvas.objects),
      actors: toCount(canvas.actors),
      behaviors: toCount(canvas.behaviors),
      events: toCount(canvas.events),
      rules: toCount(canvas.rules),
      scenarios: toCount(canvas.scenarios),
      processes: toCount(canvas.processes),
    },
    structure_counts: {
      object_types: toCount(structure.object_types),
      link_types: toCount(structure.link_types),
      actions: toCount(structure.actions),
      functions: toCount(structure.functions),
      sentinels: toCount(structure.sentinels),
    },
    consistency: { issue_count: toCount(consistency.issue_count), by_code: byCode },
  }
}

export function canvasCountRows(overview: SemanticOverview): SemanticCountRow[] {
  return CANVAS_LABELS.map(([key, label]) => ({ key, label, count: toCount(overview.canvas_counts?.[key]) }))
}

export function structureCountRows(overview: SemanticOverview): SemanticCountRow[] {
  return STRUCTURE_LABELS.map(([key, label]) => ({ key, label, count: toCount(overview.structure_counts?.[key]) }))
}

export interface ConsistencyView {
  tone: 'consistent' | 'diverged'
  text: string
  details: Array<{ code: string; label: string; count: number }>
}

export function consistencyView(overview: SemanticOverview): ConsistencyView {
  const { issue_count: issueCount, by_code: byCode } = overview.consistency
  if (issueCount === 0) return { tone: 'consistent', text: '三面一致', details: [] }
  const details = Object.entries(byCode)
    .map(([code, count]) => ({ code, label: semanticIssueCodeLabel(code), count }))
    .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code))
  return { tone: 'diverged', text: `${issueCount} 项不一致`, details }
}

export interface DocumentStateView {
  tone: 'ok' | 'stale' | 'none'
  text: string
}

export function documentStateView(overview: SemanticOverview): DocumentStateView {
  const title = overview.document_title || '需求文档'
  if (overview.document_stale) return { tone: 'stale', text: `${title} · 已过期` }
  if (!overview.document_title) return { tone: 'none', text: '尚未生成需求文档' }
  return { tone: 'ok', text: `${title} · 最新` }
}

/** 一致性明细按 code 分组：已知 code 按声明顺序，未知 code 按字典序排在后面。 */
export function groupCodesByLabel(details: Array<{ code: string; label: string; count: number }>): Array<{ code: string; label: string; count: number }> {
  const known = Object.keys(ISSUE_CODE_LABELS)
  return [...details].sort((left, right) => {
    const li = known.indexOf(left.code)
    const ri = known.indexOf(right.code)
    if (li !== -1 || ri !== -1) return (li === -1 ? known.length : li) - (ri === -1 ? known.length : ri)
    return left.code.localeCompare(right.code)
  })
}
