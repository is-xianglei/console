// 本体模型模块的领域对象与响应体。
// 契约见 AgentOS/docs/ontology-design.html：
// - D11：字段一律 snake_case（含快照 JSON、语义层）。不转换的三类：实例 properties 的键（用户定义的属性名）、
//   field_mapping 的值（数据集列名）、field_mapping 里 `__` 开头的保留键。画布布局的键（l1: / l2:）也原样保留。
// - D12：平台资源 ID（本体、领域、版本、试跑、动作日志、哨兵触发、事实、数据集、数据集版本、流水线）为 number；
//   元素 ID（对象类型、关系类型、属性、动作、函数、哨兵、映射）是前端生成的 UUID v4 字符串，instance_key / link_key 也是字符串。

// ============================================================
// 本体与领域
// ============================================================

export type OntologyStatus = 'draft' | 'published' | 'archived'

/** 本体列表项（GET /api/ontologies）。四类计数取自当前发布快照，未发布时取最新草稿。 */
export interface OntologyListItem {
  id: number
  name: string
  domain: string
  description?: string
  /** Nuxt UI 图标名，如 i-lucide-wrench。 */
  icon?: string
  status: OntologyStatus
  /** 当前版本号：已发布为发布号（v3），未发布为草稿号（v0）。 */
  version: string
  current_release_id: number | null
  current_release_version: string | null
  build_mode?: string
  /** 对象类型数。 */
  entity_count: number
  /** 关系类型数。 */
  relation_count: number
  action_count: number
  sentinel_count: number
  created_by: string
  created_at: string
  updated_at: string
}

export type OntologyDetail = OntologyListItem

export interface OntologyPage {
  items: OntologyListItem[]
  total: number
  page: number
  page_size: number
}

/** 业务领域（GET /api/ontology-domains）。 */
export interface OntologyDomain {
  id: number
  name: string
  description: string
  /** 使用该领域的本体数；大于 0 时不能删除。 */
  ontology_count: number
  created_by: string
  created_at: string
  updated_at: string
}

/** 导入结构的结果（POST /api/ontologies/import）。 */
export interface OntologyImportResult {
  ontology: OntologyDetail
  version: {
    id: number
    version_number: 'v0'
    version_label: string
  }
  counts: {
    object_types: number
    link_types: number
    actions: number
    functions: number
  }
}

/** 导出包（GET /api/ontologies/{id}/export），只含结构不含实例。 */
export interface OntologyExportPackage {
  format: 'ontology-structure'
  format_version: 1
  exported_at: string
  ontology: {
    id: number
    name: string
    domain: string
    description?: string
    icon: string
    source_version: string
    source_status: OntologyStatus
  }
  structure: {
    object_types: ObjectType[]
    link_types: LinkType[]
    actions: OntologyAction[]
    functions: OntologyFunction[]
  }
  canvas_layout: CanvasLayout | null
}

// ============================================================
// 结构：对象类型 / 关系 / 动作 / 函数 / 哨兵
// ============================================================

export type PropertyType = 'string' | 'number' | 'boolean' | 'date' | 'datetime' | 'array' | 'object' | 'reference'

/** 属性值来源：存储型 / 计算型（由 object 函数派生）。 */
export type PropertySource = 'stored' | 'computed'

/** 属性与数据集字段的绑定血缘；inferred=true 表示没有显式映射，按名称推断。 */
export interface PropertyDataBinding {
  mapping_id?: string
  curated_dataset_id?: number
  dataset_name?: string
  source_column?: string
  original_column?: string
  pipeline_id?: number
  transform_node_id?: string
  inferred?: boolean
}

export interface PropertyValidation {
  min?: number
  max?: number
  pattern?: string
  enum?: string[]
}

export interface OntologyProperty {
  id: string
  /** 技术名，也是实例 properties 的键。 */
  name: string
  display_name: string
  type: PropertyType
  required: boolean
  description?: string
  default_value?: unknown
  validation?: PropertyValidation
  /** type=reference 时指向的对象类型 ID。 */
  reference_type?: string
  /** 默认 stored；computed 时由 function_id 指向的 object 函数计算。 */
  source?: PropertySource
  function_id?: string
  data_binding?: PropertyDataBinding
}

export interface ObjectType {
  id: string
  name: string
  display_name: string
  description?: string
  icon?: string
  color?: string
  /** 主键属性名（properties[].name）。 */
  primary_key: string
  properties: OntologyProperty[]
  created_at: string
  updated_at: string
}

export type LinkCardinality = 'one-to-one' | 'one-to-many' | 'many-to-one' | 'many-to-many'

export interface LinkType {
  id: string
  name: string
  display_name: string
  description?: string
  source_object_type_id: string
  target_object_type_id: string
  cardinality: LinkCardinality
  source_role?: string
  target_role?: string
  /** 关系属性（胖关系）。 */
  properties?: OntologyProperty[]
  created_at: string
  updated_at: string
}

export type ActionParameterOption = { label: string; value: unknown } | string | number | boolean | null

export interface ActionParameter {
  id: string
  name: string
  display_name?: string
  type: PropertyType
  required: boolean
  description?: string
  default_value?: unknown
  options?: ActionParameterOption[]
}

export type ActionRuleType = 'create_object' | 'update_property' | 'create_link' | 'delete_link' | 'validation' | 'webhook' | 'notification' | 'function'

export interface ActionPropertyMapping {
  target_property: string
  source_type: 'parameter' | 'source_property' | 'property' | 'expression' | 'constant' | 'function'
  source_value: string
  function_id?: string
}

export interface CreateObjectConfig {
  type: 'create_object'
  target_object_type_id: string
  property_mappings: ActionPropertyMapping[]
}

export interface UpdatePropertyConfig {
  type: 'update_property'
  target_property: string
  value_source: 'parameter' | 'expression' | 'constant' | 'function'
  value: string
  function_id?: string
}

export interface CreateLinkConfig {
  type: 'create_link'
  link_type_id: string
  target_source: 'parameter' | 'created_object' | 'expression' | 'source'
  target_value: string
}

export interface DeleteLinkConfig {
  type: 'delete_link'
  link_type_id: string
  condition?: string
}

