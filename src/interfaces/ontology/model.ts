// 本体模型模块的领域对象与响应体。
// 字段名、大小写照 OpenOntology：v1（/api/v1/ontologies、/domains）为 snake_case；
// v2 formal / 版本 / 网络为 camelCase；版本树、数据集、流水线沿用后端 snake_case。

// ============================================================
// v1 本体与领域
// ============================================================

export type OntologyStatus = 'draft' | 'creating' | 'created' | 'published' | 'archived'

/** 本体列表项（GET /api/v1/ontologies）。四类计数取自当前发布快照，未发布时取最新草稿。 */
export interface OntologyListItem {
  id: string
  name: string
  domain: string
  description?: string
  /** Nuxt UI 图标名，如 i-lucide-wrench。 */
  icon?: string
  status: OntologyStatus
  /** 当前版本号：已发布为发布号（v3），未发布为草稿号（v0）。 */
  version: string
  current_release_id: string | null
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

/** 业务领域（GET /api/v1/domains）。 */
export interface OntologyDomain {
  id: string
  name: string
  description: string
  created_by: string
  created_at: string
  updated_at: string
}

/** 导入结构的结果（POST /api/v1/ontologies/import）。 */
export interface OntologyImportResult {
  ontology: OntologyDetail
  version: {
    id: string
    version_number: 'v0'
    version_label: string
  }
  counts: {
    objectTypes: number
    linkTypes: number
    actions: number
    functions: number
  }
}

/** 导出包（GET /api/v1/ontologies/{id}/export），只含结构不含实例。 */
export interface OntologyExportPackage {
  format: 'ontology-structure'
  formatVersion: 1
  exportedAt: string
  ontology: {
    id: string
    name: string
    domain: string
    description?: string
    icon: string
    sourceVersion: string
    sourceStatus: OntologyStatus
  }
  structure: {
    objectTypes: ObjectType[]
    linkTypes: LinkType[]
    actions: OntologyAction[]
    functions: OntologyFunction[]
  }
  canvasLayout: CanvasLayout | null
}

// ============================================================
// v2 formal 结构：对象类型 / 关系 / 动作 / 函数 / 哨兵
// ============================================================

export type PropertyType = 'string' | 'number' | 'boolean' | 'date' | 'datetime' | 'array' | 'object' | 'reference'

/** 属性值来源：存储型 / 计算型（由 object 函数派生）。 */
export type PropertySource = 'stored' | 'computed'

/** 属性与数据集字段的绑定血缘；inferred=true 表示没有显式映射，按名称推断。 */
export interface PropertyDataBinding {
  mappingId?: string
  curatedDatasetId?: string
  datasetName?: string
  sourceColumn?: string
  originalColumn?: string
  pipelineId?: string
  transformNodeId?: string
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
  displayName: string
  type: PropertyType
  required: boolean
  description?: string
  defaultValue?: unknown
  validation?: PropertyValidation
  /** type=reference 时指向的对象类型 ID。 */
  referenceType?: string
  /** 默认 stored；computed 时由 functionId 指向的 object 函数计算。 */
  source?: PropertySource
  functionId?: string
  dataBinding?: PropertyDataBinding
}

export interface ObjectType {
  id: string
  name: string
  displayName: string
  description?: string
  icon?: string
  color?: string
  /** 主键属性名（properties[].name）。 */
  primaryKey: string
  properties: OntologyProperty[]
  createdAt: string
  updatedAt: string
}

export type LinkCardinality = 'one-to-one' | 'one-to-many' | 'many-to-one' | 'many-to-many'

export interface LinkType {
  id: string
  name: string
  displayName: string
  description?: string
  sourceObjectTypeId: string
  targetObjectTypeId: string
  cardinality: LinkCardinality
  sourceRole?: string
  targetRole?: string
  /** 关系属性（胖关系）。 */
  properties?: OntologyProperty[]
  createdAt: string
  updatedAt: string
}

export type ActionParameterOption = { label: string; value: unknown } | string | number | boolean | null

export interface ActionParameter {
  id: string
  name: string
  displayName?: string
  type: PropertyType
  required: boolean
  description?: string
  defaultValue?: unknown
  options?: ActionParameterOption[]
}

export type ActionRuleType = 'create_object' | 'update_property' | 'create_link' | 'delete_link' | 'validation' | 'webhook' | 'notification' | 'function'

export interface ActionPropertyMapping {
  targetProperty: string
  sourceType: 'parameter' | 'source_property' | 'property' | 'expression' | 'constant' | 'function'
  sourceValue: string
  functionId?: string
}

export interface CreateObjectConfig {
  type: 'create_object'
  targetObjectTypeId: string
  propertyMappings: ActionPropertyMapping[]
}

export interface UpdatePropertyConfig {
  type: 'update_property'
  targetProperty: string
  valueSource: 'parameter' | 'expression' | 'constant' | 'function'
  value: string
  functionId?: string
}

export interface CreateLinkConfig {
  type: 'create_link'
  linkTypeId: string
  targetSource: 'parameter' | 'created_object' | 'expression' | 'source'
  targetValue: string
}

export interface DeleteLinkConfig {
  type: 'delete_link'
  linkTypeId: string
  condition?: string
}

export interface ValidationConfig {
  type: 'validation'
  condition: string
  errorMessage: string
  functionId?: string
}

export interface WebhookConfig {
  type: 'webhook'
  url: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: Record<string, string>
  bodyTemplate?: string
}

export interface NotificationConfig {
  type: 'notification'
  channel: 'email' | 'sms' | 'push' | 'internal' | 'in_app'
  /** link = 沿关系取关联对象的属性作为收件人。 */
  recipientSource: 'parameter' | 'property' | 'constant' | 'link'
  recipient: string
  messageTemplate: string
  linkTypeId?: string
  recipientProperty?: string
}

export interface FunctionRuleConfig {
  type: 'function'
  functionId: string
  parameterMappings: ActionPropertyMapping[]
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
  displayName: string
  description?: string
  /** 动作作用的对象类型。 */
  objectTypeId: string
  parameters: ActionParameter[]
  rules: ActionRule[]
  /** 绑定的 action_validation 函数。 */
  validationFunctionId?: string
  /** 审批闸门：true 时真实执行先挂起为 pending 等人工裁决。 */
  requiresApproval: boolean
  createdAt: string
  updatedAt: string
}

export type FunctionType = 'object' | 'object_set' | 'action_validation'
export type FunctionLanguage = 'typescript' | 'expression'
export type FunctionReturnType = PropertyType | 'object_set' | 'void' | 'validation_result'

export interface FunctionParameter {
  id: string
  name: string
  displayName?: string
  type: PropertyType | 'object_set'
  required: boolean
  description?: string
  defaultValue?: unknown
}

export interface OntologyFunction {
  id: string
  name: string
  displayName: string
  description?: string
  functionType: FunctionType
  language: FunctionLanguage
  /** object / object_set 函数绑定的对象类型。 */
  targetObjectTypeId?: string
  /** action_validation 函数绑定的动作。 */
  targetActionId?: string
  parameters: FunctionParameter[]
  returnType: FunctionReturnType
  /** 函数体：表达式或 TypeScript 代码文本。 */
  body: string
  cacheStrategy?: 'none' | 'ttl' | 'materialized'
  cacheTTL?: number
  enabled: boolean
  createdAt: string
  updatedAt: string
}

/** 哨兵绑定范围：别名 → 对象类型，可带过滤表达式。 */
export interface SentinelBinding {
  alias: string
  objectTypeId: string
  filter?: string | null
}

/** 别名之间沿关系类型的连接。 */
export interface SentinelLink {
  from: string
  linkTypeId: string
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
  objectTypeId: string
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
  leftAlias: string
  leftProp: string
  op: '>' | '>=' | '<' | '<=' | '==' | '!=' | 'contains'
  rightKind: 'value' | 'property'
  rightValue?: string | number | boolean
  rightAlias?: string
  rightProp?: string
}

/** 触发时机：进入条件 / 进入与离开 / 每次全量 / 事件模式。 */
export type SentinelTriggerMode = 'on_enter' | 'on_enter_leave' | 'run_on_all' | 'on_pattern'

/** 运行状态：online=在线处置；shadow=影子（muted，只记录不执行）；disabled=停用。 */
export type SentinelStatus = 'online' | 'shadow' | 'disabled'

export interface Sentinel {
  id: string
  ontologyId: string
  name: string
  displayName: string
  description?: string
  bindings: SentinelBinding[]
  links: SentinelLink[]
  /** 判定条件表达式（如 `s.latest_value > s.upper_limit`）。 */
  condition?: string
  conditionRows?: SentinelConditionRow[]
  conditionLogic?: 'and' | 'or'
  pattern?: SentinelPattern | null
  primaryAlias?: string
  /** 处置动作。 */
  actionIds: string[]
  /** 动作参数绑定：actionId → 参数名 → 值或 `{{alias.prop}}` 模板。 */
  actionParameters?: Record<string, Record<string, SentinelParameterBinding>>
  onChange: boolean
  onSchedule: boolean
  scanIntervalSeconds: number
  lastScannedAt?: string
  triggerMode: SentinelTriggerMode
  muted: boolean
  enabled: boolean
  releaseId?: string | null
  enableGeneration?: number
  origin?: 'release_builtin' | 'assistant_dynamic'
  status: SentinelStatus
  createdAt?: string
  updatedAt?: string
}

/** 助手动态创建的哨兵（GET /formal/ontologies/{id}/agent/dynamic-sentinels）。 */
export interface DynamicSentinel extends Omit<Sentinel, 'origin' | 'releaseId'> {
  origin: 'assistant_dynamic'
  boundReleaseId: string
  createdBy?: string | null
  definitionRevision: number
  validationReport?: { passed: boolean; errors: { message?: string }[]; compatibility?: string } | null
  lastTrialAt?: string | null
  lastTrialReport?: {
    passed: boolean
    releaseId: string
    candidateCount: number
    matchCount: number
    plannedActionCount: number
  } | null
  trialCurrent: boolean
  canEnable: boolean
}

/** 哨兵技能导出（真实接口返回 zip，mock 返回 SKILL.md 文本）。 */
export interface SentinelSkillExport {
  fileName: string
  content: string
}

// ============================================================
// 映射（快照内为 camelCase）
// ============================================================

/**
 * fieldMapping：键为本体属性名、值为数据集列名；`__` 开头为隐藏键：
 * `__primary_key__`（主键列）、`__auto_apply_on_review__`（成品数据集审核通过后自动灌入）、
 * `__auto_apply_on_version__`（人工数据集新版本自动灌入）、`__applied_dataset_version_id__`（最近灌入的数据集版本）。
 */
export type MappingFieldBag = Record<string, string | boolean>

export type MappingBindingMode = 'bound' | 'name_match' | 'auto_create'

export interface OntologyMapping {
  id: string
  /** 数据集 ID（成品或人工数据集）。 */
  curatedDatasetId: string | null
  /** 数据侧实体类名；name_match 模式按它匹配对象类型 name。 */
  entityClass: string
  fieldMapping: MappingFieldBag
  /** 为 null 时按 entityClass 名称匹配（name_match）或由数据自建类型（auto_create）。 */
  targetObjectTypeId: string | null
  status: 'active' | 'draft'
  confidence: number | null
}

export interface OntologyLinkMapping {
  id: string
  /** 源端数据集；按 src[srcKey] = tgt[tgtKey] 关联。 */
  srcDatasetId: string | null
  tgtDatasetId: string | null
  /** 边数据集（胖关系）；存在时 srcKey / tgtKey 都是边数据集的列。 */
  edgeDatasetId: string | null
  relationType: string
  srcKey: string
  tgtKey: string
  status: 'active' | 'draft'
  linkTypeId: string | null
  /** 关系属性 → 列名，隐藏键同 OntologyMapping。 */
  fieldMapping: MappingFieldBag
}

// ============================================================
// 版本工作区（workspace）
// ============================================================

export interface CanvasPosition {
  x: number
  y: number
}

/** 画布布局：键为 `l1:<objectTypeId>` 或 `l2:<nodeId>`（如 `l2:property:<otId>:<propName>`）。 */
export type CanvasLayout = Record<string, CanvasPosition>

/** runtime=当前正式投影；draft=可编辑草稿；trial=试跑冻结；release=发布快照；archived=已归档。 */
export type WorkspaceMode = 'runtime' | 'draft' | 'trial' | 'release' | 'archived'

export type VersionNodeKind = 'release' | 'draft'
export type VersionLifecycleStatus = 'editing' | 'trial_ready' | 'released' | 'superseded'

/** 运行时对象实例。 */
export interface ObjectInstance {
  /** 实例 ID = 主键值。 */
  id: string
  objectTypeId: string
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  /** 数据出处：pipeline | manual | import | action | collector | trial。 */
  source: string
  externalId: string | null
  createdAt: string
  updatedAt: string
}

export interface LinkInstance {
  id: string
  linkTypeId: string
  sourceObjectId: string
  targetObjectId: string
  properties: Record<string, unknown>
  createdAt: string
}

export interface OntologyWorkspace {
  id: string
  name: string
  description?: string
  /** 版本号，如 v3 / v3.1。 */
  version: string
  versionId: string
  /** 乐观并发修订戳 `<revision>:<hash>`，保存时作为 baseRevision 原样带回。 */
  revision: string
  workspaceMode: WorkspaceMode
  editable: boolean
  isCurrentRelease: boolean
  nodeKind: VersionNodeKind
  lifecycleStatus: VersionLifecycleStatus
  publishedAt: string | null
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  sentinels: Sentinel[]
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
  canvasLayout: CanvasLayout
  /** 只有试跑版本带隔离试跑实例，其余为空数组。 */
  instances: ObjectInstance[]
  linkInstances: LinkInstance[]
  executionLogs: ActionExecutionLog[]
  trialRun: TrialRun | null
}

/** 保存映射后的响应（PUT /ontologies/{id}/versions/{vid}/workspace/mappings）。 */
export interface MappingWorkspace {
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
  sentinels: Sentinel[]
  revision: string
  versionId: string
  versionNumber: string
  workspaceMode: WorkspaceMode
  editable: boolean
  isCurrentRelease: boolean
}

/** 保存画布布局的响应（PUT /ontologies/{id}/layout）。 */
export interface CanvasLayoutSaveResult {
  versionId: string
  positions: CanvasLayout
}

// ============================================================
// 业务语义与业务模型
// ============================================================

export interface SemanticOverview {
  hasSemanticLayer: boolean
  documentTitle: string | null
  documentStale: boolean
  canvasCounts: {
    objects: number
    actors: number
    behaviors: number
    events: number
    rules: number
    scenarios: number
    processes: number
  }
  structureCounts: {
    objectTypes: number
    linkTypes: number
    actions: number
    functions: number
    sentinels: number
  }
  consistency: { issueCount: number; byCode: Record<string, number> }
}

/** 语义一致性问题；code 见 semantic_business_missing / semantic_structure_missing / semantic_document_stale 等。 */
export interface SemanticIssue {
  code: string
  kind: 'objectType' | 'linkType' | 'action' | 'function' | 'sentinel' | 'document'
  id: string
  name: string
  message: string
  field?: string
}

/** 版本语义层快照：业务文档 Markdown。 */
export interface VersionSemanticLayer {
  documentTitle: string
  documentMd: string
  semanticRevision: number
  updatedAt: string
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
  sessionId: string
  ontologyId: string
  version: number
  updatedAt: string
  canvas: BusinessCanvas
}

// ============================================================
// 版本树 / 试跑 / 影响分析
// ============================================================

/** 发布门禁问题；按 targetId（无则 kind:id）归组即为「按元素归组的问题」。 */
export interface ReleaseGateIssue {
  code: string
  /** objectType / linkType / mapping / linkMapping / sentinel / trialRun / version / ... */
  kind: string
  id?: string
  name?: string
  message: string
  field?: string
  targetId?: string
  targetName?: string
}

export interface TrialActionEffect {
  type: 'create_object' | 'update_property' | 'create_link' | 'delete_link' | 'notification' | 'webhook'
  description: string
  status: 'planned' | 'blocked'
  committed: false
  targetObjectTypeId?: string
  targetInstanceId?: string
  property?: string
  oldValue?: unknown
  newValue?: unknown
  linkTypeId?: string
}

export interface TrialActionSample {
  actionId: string
  actionName: string
  edge: 'enter' | 'leave'
  targetInstanceId: string | null
  match: Record<string, string>
  parameters: Record<string, unknown>
  status: 'planned' | 'invalid'
  effects: TrialActionEffect[]
  validationErrors: string[]
  errorMessage: string | null
  sideEffects: 'blocked'
}

export interface TrialSentinelResult {
  id: string
  name: string
  activation: 'active' | 'muted' | 'disabled'
  matched: number
  candidateCount: number
  candidateCapReached: boolean
  parameterErrorCount: number
  errors: string[]
  plannedActions: number
  plannedActionSamples: TrialActionSample[]
  plannedActionsTruncated: boolean
  sideEffects: 'blocked'
  skipped: boolean
}

export interface TrialRunResult {
  counts: { objects: number; links: number; facts: number; datasets: number }
  /** 门禁失败时非空，status 为 failed。 */
  errors: ReleaseGateIssue[]
  warnings: Array<{ message: string; code?: string }>
  sentinels: TrialSentinelResult[]
  /** 安全结论：actionsExecuted=0 且 sideEffects='blocked' 即「仅预览、无副作用」。 */
  actionsExecuted: number
  sideEffects: 'blocked'
}

export interface TrialRun {
  id: string
  version_id: string
  revision: number
  snapshot_hash: string
  status: 'running' | 'passed' | 'failed' | 'stale'
  base_release_id: string | null
  dataset_versions: Array<{ dataset_id: string; version_no: number }>
  result: TrialRunResult
  /** 通过时与 getImpact 的 impactHash 一致，promote 需原样带回。 */
  impact_hash: string | null
  created_by: string
  created_at: string
  completed_at: string | null
}

export interface VersionNode {
  id: string
  version_number: string
  version_label: string
  /** 本次变化目标。 */
  description: string
  parent_version_id: string | null
  base_release_id: string | null
  promoted_from_id: string | null
  node_kind: VersionNodeKind
  lifecycle_status: VersionLifecycleStatus
  revision: number
  snapshot_hash: string
  hasSemanticLayer: boolean
  semanticRevision: number
  created_by: string
  created_at: string
  published_at: string | null
  latest_trial: TrialRun | null
}

/** GET /ontologies/{id}/version-tree；从未发布的本体 current_release_* 为 null。 */
export interface VersionTree {
  current_release_id: string | null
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
  versionId: string
  revision: string
  checks: TrialPreflightCheck[]
}

export interface RuntimeStateConflict {
  resourceKind: 'objectProperty' | 'object' | 'link'
  objectId?: string
  objectTypeId?: string | null
  property?: string
  linkId?: string
  linkTypeId?: string | null
  /** 当前运行态值。 */
  current: unknown
  currentPresent?: boolean
  /** 试跑候选值。 */
  candidate: unknown
  candidatePresent?: boolean
  candidateObjectPresent?: boolean
  source: string
  factId?: string | null
}

export interface RuntimeStateConflictReport {
  totalCount: number
  propertyConflictCount: number
  objectConflictCount: number
  linkConflictCount: number
  itemLimit: number
  truncated: boolean
  items: RuntimeStateConflict[]
}

export interface ImpactReport {
  impactHash: string
  /** 草稿基线不是当前发布。 */
  baseOutdated: boolean
  breakingCount: number
  breaking: Array<{ message: string }>
  /** +新增 ~修改 -删除（对象类型、关系、动作、函数、哨兵、映射合计）。 */
  total: { added: number; modified: number; deleted: number }
  semanticOverview?: SemanticOverview
  /** 删除对象类型后将失效的已发布推演服务。 */
  worldModelImpact?: Array<{ serviceId: string; name: string; status: string; missingObjectTypeIds: string[] }>
  releaseReadiness: {
    ready: boolean
    blockingCount: number
    errors: ReleaseGateIssue[]
    trialRunId: string | null
    runtimeStateConflicts?: RuntimeStateConflictReport
    repairStrategy?: 'create_draft' | 'rebase' | null
    repairSourceVersionId?: string | null
  }
}

/** 删除版本的响应。 */
export interface VersionDeleteResult {
  id: string
  version_number: string
}

// ============================================================
// formal 总览
// ============================================================

export interface RuntimeDay {
  /** UTC 日期 YYYY-MM-DD。 */
  date: string
  firings: { fired: number; error: number }
  actionRuns: { success: number; failed: number }
}

export type OverviewHealthTarget = 'design' | 'data' | 'data-mapping' | 'governance'

export interface OverviewHealthItem {
  level: 'info' | 'warn' | 'action'
  message: string
  hint?: string
  target?: OverviewHealthTarget
}

/** GET /formal/ontologies/{id}/overview。 */
export interface OntologyOverview {
  release: { id: string; version: string; publishedAt: string | null }
  model: {
    objectTypes: number
    linkTypes: number
    actions: number
    actionsRequiringApproval: number
    functions: number
    sentinels: { total: number; enabled: number; muted: number }
  }
  data: {
    instances: number
    instancesBySource: Record<string, number>
    linkInstances: number
    mappings: { total: number; bound: number; nameMatch: number; autoCreate: number; autoApply: number }
    topTypes: Array<{ id: string; name: string; count: number }>
  }
  runtime: {
    pendingApprovals: number
    decisions: { total: number; approved: number; rejected: number; recentApprovalRate: number | null }
    firings7d: { total: number; fired: number; error: number }
    actionRuns7d: { total: number; success: number; failed: number }
    daily7d: RuntimeDay[]
  }
  facts: { total: number; byKind: Partial<Record<FactKind, number>> }
  health: OverviewHealthItem[]
}

/** GET /formal/ontologies/{id}/runtime-summary。 */
export interface RuntimeSummary {
  start: string
  end: string
  days: RuntimeDay[]
}

// ============================================================
// 实例浏览（instance-browser）
// ============================================================

export interface ReleaseSummary {
  id: string
  version: string
  publishedAt: string | null
}

export interface SchemaProperty {
  id: string
  name: string
  displayName?: string
  type?: string
  required?: boolean
  source?: string
}

export interface AssociatedDataset {
  id: string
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
  displayName?: string
  description?: string
  icon?: string | null
  color?: string | null
  primaryKey?: string | null
  properties: SchemaProperty[]
  instanceCount: number
  associatedDatasets: AssociatedDataset[]
}

export interface CatalogLinkType {
  id: string
  name: string
  displayName?: string
  description?: string
  icon?: string | null
  color?: string | null
  sourceObjectTypeId: string
  targetObjectTypeId: string
  cardinality?: string
  properties: SchemaProperty[]
  instanceCount: number
  associatedDatasets: AssociatedDataset[]
}

export interface LegacyProjectionStatus {
  objectInstances: number
  linkInstances: number
  total: number
  canAdopt: boolean
  recommendedAction: 'none' | 'adopt_legacy' | 'publish_draft' | 'manual_review'
  blockingReasons: Array<{ code: string; message: string }>
}

export interface InstanceCatalog {
  release: ReleaseSummary
  objectTypes: CatalogObjectType[]
  linkTypes: CatalogLinkType[]
  legacyProjection: LegacyProjectionStatus
}

export interface ObjectRow {
  id: string
  objectTypeId: string
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  source?: string | null
  externalId?: string | null
  createdAt: string
  updatedAt: string
}

export interface EndpointSummary {
  id: string
  objectTypeId: string
  label: string
  externalId?: string | null
}

export interface LinkRow {
  id: string
  linkTypeId: string
  sourceObjectId: string
  targetObjectId: string
  sourceObject?: EndpointSummary | null
  targetObject?: EndpointSummary | null
  properties: Record<string, unknown>
  createdAt?: string | null
}

export interface InstancePage<T> {
  release: ReleaseSummary
  items: T[]
  total: number
  page: number
  pageSize: number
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
  otherCount?: number
  min?: number | string
  max?: number | string
  avg?: number
  histogram?: StatsHistogramBucket[]
}

/** GET /formal/ontologies/{id}/instance-browser/stats。 */
export interface InstanceTypeStats {
  release: ReleaseSummary
  kind: 'object' | 'link'
  objectTypeId?: string
  linkTypeId?: string
  total: number
  truncated: boolean
  /** 近 30 天每日新增。 */
  createdDaily: StatsDailyPoint[]
  updatedDaily?: StatsDailyPoint[]
  bySource?: StatsSourceEntry[]
  fields?: InstanceStatsField[]
}

/** 事实类型：属性/派生/链接/存在/决策/缺席。 */
export type FactKind = 'property' | 'derived' | 'link' | 'object' | 'decision' | 'absence'

/** 实例属性级事实（GET /formal/ontologies/{id}/instances/{iid}/facts），时间倒序。 */
export interface InstanceFact {
  id: string
  instanceId: string
  propertyName: string
  value: unknown
  /** false 表示该属性被移除。 */
  present: boolean
  kind: FactKind
  source: string
  actorId?: string | null
  causedBy?: string | null
  supersedesId?: string | null
  derivedFrom?: string[]
  recordedAt: string
}

export interface AdoptLegacyResult {
  releaseId: string
  adoptedObjectInstances: number
  adoptedLinkInstances: number
}

// ============================================================
// 数据集 / 流水线
// ============================================================

/** 成品数据集审核状态。 */
export type CuratedDatasetStatus = 'approved' | 'pending_review' | 'rejected'

export interface CuratedDataset {
  id: string
  name: string
  status: CuratedDatasetStatus
  row_count: number | null
  /** 质量分 0~100。 */
  quality_score: number | null
  /** 主键契约；复合主键逗号分隔，空串表示未声明。 */
  primary_key: string
  producer_pipeline_id: string | null
  output_key: string | null
  has_review_evidence: boolean
  created_at: string | null
  updated_at: string | null
}

export interface DatasetConsumer {
  id: string
  name: string
  status: string
  domain: string
}

export interface DatasetOverviewItem {
  id: string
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
  dataset_id: string
  columns: DatasetSchemaColumn[]
}

export interface DatasetVersionItem {
  id: string
  version_no: number
  rowcount: number | null
  storage_uri: string | null
  processed_at: string | null
}

export interface DatasetPreview {
  dataset_id: string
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

export interface Pipeline {
  id: string
  name: string
  domain?: string
  description?: string
  source_dataset_id?: string | null
  status: string
  engine?: 'n8n' | 'python'
  enabled?: boolean
  version?: number
  target_curated_ids?: string[]
  task_count?: number
  created_at?: string | null
  updated_at?: string | null
  last_run_status?: string
  last_run_at?: string | null
  last_run_error?: string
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
  targetObjectTypeId?: string
  targetInstanceId?: string
  property?: string
  oldValue?: unknown
  newValue?: unknown
  linkTypeId?: string
}

export interface ActionExecutionLog {
  /** 日志 ID（审批时即 logId）。 */
  id: string
  actionId: string
  actionName: string
  objectTypeId: string
  objectInstanceId?: string
  parameters: Record<string, unknown>
  status: ActionExecutionStatus
  validationErrors?: string[]
  effects?: ActionEffect[]
  errorMessage?: string
  executedAt: string
  durationMs?: number
  dryRun?: boolean
  /** sentinel:<sentinelId> | manual | assistant。 */
  triggerSource?: string | null
  actorId?: string | null
  decidedBy?: string | null
  decidedAt?: string | null
  decisionReason?: string | null
  /** 批准记录 → 真正的执行日志。 */
  relatedLogId?: string | null
  ontologyVersion?: string | null
  ontologyReleaseId?: string | null
  pendingApproval?: boolean
  /** 可读目标：对象类型名与实例标签（待审批列表携带）。 */
  objectTypeName?: string | null
  objectInstanceLabel?: string | null
}

export interface DecideResult {
  pendingLog: ActionExecutionLog
  /** 批准时为真正执行的日志。 */
  executionLog?: ActionExecutionLog
  decisionFactId: string
}

export type AutonomyLevel = 'L0' | 'L1' | 'L2'

/** 每个动作的自治等级与晋升建议（GET /formal/ontologies/{id}/autonomy）。 */
export interface AutonomyActionStat {
  actionId: string
  actionName: string
  requiresApproval: boolean
  /** L0=影子（绑定哨兵全静默）/ L1=人审 / L2=自动执行。 */
  level: AutonomyLevel
  shadow: boolean
  sentinels: Array<{ id: string; name: string; muted: boolean; enabled: boolean }>
  decisions: {
    approved: number
    rejected: number
    total: number
    approvalRate: number | null
    recentCount: number
    recentApprovalRate: number | null
  }
  autoRuns: { total: number; failed: number }
  pending: number
  recommendation: 'promote' | 'demote' | 'observe' | null
  recommendationReason: string | null
  thresholds: { promoteMinDecisions: number; promoteRate: number }
}

export type SentinelFiringStatus = 'fired' | 'pending' | 'no_match' | 'no_change' | 'muted' | 'error' | 'skipped'

export interface SentinelFiring {
  id: string
  sentinelId: string
  sentinelName: string
  /** on_change | schedule | manual。 */
  triggerSource: string
  status: SentinelFiringStatus
  matchCount: number
  /** 每次命中：别名 → 实例 ID。 */
  matches: Array<Record<string, string>>
  entered: string[]
  left: string[]
  actionResults: Array<{ actionId: string; logId: string | null; status: string }>
  error?: string
  durationMs?: number
  ontologyVersion?: string | null
  ontologyReleaseId?: string | null
  createdAt: string
}

/** 事实流条目（GET /formal/ontologies/{id}/facts/recent）。 */
export interface RecentFact {
  id: string
  instanceId: string
  /** 可读主体，如「设备 · 冲压机 01」。 */
  subjectLabel: string
  propertyName: string
  value: unknown
  present?: boolean
  kind: FactKind
  source: string
  actorId?: string | null
  causedBy?: string | null
  supersedesId?: string | null
  recordedAt: string
  ontologyVersion?: string | null
}

// ============================================================
// 图谱编辑器运行时
// ============================================================

export interface FunctionExecutionResult {
  success: boolean
  result?: unknown
  error?: string
  durationMs: number
  timestamp: string
  logs?: string[]
}

// ============================================================
// 本体网络（/api/v2/ontology-network）
// ============================================================

export interface NetworkOntologySection {
  id: string
  name: string
  domain: string
  /** true=读当前发布快照；false=未发布，回退最新草稿。 */
  published: boolean
  releaseId: string | null
  version: string | null
  typeCount: number
  linkTypeCount: number
  instanceCount: number
  error?: string
}

export type NetworkGraphNodeKind = 'object_type' | 'instance' | 'property'

export interface NetworkGraphNode {
  /** 全局唯一：`<ontologyId>:type:<otId>` / `<ontologyId>:instance:<iid>` / `<ontologyId>:property:<iid>:<idx>`。 */
  id: string
  /** 本体内实体 ID（对象类型 ID 或实例 ID）。 */
  entityId: string
  kind: NetworkGraphNodeKind
  label: string
  secondaryLabel?: string
  technicalName?: string
  objectTypeId?: string
  objectTypeLabel?: string
  count?: number
  color?: string | null
  description?: string | null
  source?: string | null
  externalId?: string | null
  preview?: Array<{ name: string; label: string; value: string }>
  updatedAt?: string | null
  ontologyId: string
  ontologyName: string
}

export type NetworkGraphEdgeKind = 'relation' | 'schema_relation' | 'contains' | 'attribute' | 'bridge'

export interface NetworkGraphEdge {
  id: string
  entityId?: string
  kind: NetworkGraphEdgeKind
  source: string
  target: string
  label: string
  linkTypeId?: string
  cardinality?: string
  properties?: Record<string, unknown>
  ontologyId?: string
  ontologyName?: string
  bridgeGroup?: string
  crossOntology?: boolean
}

export interface NetworkBridgeGroup {
  key: string
  label: string
  members: Array<{ nodeId: string; entityId: string; ontologyId: string; ontologyName: string; label: string }>
}

export interface NetworkGraphData {
  level: 1 | 2
  query: string | null
  limitPerType: number
  ontologies: NetworkOntologySection[]
  errors: Array<{ ontologyId: string; message: string }>
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  bridges: { enabled: boolean; groups: NetworkBridgeGroup[] }
  meta: {
    nodeBudget: number
    edgeBudget: number
    truncated: boolean
    droppedEdges: number
    nodeCount: number
    edgeCount: number
    selectedOntologies: number
    totalInstances: number
  }
}

export interface NetworkInstanceDetail {
  id: string
  label: string
  objectType: {
    id: string
    name: string
    displayName: string
    primaryKey: string | null
    properties: Array<{ name: string; displayName?: string; type?: string }>
  }
  properties: Record<string, unknown>
  computed: Record<string, unknown>
  source: string | null
  externalId: string | null
}

export interface NetworkPathResult {
  kind: 'path'
  sourceInstanceId: string
  targetInstanceId: string
  sourceLabel: string
  targetLabel: string
  direction: string
  maxDepth: number
  /** nodeIds / edgeIds 为网络图里的节点、边 ID。 */
  paths: Array<{ nodeIds: string[]; edgeIds: string[]; hops: number }>
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  found: boolean
  truncated: boolean
}

export interface NetworkImpactResult {
  kind: 'impact'
  mode: string
  change: {
    instanceId: string
    instanceLabel: string
    objectType: string
    property: string
    propertyLabel: string
    currentValue?: unknown
    proposedValue?: unknown
  }
  direction: string
  maxDepth: number
  summary: { related: number; direct: number; indirect: number }
  /** changed=被修改的实例本身（depth 0）；direct=1 跳；indirect=≥2 跳。 */
  impacts: Array<{
    instanceId: string
    /** 网络图节点 ID，便于在画布上高亮。 */
    nodeId: string
    label: string
    objectType: string
    depth: number
    classification: 'changed' | 'direct' | 'indirect'
    certainty: string
  }>
  nodes: NetworkGraphNode[]
  edges: NetworkGraphEdge[]
  truncated: boolean
  disclaimer: string
}
