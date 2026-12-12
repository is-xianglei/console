// 数据集成（资产湖 · 人工数据集）的接口实体。字段名照 AgentOS 契约（snake_case），
// 数据集 ID 为整数，导入任务 ID 为 uuid 字符串。
// 成品数据集、数据集总览、字段、流水线这些本体模块已有的类型直接复用。

import type { CuratedDataset, DatasetConsumer, DatasetFieldType, Pipeline } from '@/interfaces/ontology/model'

export type {
  CuratedDataset,
  CuratedDatasetStatus,
  DatasetConsumer,
  DatasetFieldType,
  DatasetOverviewItem,
  DatasetOverviewPage,
  DatasetSchema,
  DatasetSchemaColumn,
  Pipeline,
  PipelineColumnDefinition,
  PipelineDefinition,
  PipelineN8nDefinition,
  PipelinePythonDefinition,
} from '@/interfaces/ontology/model'

// ============================================================
// 导入 / 建表
// ============================================================

/** 后端导入任务状态。 */
export type DatasetImportJobStatus = 'queued' | 'parsing' | 'ready' | 'import_queued' | 'importing' | 'completed' | 'failed'

/** 前端进度条用的状态：多一个本地上传阶段 uploading。 */
export type DatasetImportStatus = 'uploading' | DatasetImportJobStatus

/** 解析出的列：原始表头与推断类型。 */
export interface ImportedColumn {
  name: string
  type: DatasetFieldType | string
}

/** 建表 / 导入完成后的数据集摘要。source=upload 为文件导入，manual 为空表。 */
export interface CreateTableResult {
  id: number
  name: string
  kind: string
  /** 字段标识，按定义顺序。 */
  columns: string[]
  primary_key: string
  version_no: number
  rowcount: number
  source: 'upload' | 'manual'
}

/** GET /datasets/imports/{job_id}。 */
export interface DatasetImportJob {
  job_id: string
  status: DatasetImportJobStatus
  /** 0～100。 */
  progress: number | null
  phase: string | null
  error: string | null
  filename: string
  file_size: number
  /** 工作表名；CSV 为「CSV」。 */
  sheet_name: string | null
  rowcount: number | null
  columns: ImportedColumn[]
  /** 前 200 行，键为原始表头。 */
  preview_rows: Record<string, unknown>[]
  result: CreateTableResult | null
  created_at: string | null
  updated_at: string | null
}

// ============================================================
// 维护数据
// ============================================================

/** POST /datasets/{id}/upload：上传新版本。 */
export interface UploadVersionResult {
  dataset_id: number
  dataset_name: string
  version_no: number
  rowcount: number | null
  columns_added: string[]
  columns_removed: string[]
  consumers: DatasetConsumer[]
}

/** PUT /datasets/{id}/contract：声明主键。 */
export interface DeclareContractResult {
  dataset_id: number
  /** 规范化后的 "a,b"。 */
  primary_key: string
  rows_validated: number
}

/** POST /datasets/{id}/rows/edit：在线编辑。 */
export interface RowEditResult {
  dataset_id: number
  version_no: number
  rowcount: number
  updated: number
  inserted: number
  deleted: number
}

/** GET /datasets/{id}/preview：没有任何版本时不带 dataset_name / version_no。 */
export interface ManualDatasetPreview {
  dataset_id: number
  dataset_name?: string
  version_no?: number
  total_rows: number
  offset?: number
  limit?: number
  columns: string[]
  rows: Record<string, unknown>[]
}

/** DELETE /datasets/{id}。 */
export interface DeleteDatasetResult {
  status: 'deleted'
  id: number
}

/** 删除被引用时 409 error.details 里的本体映射。 */
export interface DatasetMappingRef {
  ontology_id: number
  ontology_name: string
  mapping_id: string
  kind: string
  name: string
}

/** 删除被引用时 409 error.details 里的流水线。 */
export interface DatasetPipelineRef {
  id: number
  name: string
  status: string
}