export interface ValidationConfig {
  type: 'validation'
  condition: string
  error_message: string
  function_id?: string
}

export interface WebhookConfig {
  type: 'webhook'
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: Record<string, string>
  body_template?: string
}

export interface NotificationConfig {
  type: 'notification'
  channel: 'email' | 'sms' | 'push' | 'internal' | 'in_app'
  /** link = 沿关系取关联对象的属性作为收件人。 */
  recipient_source: 'parameter' | 'property' | 'constant' | 'link'
  recipient: string
  message_template: string
  link_type_id?: string
  recipient_property?: string
}

export interface FunctionRuleConfig {
  type: 'function'
  function_id: string
  parameter_mappings: ActionPropertyMapping[]
}

export type ActionRuleConfig =
  | CreateObjectConfig
  | UpdatePropertyConfig
  | CreateLinkConfig
  | DeleteLinkConfig
  | ValidationConfig
  | WebhookConfig
  | NotificationConfig
  | FunctionRuleConfig

export interface ActionRule {
  id: string
  type: ActionRuleType
  name: string
  description?: string
  enabled: boolean
  order: number
  config: ActionRuleConfig
}

export interface OntologyAction {
  id: string
  name: string
  display_name: string
  description?: string
  /** 动作作用的对象类型。 */
  object_type_id: string
  parameters: ActionParameter[]
  rules: ActionRule[]
  /** 绑定的 action_validation 函数。 */
  validation_function_id?: string
  /** 审批闸门：true 时真实执行先挂起为 pending 等人工裁决。 */
  requires_approval: boolean
  created_at: string
  updated_at: string
}

export type FunctionType = 'object' | 'object_set' | 'action_validation'
export type FunctionLanguage = 'typescript' | 'expression'
export type FunctionReturnType = PropertyType | 'object_set' | 'void' | 'validation_result'

export interface FunctionParameter {
  id: string
  name: string
  display_name?: string
  type: PropertyType | 'object_set'
  required: boolean
  description?: string
  default_value?: unknown
}

export interface OntologyFunction {
  id: string
  name: string
  display_name: string
  description?: string
  function_type: FunctionType
  language: FunctionLanguage
  /** object / object_set 函数绑定的对象类型。 */
  target_object_type_id?: string
  /** action_validation 函数绑定的动作。 */
  target_action_id?: string
  parameters: FunctionParameter[]
  return_type: FunctionReturnType
  /** 函数体：表达式或 TypeScript 代码文本。 */
  body: string
  cache_strategy?: 'none' | 'ttl' | 'materialized'
  cache_ttl?: number
  enabled: boolean
  created_at: string
  updated_at: string
}

/** 哨兵绑定范围：别名 → 对象类型，可带过滤表达式。 */
export interface SentinelBinding {
  alias: string
  object_type_id: string
  filter?: string | null
}

/** 别名之间沿关系类型的连接。 */
export interface SentinelLink {
  from: string
  link_type_id: string
  to: string
}

export type SentinelParameterBinding =
  | string
  | number
  | boolean
  | null
  | SentinelParameterBinding[]
  | { [key: string]: SentinelParameterBinding }

export interface SentinelPatternStage {
  alias: string
  object_type_id: string
  filter?: string | null
  within?: number | null
}

export interface SentinelPattern {
  stages: SentinelPatternStage[]
  within?: number
  absence?: { enabled: boolean }
  aggregate?: {
    property: string
    function: 'count' | 'avg' | 'sum' | 'min' | 'max'
    window: number
    threshold: number
    comparison?: 'gte' | 'gt' | 'lte' | 'lt'
  }
  condition?: string | null
}

export interface SentinelConditionRow {
  left_alias: string
  left_prop: string
  op: '>' | '>=' | '<' | '<=' | '==' | '!=' | 'contains'
  right_kind: 'value' | 'property'
  right_value?: string | number | boolean
  right_alias?: string
  right_prop?: string
}

/** 触发时机：进入条件 / 进入与离开 / 每次全量 / 事件模式。 */
export type SentinelTriggerMode = 'on_enter' | 'on_enter_leave' | 'run_on_all' | 'on_pattern'

/** 运行状态：online=在线处置；shadow=影子（muted，只记录不执行）；disabled=停用。 */
export type SentinelStatus = 'online' | 'shadow' | 'disabled'

export interface Sentinel {
  id: string
  ontology_id: number
  name: string
  display_name: string
  description?: string
  bindings: SentinelBinding[]
  links: SentinelLink[]
  /** 判定条件表达式（如 `s.latest_value > s.upper_limit`）。 */
  condition?: string
  condition_rows?: SentinelConditionRow[]
  condition_logic?: 'and' | 'or'
  pattern?: SentinelPattern | null
  primary_alias?: string
  /** 处置动作。 */
  action_ids: string[]
  /** 动作参数绑定：动作 ID → 参数名 → 值或 `{{alias.prop}}` 模板。 */
  action_parameters?: Record<string, Record<string, SentinelParameterBinding>>
  on_change: boolean
  on_schedule: boolean
  scan_interval_seconds: number
  last_scanned_at?: string
  trigger_mode: SentinelTriggerMode
  muted: boolean
  enabled: boolean
  release_id?: number | null
  enable_generation?: number
  origin?: 'release_builtin' | 'assistant_dynamic'
  status: SentinelStatus
  created_at?: string
  updated_at?: string
}

/** 助手动态创建的哨兵（GET /api/ontologies/{id}/dynamic-sentinels）。 */
export interface DynamicSentinel extends Omit<Sentinel, 'origin' | 'release_id'> {
  origin: 'assistant_dynamic'
  bound_release_id: number
  created_by?: string | null
  definition_revision: number
  validation_report?: { passed: boolean; errors: { message?: string }[]; compatibility?: string } | null
  last_trial_at?: string | null
  last_trial_report?: {
    passed: boolean
    release_id: number
    candidate_count: number
    match_count: number
    planned_action_count: number
  } | null
  trial_current: boolean
  can_enable: boolean
}

