import type { DryRunRowsParams, PipelineCreatePayload, PipelineListParams, PipelineUpdatePayload, StewardBootstrapPayload } from '@/interfaces/data-integration/api'
import type {
  DryRunResult,
  DryRunRowsPage,
  Pipeline,
  PipelineArchiveResult,
  PipelineColumnDefinition,
  PipelinePage,
  PipelinePublishResult,
  PipelineRun,
  ScriptCancelResult,
  ScriptExecutionResult,
  ScriptSaveResult,
  ScriptVersionList,
  StewardBootstrapResult,
  StewardStatus,
  ValidateDefinitionsResult,
} from '@/interfaces/data-integration/model'
import { request } from '../index'
import { toQuery } from '../ontology/query'

// 数据流水线接口（/api/pipelines，路径与字段照参考）：分页列表与概况、增删改、克隆、发布、启停、
// 试运行与分页取行、字段契约校验、运行记录、Python 脚本执行 / 取消 / 保存 / 历史版本，以及 n8n 可用性与骨架工作流新建（D3b）。
// 不分页的流水线数组（本体页、资产湖用）是 listPipelines，在 ../ontology/datasets。

/** 试运行默认取 100 行样本（照参考）。 */
export const DRY_RUN_MAX_ROWS = 100

/** 分页列表 + 全量概况（GET /pipelines?paginated=true&search&engine&status&enabled&page&page_size）；搜索去掉首尾空白，空串不带。 */
export function listPipelinePage(params: PipelineListParams): Promise<PipelinePage> {
  return request<PipelinePage>(`/pipelines${toQuery({
    search: params.search?.trim(),
    engine: params.engine,
    status: params.status,
    enabled: params.enabled,
    page: params.page,
    page_size: params.page_size,
    paginated: true,
  })}`)
}

/** 单条（GET /pipelines/{id}），归档行也能读到；不存在 404。 */
export function getPipeline(pipelineId: number): Promise<Pipeline> {
  return request<Pipeline>(`/pipelines/${pipelineId}`)
}

/** 新建（POST /pipelines），返回 201 与新行；同名同域 400。 */
export function createPipeline(payload: PipelineCreatePayload): Promise<Pipeline> {
  return request<Pipeline>('/pipelines', { method: 'POST', body: JSON.stringify(payload) })
}

/** 修改名称、描述、字段契约（PUT /pipelines/{id}）；已发布改契约 409。 */
export function updatePipeline(pipelineId: number, payload: PipelineUpdatePayload): Promise<Pipeline> {
  return request<Pipeline>(`/pipelines/${pipelineId}`, { method: 'PUT', body: JSON.stringify(payload) })
}

/** 归档（DELETE /pipelines/{id}）：停用并保留发布版本、运行记录与产物；被任务引用时 400。 */
export function archivePipeline(pipelineId: number): Promise<PipelineArchiveResult> {
  return request<PipelineArchiveResult>(`/pipelines/${pipelineId}`, { method: 'DELETE' })
}

/** 克隆为未发布、未启用的草稿（POST /pipelines/{id}/clone），名称加「_复制」「_复制2」…。 */
export function clonePipeline(pipelineId: number): Promise<Pipeline> {
  return request<Pipeline>(`/pipelines/${pipelineId}/clone`, { method: 'POST' })
}

/** 发布（POST /pipelines/{id}/publish {enable}）：页面固定传 false，发布不改变启用状态。 */
export function publishPipeline(pipelineId: number, enable = false): Promise<PipelinePublishResult> {
  return request<PipelinePublishResult>(`/pipelines/${pipelineId}/publish`, { method: 'POST', body: JSON.stringify({ enable }) })
}

/** 启用 / 停用（PATCH /pipelines/{id}/enabled {enabled}）：只有已发布才能启用；有关联任务时 409。 */
export function setPipelineEnabled(pipelineId: number, enabled: boolean): Promise<Pipeline> {
  return request<Pipeline>(`/pipelines/${pipelineId}/enabled`, { method: 'PATCH', body: JSON.stringify({ enabled }) })
}