// ============================================================
// 分享与审批
// ============================================================

export type SharePermission = 'view' | 'edit'

/** POST /manual-dataset-sharing/{dataset_id}/shares：令牌明文只在这里返回。 */
export interface CreatedShare {
  id: number
  token: string
  permission: SharePermission
  dataset_name: string
  expires_at: string | null
}

/** GET /manual-dataset-sharing/{dataset_id}/shares 的一项；令牌无法还原时为 null。 */
export interface ManualShare {
  id: number
  token: string | null
  permission: SharePermission
  label: string
  expires_at: string | null
  revoked_at: string | null
  created_at: string | null
}

export type ShareChangeStatus = 'pending' | 'approved' | 'rejected'

/** 一条行级操作：修改带 key 与 values，删除只带 key，新增只带 values。 */
export interface RowEditOp {
  key?: Record<string, unknown> | null
  values?: Record<string, unknown> | null
}

export interface ShareChangeEdits {
  base_version_no: number
  updates: RowEditOp[]
  inserts: RowEditOp[]
  deletes: RowEditOp[]
}

export interface ShareChangeSummary {
  updated: number
  inserted: number
  deleted: number
  result_rows: number
}

/** 外部提交的一份修改。 */
export interface ShareChange {
  id: number
  dataset_id: number
  base_version_no: number
  status: ShareChangeStatus
  summary: Partial<ShareChangeSummary> | null
  review_comment: string
  submitted_at: string | null
  reviewed_at: string | null
  applied_version_no: number | null
}

/** 审批任务列表的一项，比 ShareChange 多数据集名、分享备注、权限和逐行明细。 */
export interface ShareChangeItem extends ShareChange {
  dataset_name: string
  share_label: string
  permission: SharePermission
  edits: ShareChangeEdits | null
}

export interface ShareChangePage {
  items: ShareChangeItem[]
  total: number
  page: number
  page_size: number
}

// ============================================================
// 公开分享（免登录）
// ============================================================

export interface PublicColumnMeta {
  display_name: string
  nullable: boolean
}

export interface PublicManualDataset {
  dataset: {
    id: number
    name: string
    version_no: number
    total_rows: number
    columns: string[]
    column_types: Record<string, string>
    column_meta: Record<string, PublicColumnMeta>
    primary_key: string
    rows: Record<string, unknown>[]
  }
  share: {
    permission: SharePermission
    label: string
    expires_at: string | null
  }
  /** edit 链接带本链接最近 20 条提交；view 链接恒为空。 */
  changes: ShareChange[]
}

// ============================================================
// 成品数据集（D2）：审核、差异、修正、迁移
// ============================================================

/** GET /curated?paginated=true；不带 paginated 时直接返回 CuratedDataset[]。 */
export interface CuratedDatasetPage {
  items: CuratedDataset[]
  total: number
  page: number
  page_size: number
}

/** POST /curated/{id}/reviews：发起或复用对最新版本的审核。review_id 就是数据集版本 ID。 */
export interface ReviewSession {
  review_id: number
  status: 'pending'
  dataset_version_id: number
}

/** 一处行级修正：row_pk 只取 review-diff 返回的 current_row_pks，不自己编码。 */
export interface ReviewRowEdit {
  row_pk: string
  field_name: string
  /** 客户端看到的原值（后端只记录不校验）。 */
  old_value: string | null
  new_value: string | null
}

/** review-diff 的一个分页视图。 */
export interface ReviewDiffView {
  /** 没有版本（如没有上一已批准版本）时为 null。 */
  version_no: number | null
  /** 只有 current 带。 */
  dataset_version_id?: number | null
  total: number
  rows: Record<string, unknown>[]
  offset: number
  limit: number
  has_more: boolean
}

export interface ReviewDeltaUpdate {
  before: Record<string, unknown>
  after: Record<string, unknown>
}