/** 哨兵 Skill 导出：接口返回 application/zip（不走统一外壳），文件名取自 Content-Disposition。 */
export interface SentinelSkillExport {
  file_name: string
  blob: Blob
}

// ============================================================
// 映射
// ============================================================

/**
 * field_mapping：键为本体属性名、值为数据集列名；`__` 开头为隐藏键：
 * `__primary_key__`（主键列）、`__auto_apply_on_review__`（成品数据集审核通过后自动灌入）、
 * `__auto_apply_on_version__`（人工数据集新版本自动灌入）、`__applied_dataset_version_id__`（最近灌入的数据集版本 ID，number）；
 * 关系映射按数据集角色回填 `__applied_edge_version_id__` / `__applied_source_version_id__` / `__applied_target_version_id__`。
 */
export type MappingFieldBag = Record<string, string | number | boolean>

export type MappingBindingMode = 'bound' | 'name_match' | 'auto_create'

export interface OntologyMapping {
  id: string
  /** 数据集 ID（成品或人工数据集）。 */
  curated_dataset_id: number | null
  /** 数据侧实体类名；name_match 模式按它匹配对象类型 name。 */
  entity_class: string
  field_mapping: MappingFieldBag
  /** 为 null 时按 entity_class 名称匹配（name_match）或由数据自建类型（auto_create）。 */
  target_object_type_id: string | null
  status: 'active' | 'draft'
  confidence: number | null
  /** 后端解析结果（同参考 list_mappings），只读；保存时后端剥掉。 */
  binding_mode?: MappingBindingMode
  resolved_object_type?: { id: string; name: string; display_name: string | null } | null
}

export interface OntologyLinkMapping {
  id: string
  /** 源端数据集；按 src[src_key] = tgt[tgt_key] 关联。 */
  src_dataset_id: number | null
  tgt_dataset_id: number | null
  /** 边数据集（胖关系）；存在时 src_key / tgt_key 都是边数据集的列。 */
  edge_dataset_id: number | null
  relation_type: string
  src_key: string
  tgt_key: string
  status: 'active' | 'draft'
  link_type_id: string | null
  /** 关系属性 → 列名，隐藏键同 OntologyMapping。 */
  field_mapping: MappingFieldBag
}

// ============================================================
// 版本工作区（workspace）
// ============================================================

export interface CanvasPosition {
  x: number
  y: number
}

/** 画布布局：键为 `l1:<对象类型 ID>` 或 `l2:<节点 ID>`（如 `l2:property:<对象类型 ID>:<属性名>`），键不做大小写转换。 */
export type CanvasLayout = Record<string, CanvasPosition>

/** runtime=当前正式投影；draft=可编辑草稿；trial=试跑冻结；release=发布快照；archived=已归档。 */
export type WorkspaceMode = 'runtime' | 'draft' | 'trial' | 'release' | 'archived'

export type VersionNodeKind = 'release' | 'draft'
export type VersionLifecycleStatus = 'editing' | 'trial_ready' | 'released' | 'superseded'

/** 运行时对象实例。 */
export interface ObjectInstance {
  /** 实例 ID = 主键值。 */
  id: string
  object_type_id: string
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  /** 数据出处：pipeline | manual | import | action | collector | trial。 */
  source: string
  external_id: string | null
  created_at: string
  updated_at: string
}

export interface LinkInstance {
  id: string
  link_type_id: string
  source_object_id: string
  target_object_id: string
  properties: Record<string, unknown>
  created_at: string
}

export interface OntologyWorkspace {
  id: number
  name: string
  description?: string
  /** 版本号，如 v3 / v3.1。 */
  version: string
  version_id: number
  /** 乐观并发修订戳 `<revision>:<hash>`，保存时作为 base_revision 原样带回。 */
  revision: string
  workspace_mode: WorkspaceMode
  editable: boolean
  is_current_release: boolean
  node_kind: VersionNodeKind
  lifecycle_status: VersionLifecycleStatus
  published_at: string | null
  object_types: ObjectType[]
  link_types: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  sentinels: Sentinel[]
  mappings: OntologyMapping[]
  link_mappings: OntologyLinkMapping[]
  canvas_layout: CanvasLayout
  /** 只有试跑版本带隔离试跑实例，其余为空数组。 */
  instances: ObjectInstance[]
  link_instances: LinkInstance[]
  execution_logs: ActionExecutionLog[]
  trial_run: TrialRun | null
}

/** 保存映射后的响应（PUT /ontologies/{id}/versions/{vid}/workspace/mappings）。 */
export interface MappingWorkspace {
  mappings: OntologyMapping[]
  link_mappings: OntologyLinkMapping[]
  sentinels: Sentinel[]
  revision: string
  version_id: number
  version_number: string
  workspace_mode: WorkspaceMode
  editable: boolean
  is_current_release: boolean
}

/** 保存画布布局的响应（PUT /ontologies/{id}/layout）。 */
export interface CanvasLayoutSaveResult {
  version_id: number
  positions: CanvasLayout
}

// ============================================================
// 业务语义与业务模型
// ============================================================

export interface SemanticOverview {
  has_semantic_layer: boolean
  document_title: string | null
  document_stale: boolean
  canvas_counts: {
    objects: number
    actors: number
    behaviors: number
    events: number
    rules: number
    scenarios: number
    processes: number
  }
  structure_counts: {
    object_types: number
    link_types: number
    actions: number
    functions: number
    sentinels: number
  }
  consistency: { issue_count: number; by_code: Record<string, number> }
}

/** 语义一致性问题；code 见 semantic_business_missing / semantic_structure_missing / semantic_document_stale 等。 */
export interface SemanticIssue {
  code: string
  kind: 'objectType' | 'linkType' | 'action' | 'function' | 'sentinel' | 'document'
  id: string | number
  name: string
  message: string
  field?: string
}

/** 版本语义层快照：业务文档 Markdown。 */
export interface VersionSemanticLayer {
  document_title: string
  document_md: string
  semantic_revision: number
  updated_at: string
}

/** GET /ontologies/{id}/versions/{vid}/semantic。semantic 为 null 表示该版本没有业务语义层。 */
export interface VersionSemantic {
  semantic: VersionSemanticLayer | null
  overview: SemanticOverview
  issues: SemanticIssue[]
}

