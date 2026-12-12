// 数据集成接口的请求参数与请求体（snake_case 照 AgentOS 契约）。

import type { DatasetFieldType, PipelineColumnDefinition, PipelineDefinition } from '@/interfaces/ontology/model'
import type {
  PipelineTaskRunStatus,
  PipelineTaskScheduleType,
  PipelineTaskTriggerType,
  PipelineTaskWriteMode,
  SharePermission,
  ShareChangeStatus,
} from './model'

/** GET /datasets?source=manual 的分页参数。 */
export interface ManualDatasetListParams {
  search?: string
  /** 缺省按 updated_at 倒序。 */
  sort_by?: 'created_at' | 'updated_at'
  page: number
  page_size: number
}

/** 字段契约里的一列。空表的 source_key 必须等于 name。 */
export interface TableColumnPayload {
  /** 字段标识 ^[a-z][a-z0-9_]*$。 */
  name: string
  /** 原始表头。 */
  source_key: string
  display_name: string
  type: DatasetFieldType
  /** 主键列恒为 false。 */
  nullable: boolean
}

/** POST /datasets/create-table 与 POST /datasets/imports/{job_id}/commit。 */
export interface CreateTablePayload {
  name: string
  columns: TableColumnPayload[]
  /** 逗号分隔的复合主键；未声明为空串。 */
  primary_key: string
}

export interface RowUpdateOp {
  key: Record<string, string>
  values: Record<string, string>
}

export interface RowInsertOp {
  values: Record<string, string>
}

export interface RowDeleteOp {
  key: Record<string, string>
}

/** POST /datasets/{id}/rows/edit 与公开分享提交。 */
export interface RowEditPayload {
  base_version_no: number
  updates: RowUpdateOp[]
  inserts: RowInsertOp[]
  deletes: RowDeleteOp[]
}

export interface PreviewParams {
  limit?: number
  offset?: number
}

export type ExportFormat = 'csv' | 'xlsx'

/** POST /manual-dataset-sharing/{dataset_id}/shares。 */
export interface CreateSharePayload {
  permission: SharePermission
  label: string
  /** 1～365；null 表示长期有效。 */
  expires_in_days: number | null
}

/** GET /manual-dataset-sharing/changes。 */
export interface ShareChangeListParams {
  dataset_id?: number
  status?: ShareChangeStatus
  search?: string
  page: number
  /** 1～100。 */
  page_size: number
}

/** POST /manual-dataset-sharing/changes/{change_id}/review；驳回时 comment 必填。 */
export interface ReviewChangePayload {
  decision: 'approve' | 'reject'
  comment: string
}

/** 成品数据集审核状态筛选：pending_review 为待审核，reviewed 为已批准与已驳回。 */
export type CuratedStatusFilter = 'pending_review' | 'reviewed'

/** GET /curated?paginated=true 的参数。 */
export interface CuratedListParams {
  /** 流水线 ID 或名称，原样传给后端。 */
  pipeline?: string
  /** 数据任务 ID：只留该任务关联流水线产出的成品。 */
  task_id?: number
  status?: CuratedStatusFilter
  page: number
  /** 1～100。 */
  page_size: number
}

/** GET /curated/{id}/review-diff 的参数；缺省审核最新版本。 */
export interface ReviewDiffParams {
  /** 1～1000。 */
  limit: number
  offset: number
  review_id?: number
}

// ============================================================
// 数据流水线（D3a）
// ============================================================

export type PipelineEngineFilter = 'n8n' | 'python'

/** 发布状态筛选；不传时后端排除已归档。 */
export type PipelineStatusFilter = 'published' | 'draft'

/** GET /pipelines?paginated=true 的参数。 */
export interface PipelineListParams {
  /** 名称或 ID 模糊匹配。 */
  search?: string
  engine?: PipelineEngineFilter
  status?: PipelineStatusFilter
  enabled?: boolean
  page: number
  /** 1～100。 */
  page_size: number
}

/** POST /steward/pipelines/bootstrap：在 n8n 建骨架工作流并生成平台流水线草稿。 */
export interface StewardBootstrapPayload {
  name: string
  description: string
}

/** POST /pipelines：只新建 Python 流水线；n8n 走 POST /steward/pipelines/bootstrap。 */
export interface PipelineCreatePayload {
  name: string
  description: string
  definition: PipelineDefinition
}

/** PUT /pipelines/{id}：已发布只能改名称与描述；Python 不能经此改 definition。 */
export interface PipelineUpdatePayload {
  name?: string
  description?: string
  column_definitions?: PipelineColumnDefinition[]
}

/** GET /pipelines/{id}/dry-run/{dry_run_id}/rows 的参数。 */
export interface DryRunRowsParams {
  output_index: number
  page: number
  /** 1～500。 */
  page_size: number
}

// ============================================================
// 数据任务池（D4）
// ============================================================

/** 列表的运行状态筛选（快捷标签「运行中」「异常」）。 */
export type PipelineTaskStatusFilter = 'running' | 'failed'

/** GET /pipeline-tasks 的参数；筛选空值不传。 */
export interface PipelineTaskListParams {
  /** 任务名或流水线名模糊匹配。 */
  search?: string
  status?: PipelineTaskStatusFilter
  enabled?: boolean
  pipeline_id?: number
  page: number
  /** 1～100。 */
  page_size: number
}

/** POST /pipeline-tasks 与 PUT /pipeline-tasks/{id}：主键不在这里，后端取流水线发布契约。 */
export interface PipelineTaskPayload {
  name: string
  description: string
  pipeline_id: number
  write_mode: PipelineTaskWriteMode
  soft_delete_column: string
  cursor_column: string
  skip_empty: boolean
  schedule_type: PipelineTaskScheduleType
  cron_expression: string
  interval_seconds: number
  enabled: boolean
}

/** GET /pipeline-tasks/{id}/histories 的参数；日期是带时区的 ISO 字符串。 */
export interface PipelineTaskHistoryParams {
  page: number
  page_size: number
  status?: PipelineTaskRunStatus
  trigger_type?: PipelineTaskTriggerType
  created_from?: string
  created_to?: string
}

/** GET /pipeline-tasks/histories 的参数：多一个任务或流水线名搜索和流水线筛选。 */
export interface PipelineTaskGlobalHistoryParams extends PipelineTaskHistoryParams {
  search?: string
  pipeline_id?: number
}