/** 审核影响：相对上一已批准版本，含已保存的人工修正；每类样本最多 200 行。 */
export interface ReviewDelta {
  keyed_by: string[] | null
  total_before: number
  total_after: number
  added_count: number
  updated_count: number
  deleted_count: number
  unchanged_count: number
  added_sample: Record<string, unknown>[]
  updated_sample: ReviewDeltaUpdate[]
  deleted_sample: Record<string, unknown>[]
  sample_truncated: boolean
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected'

/** review-diff 里的审核：所对应版本不再是最新版本时 stale 为真，所有写操作被拒绝。 */
export interface ReviewDiffSession {
  id: number
  dataset_version_id: number
  status: ReviewStatus
  stale: boolean
  latest_dataset_version_id: number | null
  latest_version_no: number | null
}

/** GET /curated/{id}/review-diff。 */
export interface ReviewDiff {
  pk: string[]
  row_pk_encoding: 'plain-string' | 'json-array'
  /** 与 current.rows 逐行对齐的规范 row_pk；主键不完整的行为 null。 */
  current_row_pks: Array<string | null>
  /** 本次接受后全量：叠加了该版本已保存、尚未批准的修正。 */
  current: ReviewDiffView
  /** 上一已批准版本全量；没有时 version_no 为 null。 */
  previous: ReviewDiffView
  delta: ReviewDelta | null
  /** 成品数据集的每个版本都是一次审核，有版本时总会带上。 */
  review?: ReviewDiffSession | null
}

/** POST /curated/reviews/{review_id}/edits。 */
export interface ReviewEditsResult {
  saved: number
}

/** 批准后自动灌入本体的派发结果；AgentOS 目前总是 queued。 */
export interface MappingDispatch {
  status: 'queued' | 'success' | 'failed'
  event_id?: number | null
  event_status?: string | null
  durable?: boolean
  error?: string | null
}

/** POST /curated/reviews/{review_id}/approve | reject；驳回不带 mapping_dispatch。 */
export interface ReviewDecisionResult {
  review_id: number
  status: 'approved' | 'rejected'
  mapping_dispatch?: MappingDispatch | null
}

export type DatasetMigrationStatus = 'queued' | 'running' | 'completed' | 'failed'

/** 迁移完成后的副本摘要（页面只用到 rowcount）。 */
export interface DatasetMigrationResult {
  id?: number
  name?: string
  version_no?: number
  rowcount?: number | null
}

/** 成品数据集迁移到人工数据集的任务；任务 ID 是 uuid 字符串。 */
export interface DatasetMigrationJob {
  job_id: string
  status: DatasetMigrationStatus
  /** 0～100。 */
  progress: number | null
  phase: string | null
  error: string | null
  source_dataset_id: number | null
  /** 源名称，源被删后仍可显示。 */
  source_dataset_name: string
  /** 副本名「{源名}（人工副本）」，重名时加「 2」「 3」。 */
  target_name: string
  result: DatasetMigrationResult | null
  created_at: string | null
  updated_at: string | null
}

// ============================================================
// 数据流水线（D3a）：列表概况、试运行、字段契约校验、运行记录、Python 脚本、n8n 可用性
// 流水线 ID、运行 ID、脚本版本 ID 是整数，试运行 ID 是 uuid 字符串。
// ============================================================

/** 近 7 日趋势的一天（上海时区自然日）。 */
export interface PipelineTrendPoint {
  /** YYYY-MM-DD。 */
  date: string
  runs: number
  errors: number
}

/** 列表概况：全量口径（不含已归档），不受筛选影响。 */
export interface PipelineOverview {
  total: number
  published: number
  enabled: number
  latest_failed: number
  trend_7d?: PipelineTrendPoint[] | null
}

/** GET /pipelines?paginated=true；不带 paginated 时直接返回 Pipeline[]（最多 100 条）。 */
export interface PipelinePage {
  items: Pipeline[]
  total: number
  page: number
  page_size: number
  overview: PipelineOverview | null
}

/** DELETE /pipelines/{id}：归档。 */
export interface PipelineArchiveResult {
  status: 'archived'
  id: number
}

/** POST /pipelines/{id}/publish。 */
export interface PipelinePublishResult {
  id: number
  status: string
  version: number
  enabled: boolean
  /** 主键与资产湖已固化主键不一致等提示，不阻断发布。 */
  warnings: string[] | null
}

export interface DryRunDrift {
  added: string[]
  missing: string[]
}

/** 试运行的一个产物；Python 与 n8n 恒为单产物。 */
export interface DryRunOutput {
  dataset_name: string
  dataset_exists: boolean
  rows_out: number
  /** 预检后前 50 行的键并集。 */
  columns: string[]
  /** 预检后的行（单产物有契约时已按契约改名），最多 max_rows 行。 */
  sample: Record<string, unknown>[]
  gate_error: string | null
  /** 逗号分隔的主键。 */
  pk: string
  /** lake / pipeline / task / 空串。 */
  pk_source: string
  warnings: string[]
  drift: DryRunDrift | null
}

/** POST /pipelines/{id}/dry-run?max_rows=：同步执行一次，不入湖。 */
export interface DryRunResult {
  dry_run_id: string
  engine: string
  rows_in: number
  rows_out: number
  outputs: DryRunOutput[]
}

/** GET /pipelines/{id}/dry-run/{dry_run_id}/rows。 */
export interface DryRunRowsPage {
  total: number
  page: number
  page_size: number
  columns: string[]
  rows: Record<string, unknown>[]
}

export type ValidationSeverity = 'error' | 'warning'

export interface ValidationIssue {
  /** 结构类错误为空串。 */
  field_key: string
  severity: ValidationSeverity
  message: string
}

/** POST /pipelines/{id}/validate-definitions：valid = 没有 severity=error 的项；通过即写发布凭证。 */
export interface ValidateDefinitionsResult {
  valid: boolean
  errors: ValidationIssue[]
}

export type PipelineRunStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled'

/** GET /pipelines/{id}/runs 的一项与 GET /pipelines/runs/{run_id}。正式运行由数据任务池写入。 */
export interface PipelineRun {
  id: number
  status: PipelineRunStatus | string
  stats: Record<string, unknown> | null
  error_log: string | null
  started_at: string | null
  finished_at: string | null
}

/** 脚本执行结果：脚本报错不算接口错误，ok=false 并带 error 与 traceback。 */
export interface ScriptExecutionResult {
  ok: boolean
  /** ok 且行格式校验通过。 */
  format_valid: boolean
  format_error: string | null
  /** 失败时为 0。 */
  row_count: number
  /** 前 50 行按出现顺序去重的列。 */
  columns: string[]
  /** 前 50 行。 */
  sample: Record<string, unknown>[]
  stdout: string
  error: string | null
  /** 编译文件名是 <string>，前端据此定位行号。 */
  traceback: string
  duration_ms: number
  /** 平台执行时限（秒）。 */
  timeout_seconds?: number | null
}

/** POST /pipelines/{id}/script/cancel。 */
export interface ScriptCancelResult {
  cancelled: boolean
}

/** PUT /pipelines/{id}/script：服务端重新执行并复验后保存。 */
export interface ScriptSaveResult {
  pipeline: Pipeline
  execution: ScriptExecutionResult
}

/** 脚本历史版本：每次保存冻结一版，只保留最近 20 版。 */
export interface ScriptVersion {
  id: number
  version_no: number
  script: string
  output_columns: string[]
  row_count: number
  duration_ms: number
  created_at: string | null
}

/** GET /pipelines/{id}/script/versions，version_no 倒序。 */
export interface ScriptVersionList {
  items: ScriptVersion[]
}

/** n8n 配置与探活：reachable 只在已配置且启用时有，error 只在探活失败时有。 */
export interface StewardN8nStatus {
  configured: boolean
  enabled: boolean
  api_url: string
  reachable?: boolean
  error?: string
}

/** GET /steward/status：n8n 配置与探活；llmReady 目前恒为 false（对话后端尚未提供）。 */
export interface StewardStatus {
  n8n: StewardN8nStatus
  python: { configured: boolean }
  llmReady: boolean
  pipelineCounts: Record<string, number>
}

// ============================================================
// 数据流水线（D3b）：n8n 骨架工作流与文件资产
// 字段名照参考（bootstrap 的 record 是 camelCase，其余 snake_case）；文件资产 ID 是 uuid 字符串。
// ============================================================

/** 骨架工作流里的一个节点；type 已去掉 n8n-nodes-base. 前缀。 */
export interface StewardWorkflowNode {
  name: string
  type: string
  disabled: boolean
}

/** 骨架工作流摘要。 */
export interface StewardWorkflowSummary {
  node_count: number
  nodes: StewardWorkflowNode[]
  connections: number
  has_trigger: boolean
  webhook_path: string | null
}

/** POST /steward/pipelines/bootstrap 返回的受管流水线记录；pipelineId 为空表示没有生成平台流水线。 */
export interface StewardPipelineRecord {
  id: number | string
  name: string
  description: string
  n8nWorkflowId: string | null
  status: string
  pipelineId: number | null
  pipelineStatus: string | null
  conversationId: string | null
  createdAt: string | null
  updatedAt: string | null
  active: boolean
  summary: StewardWorkflowSummary | null
}

/** POST /steward/pipelines/bootstrap 的响应体（外壳 data 已拆）。 */
export interface StewardBootstrapResult {
  record: StewardPipelineRecord
}

/**
 * 输出行里的规范文件引用（平台校验并签发分享令牌后替换）。
 * download_url 是 /api/... 相对地址（需登录）；authenticated_url 是控制台页面的相对路径 /file-assets/{id}/download；
 * share_url 是 /api/public/... 匿名下载地址，没有分享时为 null。
 */
export interface PipelineFileRef {
  $type: 'file_ref'
  id: string
  name: string
  size: number
  content_type?: string | null
  sha256?: string | null
  download_url: string
  authenticated_url?: string | null
  share_url?: string | null
}

/** GET · POST · DELETE /file-assets/{id}/share；DELETE 额外带 status: "revoked"。 */
export interface FileAssetShare {
  asset_id: string
  enabled: boolean
  recoverable: boolean
  token: string | null
  share_url: string | null
  permanent: boolean
  expires_at: string | null
  created_at: string | null
  revoked_at: string | null
  status?: string
}

// ============================================================
// 数据任务池（D4）：任务、统计、执行记录与审计明细
// 任务 ID、流水线 ID、执行记录 ID、成品数据集 ID 都是整数；时间是带时区的 ISO 字符串。
// ============================================================

/** 入库方式：全量覆盖 / 直接追加 / 主键合并 / 去重追加。 */
export type PipelineTaskWriteMode = 'overwrite' | 'append' | 'upsert' | 'append_dedup'

export type PipelineTaskScheduleType = 'MANUAL' | 'CRON' | 'INTERVAL'

/** 任务的运行状态（最近一次执行的结果）；running 是唯一活跃态。 */
export type PipelineTaskStatus = 'idle' | 'running' | 'success' | 'failed'

/** 单次入库对资产湖的行级影响计数。 */
export interface LakeImpact {
  added: number
  updated: number
  deleted: number
}

/** GET /pipeline-tasks 的一项与 GET /pipeline-tasks/{id}。字符串字段为空时是空串。 */
export interface PipelineTask {
  id: number
  name: string
  description: string
  pipeline_id: number
  write_mode: PipelineTaskWriteMode
  /** 入湖主键（取自流水线发布契约，逗号分隔）。 */
  primary_key: string
  soft_delete_column: string
  skip_empty: boolean
  /** 增量游标列；空串表示每次全量。 */
  cursor_column: string
  /** 上次成功运行推进到的水位；空串表示还没建立。 */
  last_cursor_value: string
  schedule_type: PipelineTaskScheduleType
  cron_expression: string
  interval_seconds: number
  enabled: boolean
  status: PipelineTaskStatus | string
  lease_expires_at: string | null
  last_run_at: string | null
  /** 最近一次执行的输出行数。 */
  last_rows: number
  last_error: string
  created_by_user_id: number | null
  created_at: string | null
  updated_at: string | null
  /** 流水线不存在时为「(已删除)」。 */
  pipeline_name: string
  /** published / draft / archived；流水线不存在时为 deleted。 */
  pipeline_status: string
  pipeline_enabled: boolean
  pipeline_version: number | null
  next_run_at: string | null
  last_impact: LakeImpact | null
}

export interface PipelineTaskPage {
  total: number
  items: PipelineTask[]
  page: number
  page_size: number
}

export type PipelineTaskRunStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled'

export type PipelineTaskTriggerType = 'manual' | 'scheduled'

/** stats.recent_runs 的一项。 */
export interface PipelineTaskRecentRun {
  id: number
  task_id: number
  task_name: string
  pipeline_name: string
  status: PipelineTaskRunStatus | string
  trigger_type: PipelineTaskTriggerType | string
  started_at: string | null
  finished_at: string | null
  rows_out: number
  lake_impact: LakeImpact | null
  error_message: string
}

/** GET /pipeline-tasks/stats：全量口径，不受列表筛选影响；recent_runs 最多 30 条。 */
export interface PipelineTaskStats {
  total: number
  running: number
  success: number
  idle: number
  failed: number
  enabled: number
  today_runs: number
  today_errors: number
  total_runs: number
  total_errors: number
  trend_7d: PipelineTrendPoint[]
  recent_runs: PipelineTaskRecentRun[]
}

/** 列表「按数据流水线筛选」的候选：有任务的流水线及其任务数。 */
export interface PipelineTaskPipelineOption {
  id: number
  name: string
  task_count: number
}

/** GET /pipeline-tasks/pipeline-options。 */
export interface PipelineTaskPipelineOptions {
  items: PipelineTaskPipelineOption[]
}

/** 流水线发布契约的一列（入湖列名、类型、中文名、主键、允许空）。 */
export interface SelectablePipelineColumn {
  name: string
  type: string
  field_name: string
  is_primary_key: boolean
  nullable: boolean
}

/** 流水线发布契约：主键只读继承给任务。 */
export interface SelectablePipelineContract {
  /** 逗号分隔；未声明为空串。 */
  primary_key: string
  columns: SelectablePipelineColumn[]
}

/** 候选流水线产出的一个成品数据集。 */
export interface SelectableCuratedDataset {
  id: number
  name: string
  rowcount: number
  version_no: number
  /** 湖中已固化的主键（逗号分隔），用来发现契约漂移。 */
  primary_key: string
  /** 当前版本的审核状态；只有 approved 能预览实际数据。 */
  review_status: string
  columns: Array<{ name: string; type: string }>
}

/** 新建 / 编辑任务第 2 步的候选：已发布且已启用的流水线。 */
export interface SelectablePipeline {
  id: number
  name: string
  version: number | null
  domain: string
  status: string
  total_rows: number
  contract: SelectablePipelineContract | null
  curated_datasets: SelectableCuratedDataset[]
  updated_at: string | null
}

/** GET /pipeline-tasks/selectable-pipelines。 */
export interface SelectablePipelineList {
  items: SelectablePipeline[]
  total: number
}

/** DELETE /pipeline-tasks/{id}。 */
export interface PipelineTaskDeleteResult {
  status: 'ok'
}

/** POST /pipeline-tasks/{id}/trigger：异步触发，执行中 409，消息通道不可用 503。 */
export interface PipelineTaskTriggerResult {
  status: 'triggered'
  task_id: number
}

/** 执行时刻的任务配置快照（字段可能缺省）。 */
export interface PipelineTaskConfigSnapshot {
  task_name?: string
  pipeline_id?: number
  pipeline_name?: string
  pipeline_version?: number | null
  write_mode?: string
  primary_key?: string
  soft_delete_column?: string
  cursor_column?: string
  full_refresh?: boolean
  skip_empty?: boolean
  schedule_type?: string
  cron_expression?: string
  interval_seconds?: number
}

/** 单个任务执行记录（GET /pipeline-tasks/{id}/histories 的一项）。 */
export interface PipelineTaskRun {
  id: number
  status: PipelineTaskRunStatus | string
  trigger_type: PipelineTaskTriggerType | string
  created_at: string | null
  started_at: string | null
  finished_at: string | null
  rows_in: number
  rows_out: number
  lake_rows: number | null
  write_mode: string | null
  /** 空输出保护跳过入库的产物；非空即「已跳过入库」。 */
  skipped_outputs: Record<string, unknown>[] | null
  curated_dataset_ids: number[]
  lake_impact: LakeImpact | null
  config_snapshot: PipelineTaskConfigSnapshot | null
  error_message: string
}

/** 全部执行记录（GET /pipeline-tasks/histories 的一项）多带任务与流水线。 */
export interface PipelineTaskGlobalRun extends PipelineTaskRun {
  task_id: number
  task_name: string
  pipeline_id: number
  pipeline_name: string
}

export interface PipelineTaskRunPage<T extends PipelineTaskRun = PipelineTaskRun> {
  total: number
  items: T[]
  page: number
  page_size: number
}

/** 声明了增量游标的任务，每次运行的游标参数。 */
export interface PipelineTaskRunParams {
  cursor_column: string
  cursor_since: string | null
  full_refresh: boolean
}

/** 单个成品数据集的原始入湖影响（相对上一原始快照），结构与审核影响相同。 */
export type LakeImpactDetail = ReviewDelta

/** 审计明细里的一个产物。 */
export interface PipelineTaskRunAuditOutput {
  curated_dataset_id: number | null
  curated_dataset_name: string | null
  version_no: number | null
  dataset_version_id: number | null
  table_name: string | null
  rows_out: number | null
  lake_rows: number | null
  primary_key: string | null
  output_columns: string[]
  output_sample: Record<string, unknown>[]
  lake_impact: LakeImpactDetail | null
  /** 空输出保护跳过时的原因；明细视图不展示，只在深链时重建 skipped_outputs。 */
  skipped: string | null
  gate_warnings: string[] | null
}

/** GET /pipeline-tasks/{task_id}/runs/{run_id}/audit：配置快照、产物样本与原始入湖影响。 */
export interface PipelineTaskRunAudit {
  id: number
  task_id: number
  status: PipelineTaskRunStatus | string
  trigger_type: PipelineTaskTriggerType | string
  started_at: string | null
  finished_at: string | null
  created_at: string | null
  rows_in: number
  rows_out: number
  lake_rows: number | null
  write_mode: string | null
  lake_impact: LakeImpact | null
  config_snapshot: PipelineTaskConfigSnapshot | null
  run_params: PipelineTaskRunParams | null
  /** 本次运行推进到的水位；空产出或失败为 null。 */
  watermark_after: string | null
  pipeline: { id: number; name: string; version: number | null; status: string; domain: string | null }
  outputs: PipelineTaskRunAuditOutput[]
  error_message: string
}

// ============================================================
// 数据管家（D5）：对话、会话文件、实时浏览器的数据结构
// 字段照参考 /steward/* 的 DTO（camelCase）。D5 只做界面，这些接口后端尚未提供，类型先备好，接上后渲染组件直接可用。
// ============================================================

/** 可编排流水线面板的一行（照参考 StewardPipeline）。前端由 GET /pipelines 映射：id 是流水线 ID 的字符串，pipelineId 是数字 ID。 */
export interface StewardPipeline {
  id: string
  name: string
  description: string
  n8nWorkflowId: string
  /** 治理记录自身状态：在管 / 已归档。 */
  status: 'draft' | 'archived'
  pipelineId: number | null
  /** 发布状态：发布 / 撤回只在编辑向导。 */
  pipelineStatus: 'draft' | 'published'
  conversationId: string | null
  /** 工作流摘要只有 /steward/pipelines 才有，由 /pipelines 映射时为 null。 */
  summary: StewardWorkflowSummary | null
  createdAt: string | null
  updatedAt: string | null
  /** 参考是 n8n 侧工作流是否激活；这里取流水线的启用状态。 */
  active?: boolean | null
}

/** 工具步骤里联网检索的一条结果。 */
export interface StewardSearchResult {
  title: string
  url: string
  snippet: string
}

/** 执行预览工具返回的输出样例表。 */
export interface StewardTablePreview {
  title: string
  node?: string
  executionId?: string
  columns: string[]
  rows: Record<string, unknown>[]
  totalRows: number
  shownRows: number
  totalColumns: number
  omittedColumns: number
  missingColumns: string[]
  redactedColumns: string[]
  truncated: boolean
}

/** 助手回复里的一次工具调用。 */
export interface StewardStep {
  tool: string
  arguments: Record<string, unknown>
  summary: string
  durationMs: number
  error?: string
  preview?: StewardTablePreview
  searchResults?: StewardSearchResult[]
}

/** 会话里的一条消息。 */
export interface StewardMessageDTO {
  id: string
  role: 'user' | 'assistant'
  content: string
  steps: StewardStep[]
  touchedPipelineIds: string[]
  model?: string | null
  tokenUsage?: Record<string, unknown> | null
  createdAt: string
}

/** 会话记录。 */
export interface StewardConversationDTO {
  id: string
  title: string
  browserSourceId?: string
  createdAt: string
  updatedAt: string
  messages?: StewardMessageDTO[]
}

/** 会话文件（上传件、网页下载件、管家创建或编辑的文件）。 */
export interface StewardArtifact {
  id: string
  filename: string
  /** 工作区里的相对路径，用 / 分隔目录。 */
  relativePath?: string
  /** upload / download / generated / edited。 */
  source: string
  sourceUrl?: string | null
  mimeType: string
  size: number
  sha256: string
  extractedChars: number
  extractError?: string | null
  urls: string[]
  createdAt: string
}

/** 对话流式事件（参考 POST /steward/chat 的 SSE）。 */
export type StewardEvent =
  | { type: 'meta'; conversationId: string; model: string }
  | ({ type: 'step' } & StewardStep)
  | { type: 'answer'; content: string; touchedPipelineIds: string[]; usage?: unknown }
  | { type: 'error'; message: string }
  | { type: 'done' }

/** 浏览器来源：平台 Docker 浏览器 / 远程 CDP / 我的电脑（伴随脚本）。 */
export type BrowserSourceType = 'managed' | 'remote_cdp' | 'companion'

export interface BrowserSource {
  id: string
  name: string
  sourceType: BrowserSourceType
  enabled: boolean
  online: boolean | null
  hasSecret: boolean
  lastSeenAt?: string | null
  pairingToken?: string | null
}

/** 实时浏览器捕获的接口请求或文件。 */
export interface BrowserCapture {
  id: string
  method: string
  url: string
  resourceType: string
  status: number
  contentType: string
  responseShape?: unknown
  responsePreview?: string
  pagination?: { mode: string; requestParams: Record<string, string>; responseFields: Record<string, unknown> } | null
  isApi: boolean
  isFile: boolean
  capturedAt: number
}

/** 浏览器协作状态：谁在操作、模式、管家能否继续。 */
export interface BrowserCollaborationState {
  controller: 'agent' | 'user'
  mode: 'observe' | 'transient' | 'held'
  agentCanAct: boolean
  expiresIn: number
}