interface BusinessElementBase {
  id: string
  name: string
  display_name: string
  description?: string
}

export interface BusinessObjectModel extends BusinessElementBase {
  key_attribute: string
  attributes: Array<{ name: string; display_name: string; type_hint: string }>
  relations: Array<{ name: string; display_name: string; target: string }>
}

export interface BusinessActorModel extends BusinessElementBase {
  kind: 'person' | 'org' | 'system' | 'role'
  responsibilities: string[]
  key_attribute?: string
}

export interface BusinessBehaviorModel extends BusinessElementBase {
  trigger: string
  actor: string
  object: string
  outcome: string
  constraints: string[]
  needs_approval: boolean
}

export interface BusinessEventModel extends BusinessElementBase {
  source: string
  payload: string[]
  consequences: string[]
}

export interface BusinessRuleModel extends BusinessElementBase {
  kind: 'constraint' | 'validation' | 'derivation' | 'approval' | 'alert'
  applies_to: string
  statement: string
  error_message: string
}

export interface BusinessProcessModel extends BusinessElementBase {
  goal: string
  trigger: string
  steps: Array<{ seq: number; name: string; actor: string | null; behavior: string | null }>
  branches: Array<{ condition: string }>
  metrics: Array<{ name: string; display_name: string }>
  expected_outcome: string
}

export interface BusinessScenarioModel extends BusinessElementBase {
  goal: string
  process_ref: string
  actors: string[]
  objects: string[]
  behaviors: string[]
  steps: string[]
  branches: Array<{ condition: string }>
  expected_outcome: string
}

/** 七类业务模型：对象/主体/行为/事件/规则/流程/场景。 */
export interface BusinessCanvas {
  objects: BusinessObjectModel[]
  actors: BusinessActorModel[]
  behaviors: BusinessBehaviorModel[]
  events: BusinessEventModel[]
  rules: BusinessRuleModel[]
  processes: BusinessProcessModel[]
  scenarios: BusinessScenarioModel[]
}

/** 本体绑定的最近一次业务澄清会话画布。 */
export interface BusinessModelSnapshot {
  session_id: number
  ontology_id: number
  version: number
  updated_at: string
  canvas: BusinessCanvas
}

// ============================================================
// 版本树 / 试跑 / 影响分析
// ============================================================

/** 发布门禁问题；按 target_id（无则 kind:id）归组即为「按元素归组的问题」。 */
export interface ReleaseGateIssue {
  code: string
  /** objectType / linkType / mapping / linkMapping / sentinel / trialRun / version / ... */
  kind: string
  id?: string | number
  name?: string
  message: string
  field?: string
  target_id?: string
  target_name?: string
}

export interface TrialActionEffect {
  type: 'create_object' | 'update_property' | 'create_link' | 'delete_link' | 'notification' | 'webhook'
  description: string
  status: 'planned' | 'blocked'
  committed: false
  target_object_type_id?: string
  target_instance_id?: string
  property?: string
  old_value?: unknown
  new_value?: unknown
  link_type_id?: string
}

export interface TrialActionSample {
  action_id: string
  action_name: string
  edge: 'enter' | 'leave'
  target_instance_id: string | null
  match: Record<string, string>
  parameters: Record<string, unknown>
  status: 'planned' | 'invalid'
  effects: TrialActionEffect[]
  validation_errors: string[]
  error_message: string | null
  side_effects: 'blocked'
}

export interface TrialSentinelResult {
  id: string
  name: string
  activation: 'active' | 'muted' | 'disabled'
  matched: number
  candidate_count: number
  candidate_cap_reached: boolean
  parameter_error_count: number
  errors: string[]
  planned_actions: number
  planned_action_samples: TrialActionSample[]
  planned_actions_truncated: boolean
  side_effects: 'blocked'
  skipped: boolean
}

export interface TrialRunResult {
  counts: { objects: number; links: number; facts: number; datasets: number }
  /** 门禁失败时非空，status 为 failed。 */
  errors: ReleaseGateIssue[]
  warnings: Array<{ message: string; code?: string }>
  sentinels: TrialSentinelResult[]
  /** 安全结论：actions_executed=0 且 side_effects='blocked' 即「仅预览、无副作用」。 */
  actions_executed: number
  side_effects: 'blocked'
}

export interface TrialRun {
  id: number
  version_id: number
  revision: number
  snapshot_hash: string
  status: 'running' | 'passed' | 'failed' | 'stale'
  base_release_id: number | null
  dataset_versions: Array<{ dataset_id: number; version_no: number }>
  result: TrialRunResult
  /** 通过时与 getImpact 的 impact_hash 一致，promote 需原样带回。 */
  impact_hash: string | null
  created_by: string
  created_at: string
  completed_at: string | null
}

export interface VersionNode {
  id: number
  version_number: string
  version_label: string
  /** 本次变化目标。 */
  description: string
  parent_version_id: number | null
  base_release_id: number | null
  promoted_from_id: number | null
  node_kind: VersionNodeKind
  lifecycle_status: VersionLifecycleStatus
  revision: number
  snapshot_hash: string
  has_semantic_layer: boolean
  semantic_revision: number
  created_by: string
  created_at: string
  published_at: string | null
  latest_trial: TrialRun | null
}

/** GET /ontologies/{id}/version-tree；从未发布的本体 current_release_* 为 null。 */
export interface VersionTree {
  current_release_id: number | null
  current_release_number: string | null
  current_release_version: string | null
  versions: VersionNode[]
}

export interface TrialPreflightCheck {
  id: 'editable_draft' | 'single_flight' | 'base_up_to_date' | 'structure' | 'mapping_contract' | 'semantic_consistency'
  label: string
  status: 'pass' | 'fail'
  errors: ReleaseGateIssue[]
}

export interface TrialPreflight {
  ok: boolean
  version_id: number
  revision: string
  checks: TrialPreflightCheck[]
}

