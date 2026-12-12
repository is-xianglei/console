import type {
  PipelineTaskGlobalHistoryParams,
  PipelineTaskHistoryParams,
  PipelineTaskListParams,
  PipelineTaskPayload,
} from '@/interfaces/data-integration/api'
import type {
  PipelineTask,
  PipelineTaskDeleteResult,
  PipelineTaskGlobalRun,
  PipelineTaskPage,
  PipelineTaskPipelineOptions,
  PipelineTaskRun,
  PipelineTaskRunAudit,
  PipelineTaskRunPage,
  PipelineTaskStats,
  PipelineTaskTriggerResult,
  SelectablePipelineList,
} from '@/interfaces/data-integration/model'
import { request } from '../index'
import { toQuery } from '../ontology/query'

// 数据任务池接口（/api/pipeline-tasks，路径与字段照参考）：统计、分页列表、流水线筛选候选、可选流水线、
// 增删改、启停、立即执行 / 全量回填、单任务与全部执行记录、单次执行审计明细。
// 第 2 步成品集分页预览复用 GET /datasets/{id}/preview（../data-integration/datasets 的 previewManualDataset）。

/** KPI、状态分布、近 7 日趋势与最近执行（GET /pipeline-tasks/stats），全量口径。 */
export function getPipelineTaskStats(): Promise<PipelineTaskStats> {
  return request<PipelineTaskStats>('/pipeline-tasks/stats')
}

/** 分页列表（GET /pipeline-tasks?search&status&enabled&pipeline_id&page&page_size）；搜索去首尾空白，空值不带，enabled=false 要带。 */
export function listPipelineTasks(params: PipelineTaskListParams): Promise<PipelineTaskPage> {
  return request<PipelineTaskPage>(`/pipeline-tasks${toQuery({
    search: params.search?.trim(),
    status: params.status,
    enabled: params.enabled,
    pipeline_id: params.pipeline_id,
    page: params.page,
    page_size: params.page_size,
  })}`)
}

/** 列表「按数据流水线筛选」的候选（GET /pipeline-tasks/pipeline-options），每项带任务数。 */
export function listPipelineTaskOptions(): Promise<PipelineTaskPipelineOptions> {
  return request<PipelineTaskPipelineOptions>('/pipeline-tasks/pipeline-options')
}

/** 新建 / 编辑第 2 步的候选（GET /pipeline-tasks/selectable-pipelines）：只有已发布且已启用的流水线，附契约与成品集。 */
export function listSelectablePipelines(): Promise<SelectablePipelineList> {
  return request<SelectablePipelineList>('/pipeline-tasks/selectable-pipelines')
}

/** 单个任务（GET /pipeline-tasks/{id}），执行记录深链用；不存在 404。 */
export function getPipelineTask(taskId: number): Promise<PipelineTask> {
  return request<PipelineTask>(`/pipeline-tasks/${taskId}`)
}

/** 新建（POST /pipeline-tasks）。 */
export function createPipelineTask(payload: PipelineTaskPayload): Promise<PipelineTask> {
  return request<PipelineTask>('/pipeline-tasks', { method: 'POST', body: JSON.stringify(payload) })
}

/** 修改（PUT /pipeline-tasks/{id}），提交整张表单。 */
export function updatePipelineTask(taskId: number, payload: PipelineTaskPayload): Promise<PipelineTask> {
  return request<PipelineTask>(`/pipeline-tasks/${taskId}`, { method: 'PUT', body: JSON.stringify(payload) })
}

/** 删除（DELETE /pipeline-tasks/{id}）：流水线本身与已入湖数据不受影响。 */
export function deletePipelineTask(taskId: number): Promise<PipelineTaskDeleteResult> {
  return request<PipelineTaskDeleteResult>(`/pipeline-tasks/${taskId}`, { method: 'DELETE' })
}

/** 启用 / 停用（POST /pipeline-tasks/{id}/toggle?enabled=），没有请求体。 */
export function togglePipelineTask(taskId: number, enabled: boolean): Promise<PipelineTask> {
  return request<PipelineTask>(`/pipeline-tasks/${taskId}/toggle${toQuery({ enabled })}`, { method: 'POST' })
}

/** 立即执行或全量回填（POST /pipeline-tasks/{id}/trigger?full_refresh=），异步触发；执行中 409，消息通道不可用 503。 */
export function triggerPipelineTask(taskId: number, fullRefresh = false): Promise<PipelineTaskTriggerResult> {
  return request<PipelineTaskTriggerResult>(`/pipeline-tasks/${taskId}/trigger${toQuery({ full_refresh: fullRefresh })}`, { method: 'POST' })
}

/** 单个任务的执行记录（GET /pipeline-tasks/{id}/histories?page&page_size&status&trigger_type&created_from&created_to）。 */
export function listPipelineTaskHistories(taskId: number, params: PipelineTaskHistoryParams): Promise<PipelineTaskRunPage<PipelineTaskRun>> {
  return request<PipelineTaskRunPage<PipelineTaskRun>>(`/pipeline-tasks/${taskId}/histories${toQuery({
    page: params.page,
    page_size: params.page_size,
    status: params.status,
    trigger_type: params.trigger_type,
    created_from: params.created_from,
    created_to: params.created_to,
  })}`)
}

/** 全部执行记录（GET /pipeline-tasks/histories?…&search&pipeline_id）；搜索去首尾空白。 */
export function listAllPipelineTaskHistories(params: PipelineTaskGlobalHistoryParams): Promise<PipelineTaskRunPage<PipelineTaskGlobalRun>> {
  return request<PipelineTaskRunPage<PipelineTaskGlobalRun>>(`/pipeline-tasks/histories${toQuery({
    page: params.page,
    page_size: params.page_size,
    search: params.search?.trim(),
    pipeline_id: params.pipeline_id,
    status: params.status,
    trigger_type: params.trigger_type,
    created_from: params.created_from,
    created_to: params.created_to,
  })}`)
}

/** 单次执行的审计明细（GET /pipeline-tasks/{task_id}/runs/{run_id}/audit）：配置快照、产物样本与原始入湖影响。 */
export function getPipelineTaskRunAudit(taskId: number, runId: number): Promise<PipelineTaskRunAudit> {
  return request<PipelineTaskRunAudit>(`/pipeline-tasks/${taskId}/runs/${runId}/audit`)
}