/** 试运行（POST /pipelines/{id}/dry-run?max_rows=）：同步执行一次，结果暂存供分页与校验，不入湖。 */
export function dryRunPipeline(pipelineId: number, maxRows = DRY_RUN_MAX_ROWS): Promise<DryRunResult> {
  return request<DryRunResult>(`/pipelines/${pipelineId}/dry-run${toQuery({ max_rows: maxRows })}`, { method: 'POST' })
}

/** 试运行结果分页（GET /pipelines/{id}/dry-run/{dry_run_id}/rows?output_index&page&page_size）。 */
export function getDryRunRows(pipelineId: number, dryRunId: string, params: DryRunRowsParams): Promise<DryRunRowsPage> {
  return request<DryRunRowsPage>(`/pipelines/${pipelineId}/dry-run/${encodeURIComponent(dryRunId)}/rows${toQuery({
    output_index: params.output_index,
    page: params.page,
    page_size: params.page_size,
  })}`)
}

/** 按试运行暂存做字段契约全量校验（POST /pipelines/{id}/validate-definitions?dry_run_id=）。 */
export function validateDefinitions(
  pipelineId: number,
  dryRunId: string,
  columnDefinitions: readonly PipelineColumnDefinition[],
): Promise<ValidateDefinitionsResult> {
  return request<ValidateDefinitionsResult>(`/pipelines/${pipelineId}/validate-definitions${toQuery({ dry_run_id: dryRunId })}`, {
    method: 'POST',
    body: JSON.stringify({ column_definitions: columnDefinitions }),
  })
}

/** 最近运行（GET /pipelines/{id}/runs?limit=），缺省 50 条，按创建时间倒序；流水线不存在时为空数组。 */
export function listPipelineRuns(pipelineId: number, limit?: number): Promise<PipelineRun[]> {
  return request<PipelineRun[]>(`/pipelines/${pipelineId}/runs${toQuery({ limit })}`)
}

/** 单次运行（GET /pipelines/runs/{run_id}），含 error_log。 */
export function getPipelineRun(runId: number): Promise<PipelineRun> {
  return request<PipelineRun>(`/pipelines/runs/${runId}`)
}

/** 执行编辑器里的脚本（POST /pipelines/{id}/script/execute {script}），不落库；可用 signal 中止。 */
export function executeScript(pipelineId: number, script: string, signal?: AbortSignal): Promise<ScriptExecutionResult> {
  return request<ScriptExecutionResult>(`/pipelines/${pipelineId}/script/execute`, {
    method: 'POST',
    body: JSON.stringify({ script }),
    signal,
  })
}

/** 取消本人在途的执行（POST /pipelines/{id}/script/cancel）。 */
export function cancelScript(pipelineId: number): Promise<ScriptCancelResult> {
  return request<ScriptCancelResult>(`/pipelines/${pipelineId}/script/cancel`, { method: 'POST' })
}

/** 保存脚本（PUT /pipelines/{id}/script {script}）：服务端重新执行并复验输出格式，通过才写入并冻结一版。 */
export function saveScript(pipelineId: number, script: string): Promise<ScriptSaveResult> {
  return request<ScriptSaveResult>(`/pipelines/${pipelineId}/script`, { method: 'PUT', body: JSON.stringify({ script }) })
}

/** 脚本历史版本（GET /pipelines/{id}/script/versions），新版本在前。 */
export function listScriptVersions(pipelineId: number): Promise<ScriptVersionList> {
  return request<ScriptVersionList>(`/pipelines/${pipelineId}/script/versions`)
}

/** n8n 配置与探活（GET /steward/status）：新建弹窗据此决定 n8n 卡是否可选，列表「编排」据此推导 n8n 编辑器地址。 */
export function getStewardStatus(): Promise<StewardStatus> {
  return request<StewardStatus>('/steward/status')
}

/**
 * 新建 n8n 流水线（POST /steward/pipelines/bootstrap {name, description}）：在 n8n 建「Webhook → 输出」骨架工作流（不激活），
 * 同时生成平台流水线草稿，record.pipelineId 是它的 ID。n8n 未配置 400，n8n 报错 502。
 */
export function bootstrapN8nPipeline(payload: StewardBootstrapPayload): Promise<StewardBootstrapResult> {
  return request<StewardBootstrapResult>('/steward/pipelines/bootstrap', { method: 'POST', body: JSON.stringify(payload) })
}