export interface RuntimeStateConflict {
  resource_kind: 'objectProperty' | 'object' | 'link'
  object_id?: string
  object_type_id?: string | null
  property?: string
  link_id?: string
  link_type_id?: string | null
  /** 当前运行态值。 */
  current: unknown
  current_present?: boolean
  /** 试跑候选值。 */
  candidate: unknown
  candidate_present?: boolean
  candidate_object_present?: boolean
  source: string
  fact_id?: number | null
}

export interface RuntimeStateConflictReport {
  total_count: number
  property_conflict_count: number
  object_conflict_count: number
  link_conflict_count: number
  item_limit: number
  truncated: boolean
  items: RuntimeStateConflict[]
}

export interface ImpactReport {
  impact_hash: string
  /** 草稿基线不是当前发布。 */
  base_outdated: boolean
  breaking_count: number
  breaking: Array<{ message: string }>
  /** +新增 ~修改 -删除（对象类型、关系、动作、函数、哨兵、映射合计）。 */
  total: { added: number; modified: number; deleted: number }
  semantic_overview?: SemanticOverview
  /** 删除对象类型后将失效的已发布推演服务。 */
  world_model_impact?: Array<{ service_id: string; name: string; status: string; missing_object_type_ids: string[] }>
  release_readiness: {
    ready: boolean
    blocking_count: number
    errors: ReleaseGateIssue[]
    trial_run_id: number | null
    /** 试跑候选会覆盖的非数据湖运行态事实；只在试跑有效时计算，其余时候为空报告。 */
    runtime_state_conflicts?: RuntimeStateConflictReport
    repair_strategy?: 'create_draft' | 'rebase' | null
    repair_source_version_id?: number | null
  }
}

/** 删除版本的响应。 */
export interface VersionDeleteResult {
  id: number
  version_number: string
}

// ============================================================
// 总览
// ============================================================

export interface RuntimeDay {
  /** UTC 日期 YYYY-MM-DD。 */
  date: string
  firings: { fired: number; error: number }
  action_runs: { success: number; failed: number }
}

export type OverviewHealthTarget = 'design' | 'data' | 'data-mapping' | 'governance'

export interface OverviewHealthItem {
  level: 'info' | 'warn' | 'action'
  message: string
  hint?: string
  target?: OverviewHealthTarget
}

/** GET /api/ontologies/{id}/overview。 */
export interface OntologyOverview {
  release: { id: number; version: string; published_at: string | null }
  model: {
    object_types: number
    link_types: number
    actions: number
    actions_requiring_approval: number
    functions: number
    sentinels: { total: number; enabled: number; muted: number }
  }
  data: {
    instances: number
    instances_by_source: Record<string, number>
    link_instances: number
    mappings: { total: number; bound: number; name_match: number; auto_create: number; auto_apply: number }
    top_types: Array<{ id: string; name: string; count: number }>
  }
  runtime: {
    pending_approvals: number
    decisions: { total: number; approved: number; rejected: number; recent_approval_rate: number | null }
    firings_7d: { total: number; fired: number; error: number }
    action_runs_7d: { total: number; success: number; failed: number }
    daily_7d: RuntimeDay[]
  }
  facts: { total: number; by_kind: Partial<Record<FactKind, number>> }
  health: OverviewHealthItem[]
}

/** GET /api/ontologies/{id}/runtime-summary。 */
export interface RuntimeSummary {
  start: string
  end: string
  days: RuntimeDay[]
}

// ============================================================
// 实例浏览（instance-browser）
// ============================================================

export interface ReleaseSummary {
  id: number
  version: string
  published_at: string | null
}

export interface SchemaProperty {
  id: string
  name: string
  display_name?: string
  type?: string
  required?: boolean
  source?: string
}

export interface AssociatedDataset {
  id: number
  name: string
  kind: 'curated' | 'manual' | null
  /** object / source / target / edge。 */
  roles: string[]
  /** 数据集存在且已审核（或人工数据集）。 */
  available: boolean
}

export interface CatalogObjectType {
  id: string
  name: string
  display_name?: string
  description?: string
  icon?: string | null
  color?: string | null
  primary_key?: string | null
  properties: SchemaProperty[]
  instance_count: number
  associated_datasets: AssociatedDataset[]
}

export interface CatalogLinkType {
  id: string
  name: string
  display_name?: string
  description?: string
  icon?: string | null
  color?: string | null
  source_object_type_id: string
  target_object_type_id: string
  cardinality?: string
  properties: SchemaProperty[]
  instance_count: number
  associated_datasets: AssociatedDataset[]
}

export interface LegacyProjectionStatus {
  object_instances: number
  link_instances: number
  total: number
  can_adopt: boolean
  recommended_action: 'none' | 'adopt_legacy' | 'publish_draft' | 'manual_review'
  blocking_reasons: Array<{ code: string; message: string }>
}

export interface InstanceCatalog {
  release: ReleaseSummary
  object_types: CatalogObjectType[]
  link_types: CatalogLinkType[]
  legacy_projection: LegacyProjectionStatus
}

export interface ObjectRow {
  /** instance_key（oi_ + 24 位十六进制），只用于接口调用与路由跳转。 */
  id: string
  /** 主键值（复合主键为紧凑 JSON）；展示「主键 / 业务 ID」时优先用它，没有时回落到 id。 */
  primary_key_value?: string
  object_type_id: string
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  source?: string | null
  external_id?: string | null
  created_at: string
  updated_at: string
}

export interface EndpointSummary {
  id: string
  object_type_id: string
  label: string
  external_id?: string | null
}

export interface LinkRow {
  id: string
  link_type_id: string
  source_object_id: string
  target_object_id: string
  source_object?: EndpointSummary | null
  target_object?: EndpointSummary | null
  properties: Record<string, unknown>
  created_at?: string | null
}

export interface InstancePage<T> {
  release: ReleaseSummary
  items: T[]
  total: number
  page: number
  page_size: number
}

export type FilterValue = string | number | boolean

export interface StatsDailyPoint { date: string; count: number }
export interface StatsSourceEntry { source: string; count: number }
export interface StatsCategoryValue { value: FilterValue; count: number }
export interface StatsHistogramBucket { from: number; to: number; count: number }

