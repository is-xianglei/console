/** 业务澄清 / 在线配置工作台的接口类型（对应 AgentOS ontology/exploration）。 */

export type CanvasKind =
  | 'objects'
  | 'actors'
  | 'behaviors'
  | 'events'
  | 'rules'
  | 'scenarios'
  | 'processes'

export interface CanvasAttribute {
  id?: number
  name: string
  display_name?: string | null
  type_hint?: string
  required?: boolean
  enum?: string[]
  notes?: string
}

export interface CanvasRelation {
  id?: number
  target: string
  name?: string | null
  display_name?: string | null
  cardinality?: string | null
}

export interface CanvasProcessStep {
  id?: number
  seq?: number | null
  name: string
  actor?: string
  behavior?: string
  inputs?: string[]
  outputs?: string[]
}

export interface CanvasProcessBranch {
  id?: number
  from_step?: string | number | null
  to_step?: string | number | null
  condition?: string
  kind?: string
}

export interface CanvasMetric {
  id?: number
  name: string
  formula?: string
  source_objects?: string[]
}

export interface CanvasElement {
  id: number
  name: string
  display_name?: string | null
  description?: string
  key_attribute?: string | null
  /** actors 的 person / org / system / role */
  kind?: string
  actor?: string
  object?: string
  trigger?: string
  outcome?: string
  needs_approval?: boolean
  source?: string
  applies_to?: string
  statement?: string
  error_message?: string
  goal?: string
  expected_outcome?: string
  process_ref?: string
  attributes?: CanvasAttribute[]
  relations?: CanvasRelation[]
  responsibilities?: string[]
  inputs?: string[]
  constraints?: string[]
  payload?: string[]
  consequences?: string[]
  actors?: string[]
  steps?: Array<string | CanvasProcessStep>
  objects?: string[]
  behaviors?: string[]
  branches?: Array<string | CanvasProcessBranch>
  metrics?: Array<string | CanvasMetric>
}

export interface BusinessCanvas extends Record<CanvasKind, CanvasElement[]> {
  revision: number
}

export type ExplorationQuestionKind = 'blocking' | 'advisory'
export type ExplorationQuestionStatus = 'open' | 'resolved' | 'dismissed'

export interface GateIssue {
  code: string
  kind: string
  id: number | string | null
  name: string | null
  message: string
  field?: string | null
  target_id?: number | string | null
  target_name?: string | null
}

export interface GateResult {
  key: string
  label: string
  stage: number
  blocking: GateIssue[]
  advisory: GateIssue[]
  passed: boolean
}

export interface GateSummary {
  gates: GateResult[]
  blocking_count: number
  advisory_count: number
  ready: boolean
  current_gate: string | null
  current_label: string | null
}

export interface ExplorationDocumentSummary {
  id: number
  context_id: number
  version: number
  title: string
  status: 'current' | 'superseded'
  forced: boolean
  stale: boolean
  created_at: string | null
}

export interface ExplorationDocument extends ExplorationDocumentSummary {
  markdown: string
  canvas_fingerprint: string
  failed_gates: Array<{
    key: string
    label: string
    blocking: GateIssue[]
  }>
}

export interface ExplorationQuestion {
  id: number
  kind: ExplorationQuestionKind
  question: string
  target: Record<string, unknown>
  options: string[]
  suggestion: string
  status: ExplorationQuestionStatus
  answer: string | null
  created_at: string | null
  resolved_at: string | null
}

export interface ExplorationContext {
  id: number
  kind: string
  target_kind: string
  target_id: number | null
  status: 'active' | 'suspended' | 'closed'
  revision: number
  state_version: number
}

export interface ExplorationSessionDetail {
  session_id: number
  title: string
  session_status: string
  editable: boolean
  ontology_id: number
  ontology_name: string
  version_number: string
  context: ExplorationContext
  canvas: BusinessCanvas
  counts: Record<CanvasKind, number>
  blocking_open: number
  readiness: GateSummary
  questions: ExplorationQuestion[]
}

export interface ExplorationSessionItem {
  session_id: number
  title: string
  context_id: number
  status: string
  version_id: number | null
  version_number: string | null
  canvas_version: number
  counts: Record<CanvasKind, number>
  blocking_open: number
  updated_at: string | null
}

export interface ExplorationCanvasResponse {
  context_id: number
  canvas: BusinessCanvas
  canvas_version: number
  counts: Record<CanvasKind, number>
  blocking_open: number
  readiness: GateSummary
  editable: boolean
}

export interface ExplorationDraftSummary {
  id: number
  context_id: number
  version: number
  document_id: number | null
  status: 'pending' | 'applied' | 'discarded'
  canvas_fingerprint: string
  created_count: number
  skipped_count: number
  warning_count: number
  conflict_count: number
  target_version_id: number | null
  stale: boolean
  created_at: string | null
}

export interface ExplorationDraftConflict {
  collection: string
  id: string
  name: string | null
  reason: string
}

export interface ExplorationDraftResultItem {
  kind: string
  source_kind: string
  canvas_id: number | null
  name: string
  target_id: string
  reason: string
}

export interface ExplorationDraft extends ExplorationDraftSummary {
  created_items: ExplorationDraftResultItem[]
  skipped_items: ExplorationDraftResultItem[]
  warnings: string[]
  conflicts: ExplorationDraftConflict[]
}

export interface CreateExplorationSessionPayload {
  draft_version_id: number
  title?: string
}