export interface InstanceStatsField {
  name: string
  label: string
  type?: string | null
  kind: 'category' | 'number' | 'date' | 'text'
  /** 非空覆盖率 0~1。 */
  coverage: number
  distinct?: number
  values?: StatsCategoryValue[]
  other_count?: number
  min?: number | string
  max?: number | string
  avg?: number
  histogram?: StatsHistogramBucket[]
}

/** GET /api/ontologies/{id}/instances/stats。 */
export interface InstanceTypeStats {
  release: ReleaseSummary
  kind: 'object' | 'link'
  object_type_id?: string
  link_type_id?: string
  total: number
  truncated: boolean
  /** 近 30 天每日新增。 */
  created_daily: StatsDailyPoint[]
  updated_daily?: StatsDailyPoint[]
  by_source?: StatsSourceEntry[]
  fields?: InstanceStatsField[]
}

/** 事实类型：属性/派生/链接/存在/决策/缺席。 */
export type FactKind = 'property' | 'derived' | 'link' | 'object' | 'decision' | 'absence'

/** 实例属性级事实（GET /api/ontologies/{id}/instances/{instance_id}/facts），时间倒序。 */
export interface InstanceFact {
  id: number
  instance_id: string
  property_name: string
  value: unknown
  /** false 表示该属性被移除。 */
  present: boolean
  kind: FactKind
  source: string
  actor_id?: string | null
  caused_by?: string | null
  supersedes_id?: number | null
  derived_from?: number[]
  /** 来源数据版本（灌入、发布写入的事实才有）；source_dataset_version 是「数据集名 vN」，数据集已删时为 null。 */
  source_dataset_version_id?: number | null
  source_dataset_version?: string | null
  recorded_at: string
}

/** 时态回放（GET /api/ontologies/{id}/instances/{instance_id}/as-of?t=）：该时刻前每条属性链的最新事实投影。 */
export interface InstanceAsOf {
  instance_id: string
  as_of: string
  /** 该时刻最新的存在性事实是墓碑，或实例在这之后才创建，为 false。 */
  exists: boolean
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  /** 属性名 → 决定该值的那条事实。 */
  facts: Record<string, InstanceFact>
  /** 该时刻前的事实总数。 */
  total_facts: number
}

/** 集合指标（GET /api/ontologies/{id}/object-types/{type_id}/aggregates）：一个对象集函数在当前发布全部实例上的结果。 */
export interface ObjectSetAggregate {
  function_id: string
  name: string
  display_name: string
  return_type: string
  language: 'expression' | 'typescript'
  success: boolean
  result: unknown
  error: string | null
  /** 参考里 TypeScript 函数交前端计算；AgentOS 不做前端沙箱，恒为 false。 */
  client_side: boolean
  duration_ms: number
}

export interface AdoptLegacyResult {
  release_id: number
  adopted_object_instances: number
  adopted_link_instances: number
}

// ============================================================
// 数据集 / 流水线
// ============================================================

/** 成品数据集审核状态。 */
export type CuratedDatasetStatus = 'approved' | 'pending_review' | 'rejected'

export interface CuratedDataset {
  id: number
  name: string
  status: CuratedDatasetStatus
  row_count: number | null
  /** 质量分 0~100。 */
  quality_score: number | null
  /** 主键契约；复合主键逗号分隔，空串表示未声明。 */
  primary_key: string
  producer_pipeline_id: number | null
  output_key: string | null
  has_review_evidence: boolean
  created_at: string | null
  updated_at: string | null
}

export interface DatasetConsumer {
  id: number
  name: string
  status: string
  domain: string
}

export interface DatasetOverviewItem {
  id: number
  name: string
  raw_name: string
  kind: string
  primary_key: string
  /** sync=同步任务落地 / upload=文件上传 / manual=在线建表。upload、manual 即「人工数据集」。 */
  source: 'sync' | 'upload' | 'manual'
  connection_name: string
  version_count: number
  latest_version_no: number
  rowcount: number | null
  consumers: DatasetConsumer[]
  created_at: string | null
  updated_at: string | null
}

export interface DatasetOverviewPage {
  items: DatasetOverviewItem[]
  total: number
  page: number
  page_size: number
}

export type DatasetFieldType = 'string' | 'integer' | 'float' | 'boolean' | 'timestamp' | 'json'

export interface DatasetSchemaColumn {
  name: string
  display_name: string
  display_name_configured?: boolean
  type: DatasetFieldType
  nullable: boolean
  is_primary_key: boolean
  sample_values: unknown[]
}

export interface DatasetSchema {
  dataset_id: number
  columns: DatasetSchemaColumn[]
}

export interface DatasetVersionItem {
  id: number
  version_no: number
  rowcount: number | null
  storage_uri: string | null
  processed_at: string | null
}

export interface DatasetPreview {
  dataset_id: number
  dataset_name: string
  version_no: number
  total_rows: number
  columns: string[]
  rows: Record<string, unknown>[]
}

/** 映射重新灌入的结果（POST /ontologies/{id}/mappings/{mid}/apply-from-dataset）。 */
export interface MappingApplyResult {
  total_entities: number
  total_relations: number
  sentinel_dispatch: { evaluated: number; fired: number }
}

/** Python 流水线的脚本定义：只由脚本保存接口（PUT /pipelines/{id}/script）写入。 */
export interface PipelinePythonDefinition {
  script?: string
  saved_at?: string | null
  /** 保存时前 50 行输出的列。 */
  output_columns?: string[]
}

/**
 * n8n 流水线的托管定义（D3b，设计稿 N1）：{workflow_id, webhook_path, managed_contract, revision}，后两项发布时写入。
 * 工作流 ID 统一读 workflow_id；n8n_workflow_id 是参考项目的旧键（参考列表页读它是缺陷），只为兼容保留类型。
 */
export interface PipelineN8nDefinition {
  steward_id?: number | string | null
  workflow_id?: string | null
  n8n_workflow_id?: string | null
  webhook_path?: string | null
  managed_contract?: Record<string, unknown> | null
  revision?: Record<string, unknown> | null
  expected_columns?: string[] | null
  [key: string]: unknown
}

/** 流水线引擎定义：engine 为 python / n8n，其余值按未知引擎处理。 */
export interface PipelineDefinition {
  engine?: string | null
  nodes?: unknown[]
  edges?: unknown[]
  python?: PipelinePythonDefinition
  n8n?: PipelineN8nDefinition
}

/** 流水线字段契约的一项（照参考 lake_gate）：原始列 → 入湖列名、名称、类型、主键、允许空。 */
export interface PipelineColumnDefinition {
  source_key: string
  field_key: string
  field_name: string
  /** string / integer / float / boolean / timestamp / json。 */
  field_type: string
  is_primary_key: boolean
  nullable: boolean
}

/**
 * 流水线（GET /api/pipelines 与 /api/pipelines/{id}）。本体页、资产湖只用到基本字段，
 * 数据流水线页额外读 definition、column_definitions、task_count、last_run_* 等；新字段全是可选，老调用方不受影响。
 */
export interface Pipeline {
  id: number
  name: string
  domain?: string
  description?: string
  source_dataset_id?: number | null
  route?: string | null
  spec?: Record<string, unknown>
  definition?: PipelineDefinition | null
  /** draft / published / archived。 */
  status: string
  /** 等于 definition.engine。 */
  engine?: string | null
  enabled?: boolean
  column_definitions?: PipelineColumnDefinition[] | null
  branch?: string
  /** 发布版本号。 */
  version?: number
  target_curated_ids?: number[]
  /** 关联的数据任务数。 */
  task_count?: number
  created_at?: string | null
  updated_at?: string | null
  /** 最近一次运行；没有运行记录时不出现或为 null。 */
  last_run_status?: string | null
  last_run_at?: string | null
  last_run_error?: string | null
}

// ============================================================
// 治理：执行日志 / 审批 / 自治 / 哨兵触发 / 事实流
// ============================================================

export type ActionExecutionStatus =
  | 'pending'
  | 'validating'
  | 'validated'
  | 'executing'
  | 'success'
  | 'failed'
  | 'approved'
  | 'rejected'
  | 'rolled_back'

export interface ActionEffect {
  type: 'create_object' | 'update_property' | 'create_link' | 'delete_link' | 'notification' | 'webhook'
  description: string
  target_object_type_id?: string
  target_instance_id?: string
  property?: string
  old_value?: unknown
  new_value?: unknown
  link_type_id?: string
}

export interface ActionExecutionLog {
  /** 日志 ID（审批接口路径里的 log_id）。 */
  id: number
  action_id: string
  action_name: string
  object_type_id: string
  object_instance_id?: string
  parameters: Record<string, unknown>
  status: ActionExecutionStatus
  validation_errors?: string[]
  effects?: ActionEffect[]
  error_message?: string
  executed_at: string
  duration_ms?: number
  dry_run?: boolean
  /** sentinel:<哨兵 ID> | manual | assistant。 */
  trigger_source?: string | null
  actor_id?: string | null
  decided_by?: string | null
  decided_at?: string | null
  decision_reason?: string | null
  /** 批准记录 → 真正的执行日志。 */
  related_log_id?: number | null
  ontology_version?: string | null
  ontology_release_id?: number | null
  pending_approval?: boolean
  /** 可读目标：对象类型名与实例标签（待审批列表携带）。 */
  object_type_name?: string | null
  object_instance_label?: string | null
}

export interface DecideResult {
  pending_log: ActionExecutionLog
  /** 批准时为真正执行的日志。 */
  execution_log?: ActionExecutionLog
  decision_fact_id: number
}

export type AutonomyLevel = 'L0' | 'L1' | 'L2'

/** 每个动作的自治等级与晋升建议（GET /api/ontologies/{id}/autonomy）。 */
export interface AutonomyActionStat {
  action_id: string
  action_name: string
  requires_approval: boolean
  /** L0=影子（绑定哨兵全静默）/ L1=人审 / L2=自动执行。 */
  level: AutonomyLevel
  shadow: boolean
  sentinels: Array<{ id: string; name: string; muted: boolean; enabled: boolean }>
  decisions: {
    approved: number
    rejected: number
    total: number
    approval_rate: number | null
    recent_count: number
    recent_approval_rate: number | null
  }
  auto_runs: { total: number; failed: number }
  pending: number
  recommendation: 'promote' | 'demote' | 'observe' | null
  recommendation_reason: string | null
  thresholds: { promote_min_decisions: number; promote_rate: number }
}

export type SentinelFiringStatus = 'fired' | 'pending' | 'no_match' | 'no_change' | 'muted' | 'error' | 'skipped'

/** 哨兵触发记录里的一条动作结果（同参考 evaluator._append）；效果、错误等字段在旧记录里可能没有。 */
export interface SentinelActionResult {
  action_id: string
  log_id: number | null
  status: string
  target_instance_id?: string | null
  /** enter：进入命中时执行；leave：离开命中时执行。 */
  edge?: 'enter' | 'leave'
  match_key?: string
  effects?: ActionEffect[]
  error_message?: string | null
  validation_errors?: string[]
}

export interface SentinelFiring {
  id: number
  sentinel_id: string
  sentinel_name: string
  /** on_change | schedule | manual。 */
  trigger_source: string
  status: SentinelFiringStatus
  match_count: number
  /** 每次命中：别名 → 实例 ID。 */
  matches: Array<Record<string, string>>
  entered: string[]
  left: string[]
  action_results: SentinelActionResult[]
  error?: string
  duration_ms?: number
  ontology_version?: string | null
  ontology_release_id?: number | null
  created_at: string
}

/** 站内通知（GET /api/ontologies/{id}/sentinels/notifications）：动作的通知规则在执行事务里写入。 */
export interface SentinelNotification {
  id: number
  /** 第一版只有 internal。 */
  channel: string
  recipient: string
  subject: string
  body: string
  related_object_id: string | null
  action_id: string
  status: string
  ontology_release_id: number | null
  ontology_version: string | null
  sentinel_id: string | null
  action_log_id: number | null
  created_at: string
}

/** 手动触发哨兵的汇总（POST /api/ontologies/{id}/sentinels/run）。 */
export interface SentinelRunResult {
  release_id: number
  evaluated: number
  fired: number
  errors: number
  no_change: number
  no_match: number
  pending: number
  muted: number
  /** 本次手动触发产生的触发记录，每个启用的哨兵一条。 */
  firings: SentinelFiring[]
}

/** CDC outbox 事件（变化执行链状态里的错误和最近事件）。 */
export interface SentinelCdcEvent {
  event_id: number
  chain_id: string
  release_id: number | null
  event_kind: string
  sentinel_id: string | null
  status: string
  cascade_depth: number
  attempts: number
  error: string | null
  available_at: string | null
  claimed_at: string | null
  updated_at: string | null
  /** 下面几项只在 include_history 的 recent_events 里有。 */
  type_id?: string | null
  result?: Record<string, unknown> | null
  created_at?: string | null
  processed_at?: string | null
}

/** 变化执行链（CDC）状态（GET /api/ontologies/{id}/sentinels/cdc-status）。 */
export interface SentinelCdcStatus {
  ontology_id: number
  release_id: number | null
  scope: 'current_release' | 'release' | 'history'
  /** 死信和重试都为 0、且开启 Worker 时 Worker 在跑。 */
  healthy: boolean
  /** held、pending、processing、retry 都为 0。 */
  quiescent: boolean
  /** 只反映处理本次请求的后端进程。 */
  worker_alive: boolean
  last_error: string | null
  /** 各状态的事件条数：held、pending、processing、retry、completed、dead，另有 superseded。 */
  durable: Record<string, number>
  last_errors: SentinelCdcEvent[]
  dead_letters: SentinelCdcEvent[]
  recent_events: SentinelCdcEvent[]
  max_cascade_depth: number
  claim_timeout_seconds: number
}

/** 事实流条目（GET /api/ontologies/{id}/facts/recent）。 */
export interface RecentFact {
  id: number
  instance_id: string
  /** 可读主体，如「设备 · 冲压机 01」。 */
  subject_label: string
  property_name: string
  value: unknown
  present?: boolean
  kind: FactKind
  source: string
  actor_id?: string | null
  caused_by?: string | null
  supersedes_id?: number | null
  recorded_at: string
  ontology_version?: string | null
}

// ============================================================
// 图谱编辑器运行时
// ============================================================

export interface FunctionExecutionResult {
  success: boolean
  result?: unknown
  error?: string
  duration_ms: number
  timestamp: string
  logs?: string[]
}

// ============================================================
// 本体网络（/api/ontology-network）
// ============================================================

export interface NetworkOntologySection {
  id: number
  name: string
  domain: string
  /** true=读当前发布快照；false=未发布，回退最新草稿。 */
  published: boolean
  release_id: number | null
  version: string | null
  type_count: number
  link_type_count: number
  instance_count: number
  error?: string
}

export type NetworkGraphNodeKind = 'object_type' | 'instance' | 'property'

export interface NetworkGraphNode {
  /** 全局唯一：`<本体 ID>:type:<对象类型 ID>` / `<本体 ID>:instance:<实例 ID>` / `<本体 ID>:property:<实例 ID>:<序号>`。 */
  id: string
  /** 本体内实体 ID（对象类型 ID 或实例 ID）。 */
  entity_id: string
  kind: NetworkGraphNodeKind
  label: string
  secondary_label?: string
  technical_name?: string
  object_type_id?: string
  object_type_label?: string
  count?: number
  color?: string | null
  description?: string | null
  source?: string | null
  external_id?: string | null
  preview?: Array<{ name: string; label: string; value: string }>
  updated_at?: string | null
  ontology_id: number
  ontology_name: string
}

export type NetworkGraphEdgeKind = 'relation' | 'schema_relation' | 'contains' | 'attribute' | 'bridge'

export interface NetworkGraphEdge {
  id: string
  entity_id?: string
  kind: NetworkGraphEdgeKind
  source: string
  target: string
  label: string
  link_type_id?: string
  cardinality?: string
  properties?: Record<string, unknown>
  ontology_id?: number
  ontology_name?: string
  bridge_group?: string
  cross_ontology?: boolean
}

export interface NetworkBridgeGroup {
  key: string
  label: string
  members: Array<{ node_id: string; entity_id: string; ontology_id: number; ontology_name: string; label: string }>
}

export interface NetworkGraphData {
  level: 1 | 2
  query: string | null
  limit_per_type: number
  ontologies: NetworkOntologySection[]
  errors: Array<{ ontology_id: number; message: string }>
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  bridges: { enabled: boolean; groups: NetworkBridgeGroup[] }
  meta: {
    node_budget: number
    edge_budget: number
    truncated: boolean
    dropped_edges: number
    node_count: number
    edge_count: number
    selected_ontologies: number
    total_instances: number
  }
}

export interface NetworkInstanceDetail {
  id: string
  label: string
  object_type: {
    id: string
    name: string
    display_name: string
    primary_key: string | null
    properties: Array<{ name: string; display_name?: string; type?: string }>
  }
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  source: string | null
  external_id: string | null
}

export interface NetworkPathResult {
  kind: 'path'
  source_instance_id: string
  target_instance_id: string
  source_label: string
  target_label: string
  direction: string
  max_depth: number
  /** node_ids / edge_ids 为网络图里的节点、边 ID。 */
  paths: Array<{ node_ids: string[]; edge_ids: string[]; hops: number }>
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  found: boolean
  truncated: boolean
}

export interface NetworkImpactResult {
  kind: 'impact'
  mode: string
  change: {
    instance_id: string
    instance_label: string
    object_type: string
    property: string
    property_label: string
    current_value?: unknown
    proposed_value?: unknown
  }
  direction: string
  max_depth: number
  summary: { related: number; direct: number; indirect: number }
  /** changed=被修改的实例本身（depth 0）；direct=1 跳；indirect=≥2 跳。 */
  impacts: Array<{
    instance_id: string
    /** 网络图节点 ID，便于在画布上高亮。 */
    node_id: string
    label: string
    object_type: string
    depth: number
    classification: 'changed' | 'direct' | 'indirect'
    certainty: string
  }>
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  truncated: boolean
  disclaimer: string
}
