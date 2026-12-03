// 数据管家页的纯逻辑：时间线构建、可编排流水线的筛选与映射、工具步骤与输出样例的展示文案、
// 输入框占位与目标选择、会话文件树、分隔条百分比、n8n 状态提示、地址参数。页面与各子组件共用。

import type { LocationQueryValue } from 'vue-router'
import { ApiError } from '@/http/index'
import type {
  Pipeline,
  PipelineFileRef,
  StewardArtifact,
  StewardN8nStatus,
  StewardPipeline,
  StewardStatus,
  StewardStep,
  StewardTablePreview,
} from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { fileRefsIn } from '../file-asset-model'
import { isN8nReady, isPipelineEnabled, isPublished, n8nWebUrl, n8nWorkflowId, pipelineEngine } from '../pipeline-model'

/** 对话后端尚未提供：页面顶部提示条与置灰按钮的悬停提示。 */
export const STEWARD_SERVICE_PENDING_TEXT = '数据管家对话服务尚未接入：发送消息、会话记录、会话文件与实时浏览器暂不可用。'
export const STEWARD_SERVICE_PENDING_TIP = '数据管家对话服务尚未接入'

/** 右侧面板在标签页可见时每 10 秒静默刷新（照参考）。 */
export const RECORDS_POLL_MS = 10_000

// ============================================================
// 消息与时间线
// ============================================================

export interface StewardChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  steps: StewardStep[]
  targetName?: string
  loading?: boolean
  error?: string
  createdAt?: string
}

/** 正在上传、还没有服务端记录的附件。 */
export interface StewardPendingUpload {
  uid: string
  name: string
  ts: number
}

export type StewardTimelineItem =
  | { key: string; ts: number; kind: 'message'; message: StewardChatMessage }
  | { key: string; ts: number; kind: 'file'; file: StewardArtifact }
  | { key: string; ts: number; kind: 'upload'; upload: StewardPendingUpload }

/**
 * 消息、用户上传的会话文件、上传中的附件按时间合成一条时间线（照参考）：
 * 消息缺时间或解析不了时排在上一条消息之后 1ms；只有 source 为 upload 的文件进时间线。
 */
export function buildStewardTimeline(
  messages: readonly StewardChatMessage[],
  files: readonly StewardArtifact[],
  uploads: readonly StewardPendingUpload[],
): StewardTimelineItem[] {
  const items: StewardTimelineItem[] = []
  let lastTimestamp = 0
  messages.forEach((message) => {
    let timestamp = message.createdAt ? Date.parse(message.createdAt) : Number.NaN
    if (Number.isNaN(timestamp)) timestamp = lastTimestamp + 1
    lastTimestamp = timestamp
    items.push({ key: message.id, ts: timestamp, kind: 'message', message })
  })
  files
    .filter((file) => file.source === 'upload')
    .forEach((file) => items.push({ key: `file-${file.id}`, ts: Date.parse(file.createdAt) || 0, kind: 'file', file }))
  uploads.forEach((upload) => items.push({ key: upload.uid, ts: upload.ts, kind: 'upload', upload }))
  return items.sort((left, right) => left.ts - right.ts)
}

/** 「我发送的消息」：只取用户消息，保持原顺序。 */
export function userMessages(messages: readonly StewardChatMessage[]): StewardChatMessage[] {
  return messages.filter((message) => message.role === 'user')
}

/** 用户消息气泡的 DOM id，「我发送的消息」据此跳转。 */
export function messageAnchorId(messageId: string): string {
  return `steward-msg-${messageId}`
}

/** 空态里的推荐问题（照参考）。 */
export const SUGGESTED_PROMPTS: readonly string[] = [
  '帮我执行指定n8n流水线并展示结果',
  '新建一条n8n流水线并进行托管',
]

/**
 * 接口错误文案：对象带字符串 detail 时取 detail（参考的 FastAPI 错误体），
 * 其次取接口或异常的 message，都没有时给兜底文案。
 */
export function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const value = error as { detail?: unknown; message?: unknown }
    if (typeof value.detail === 'string' && value.detail.trim()) return value.detail
    if (error instanceof ApiError) return error.message.trim() || fallback
    if (typeof value.message === 'string' && value.message.trim()) return value.message
  }
  return fallback
}

// ============================================================
// 工具步骤与输出样例
// ============================================================

export interface ToolMeta {
  label: string
  icon: string
}

/** 工具名 → 中文名与图标（照参考）；不认识的工具显示原名、闪电图标。 */
export const TOOL_META: Readonly<Record<string, ToolMeta>> = {
  steward_overview: { label: '查看全景', icon: 'i-lucide-eye' },
  list_pipelines: { label: '列出流水线', icon: 'i-lucide-git-branch' },
  get_workflow: { label: '读取工作流', icon: 'i-lucide-search' },
  create_pipeline: { label: '新建流水线', icon: 'i-lucide-plus' },
  update_workflow: { label: '编排工作流', icon: 'i-lucide-workflow' },
  check_workflow: { label: '体检', icon: 'i-lucide-clipboard-check' },
  execute_pipeline: { label: '执行流水线', icon: 'i-lucide-zap' },
  inspect_runs: { label: '诊断执行', icon: 'i-lucide-activity' },
  check_credentials: { label: '凭据检查', icon: 'i-lucide-key-round' },
  list_node_types: { label: '查节点目录', icon: 'i-lucide-zap' },
  describe_node: { label: '查节点详情', icon: 'i-lucide-book-open' },
  n8n_reference: { label: '查编排参考', icon: 'i-lucide-library' },
  web_search: { label: '联网检索', icon: 'i-lucide-earth' },
  probe_url: { label: '探测数据源', icon: 'i-lucide-globe' },
  list_session_files: { label: '查看会话文件', icon: 'i-lucide-folder-open' },
  read_session_file: { label: '读取文件', icon: 'i-lucide-file-text' },
  create_session_file: { label: '创建文件', icon: 'i-lucide-file-text' },
  edit_session_file: { label: '编辑文件', icon: 'i-lucide-pencil' },
  delete_session_file: { label: '删除文件', icon: 'i-lucide-trash-2' },
  browser_open: { label: '打开会话浏览器', icon: 'i-lucide-monitor' },
  browser_state: { label: '读取页面', icon: 'i-lucide-eye' },
  browser_navigate: { label: '浏览器跳转', icon: 'i-lucide-globe' },
  browser_click_text: { label: '点击页面', icon: 'i-lucide-mouse-pointer-2' },
  browser_click_element: { label: '点击页面元素', icon: 'i-lucide-mouse-pointer-2' },
  browser_page_resources: { label: '查找页面资源', icon: 'i-lucide-search' },
  browser_save_resource: { label: '保存页面资源', icon: 'i-lucide-download' },
  browser_type: { label: '填写页面', icon: 'i-lucide-pencil' },
  browser_network_requests: { label: '分析页面接口', icon: 'i-lucide-activity' },
  download_captured_file: { label: '下载到会话', icon: 'i-lucide-download' },
  register_proxy_interface: { label: '登记代理接口', icon: 'i-lucide-zap' },
}

export function toolMeta(tool: string): ToolMeta {
  return TOOL_META[tool] ?? { label: tool, icon: 'i-lucide-zap' }
}

/** 步骤区运行中的提示：还没有步骤时是识别意图，否则是综合结果。 */
export function runningStepText(stepCount: number): string {
  return stepCount === 0 ? '正在识别你的意图并选择最合适的处理路径…' : '正在综合工具结果继续…'
}

/** 输出样例表头的统计：「{节点} · 展示/总 行 · 列/总列 列」，总列数为 0 时不带列。 */
export function previewMetaText(preview: Pick<StewardTablePreview, 'node' | 'shownRows' | 'totalRows' | 'columns' | 'totalColumns'>): string {
  const node = preview.node ? `${preview.node} · ` : ''
  const columns = preview.totalColumns > 0 ? ` · ${preview.columns.length}/${preview.totalColumns} 列` : ''
  return `${node}${preview.shownRows}/${preview.totalRows} 行${columns}`
}

/** 输出样例底部说明：截断与缺失字段；都没有时为空串。 */
export function previewFootnote(preview: Pick<StewardTablePreview, 'truncated' | 'omittedColumns' | 'missingColumns'>): string {
  const truncated = preview.truncated
    ? `当前仅展示部分结果${preview.omittedColumns > 0 ? `，另有 ${preview.omittedColumns} 个字段未展开` : ''}。`
    : ''
  const missing = preview.missingColumns.length > 0 ? ` 本次输出中未找到：${preview.missingColumns.join('、')}。` : ''
  return `${truncated}${missing}`
}

/** 有行也有列才画表格。 */
export function previewHasRows(preview: Pick<StewardTablePreview, 'rows' | 'columns'>): boolean {
  return preview.rows.length > 0 && preview.columns.length > 0
}

/** 输出样例单元格一格最多渲染的附件卡（照参考）。 */
export const PREVIEW_FILE_REF_LIMIT = 6

export type PreviewCellView =
  | { kind: 'empty' }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'text'; text: string }
  | { kind: 'files'; files: PipelineFileRef[]; more: number }

/**
 * 输出样例单元格的展示：含文件引用时渲染附件卡（最多 6 个，其余计数）；
 * 否则 null / undefined / 空串为「空」，布尔为是 / 否，对象转 JSON。
 */
export function previewCellView(value: unknown): PreviewCellView {
  const files = fileRefsIn(value)
  if (files.length > 0) {
    return { kind: 'files', files: files.slice(0, PREVIEW_FILE_REF_LIMIT), more: Math.max(0, files.length - PREVIEW_FILE_REF_LIMIT) }
  }
  if (value === null || value === undefined || value === '') return { kind: 'empty' }
  if (typeof value === 'boolean') return { kind: 'boolean', value }
  if (typeof value === 'object') {
    try {
      return { kind: 'text', text: JSON.stringify(value) }
    } catch {
      return { kind: 'text', text: String(value) }
    }
  }
  return { kind: 'text', text: String(value) }
}

/** 整张输出样例表的单元格视图，按行、按列，渲染时一次算好。 */
export function previewCells(preview: Pick<StewardTablePreview, 'rows' | 'columns'>): PreviewCellView[][] {
  return preview.rows.map((row) => preview.columns.map((column) => previewCellView(row?.[column])))
}

// ============================================================
// 可编排流水线（右侧面板与操作目标）
// ============================================================

/**
 * 可编排 = n8n 引擎、未发布（不是 published / archived）、未启用、有 n8n 工作流 ID。
 * 参考 /steward/pipelines 只返回未发布且 n8n 未激活的受管流水线，这里用平台流水线的启用状态代替 n8n 激活状态。
 */
export function isOrchestrable(pipeline: Pipeline): boolean {
  return pipelineEngine(pipeline) === 'n8n'
    && !isPublished(pipeline)
    && pipeline.status !== 'archived'
    && !isPipelineEnabled(pipeline)
    && n8nWorkflowId(pipeline) !== ''
}

/** 平台流水线 → 面板行。工作流摘要、会话归属只有 /steward/pipelines 才有，这里为空。 */
export function toStewardPipeline(pipeline: Pipeline): StewardPipeline {
  return {
    id: String(pipeline.id),
    name: pipeline.name,
    description: pipeline.description ?? '',
    n8nWorkflowId: n8nWorkflowId(pipeline),
    status: pipeline.status === 'archived' ? 'archived' : 'draft',
    pipelineId: pipeline.id,
    pipelineStatus: isPublished(pipeline) ? 'published' : 'draft',
    conversationId: null,
    summary: null,
    createdAt: pipeline.created_at ?? null,
    updatedAt: pipeline.updated_at ?? null,
    active: isPipelineEnabled(pipeline),
  }
}

function timeValue(iso: string | null): number {
  const value = iso ? Date.parse(iso) : Number.NaN
  return Number.isNaN(value) ? Number.NEGATIVE_INFINITY : value
}

/** 筛出可编排的流水线并映射，按更新时间倒序（照参考；没有更新时间的排最后）。 */
export function orchestrablePipelines(pipelines: readonly Pipeline[]): StewardPipeline[] {
  return pipelines
    .filter(isOrchestrable)
    .map(toStewardPipeline)
    .sort((left, right) => timeValue(right.updatedAt) - timeValue(left.updatedAt))
}

/** 操作目标搜索：名称、描述、ID 包含关键字（不分大小写）；关键字为空时原样返回。 */
export function filterStewardTargets(records: readonly StewardPipeline[], search: string): StewardPipeline[] {
  const keyword = search.trim().toLowerCase()
  if (!keyword) return [...records]
  return records.filter((record) => (
    record.name.toLowerCase().includes(keyword)
    || record.description.toLowerCase().includes(keyword)
    || record.id.toLowerCase().includes(keyword)
  ))
}

/** 节点数只有工作流摘要里有，没有摘要时为空串（不显示）。 */
export function nodeCountText(record: Pick<StewardPipeline, 'summary'>): string {
  return record.summary ? `${record.summary.node_count} 个节点` : ''
}

/** 操作目标按钮上的文字。 */
export function targetButtonText(selected: Pick<StewardPipeline, 'name'> | null, loading: boolean): string {
  if (selected) return selected.name
  return loading ? '正在加载可编排流水线…' : '选择一条可编排流水线（可选）'
}

/** 操作目标按钮右侧的计数：选中时是节点数（没有摘要不显示），否则是条数；加载中不显示。 */
export function targetCountText(records: readonly StewardPipeline[], selected: StewardPipeline | null, loading: boolean): string {
  if (loading) return ''
  return selected ? nodeCountText(selected) : `${records.length} 条`
}

/** 操作目标下拉的空态。 */
export function targetEmptyText(total: number): string {
  return total === 0 ? '当前没有可编排流水线，可先让数据管家新建一条。' : '没有匹配的可编排流水线。'
}

/** 输入框占位（照参考）：n8n 不可用时提示先配置。 */
export function composerPlaceholder(n8nReady: boolean, targetName: string | null | undefined): string {
  if (!n8nReady) return '请先完成 n8n 配置'
  return targetName
    ? `告诉数据管家要如何操作「${targetName}」…（Enter 发送，Shift+Enter 换行）`
    : '描述数据源或流水线需求…（Enter 发送，Shift+Enter 换行）'
}

/** 面板「访问」打开的 n8n 编辑器地址；缺 n8n 地址或工作流 ID 时为空串（不显示按钮，照参考）。 */
export function stewardN8nUrl(record: Pick<StewardPipeline, 'n8nWorkflowId'>, apiUrl: string | null | undefined): string {
  const webUrl = n8nWebUrl(apiUrl)
  if (!webUrl || !record.n8nWorkflowId) return ''
  return `${webUrl}/workflow/${encodeURIComponent(record.n8nWorkflowId)}`
}

/** ?record= 的流水线 ID；缺省或空串为 null。 */
export function queryRecordId(raw: LocationQueryValue | LocationQueryValue[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  const text = typeof value === 'string' ? value.trim() : ''
  return text || null
}

// ============================================================
// n8n 状态提示条（页面口径，照参考数据管家页，与新建弹窗的文案不同）
// ============================================================

export function stewardN8nReady(status: StewardStatus | null): boolean {
  return Boolean(status) && isN8nReady(status?.n8n ?? null)
}

/** n8n 不可用的提示；状态未读到或 n8n 可用时为空串。 */
export function stewardN8nWarning(status: Pick<StewardStatus, 'n8n'> | null): string {
  if (!status) return ''
  const n8n: StewardN8nStatus = status.n8n
  if (isN8nReady(n8n)) return ''
  if (!n8n.configured) return '启动配置缺少 n8n 地址或 API Key：请通过配置中心补齐 N8N_* 并重启平台。'
  if (!n8n.enabled) return '当前测试环境注入的 n8n 集成处于停用状态。'
  return `n8n 无法连接：${n8n.error || '请检查服务是否在线'}`
}

// ============================================================
// 分隔条
// ============================================================

export const CHAT_WIDTH_MIN = 30
export const CHAT_WIDTH_MAX = 78
export const CHAT_WIDTH_DEFAULT = 58

/** 对话区宽度百分比限制在 30～78。 */
export function clampChatWidth(value: number): number {
  if (!Number.isFinite(value)) return CHAT_WIDTH_DEFAULT
  return Math.max(CHAT_WIDTH_MIN, Math.min(CHAT_WIDTH_MAX, value))
}

/** 拖动时指针位置换算成对话区宽度百分比；容器宽度为 0 时保持原值。 */
export function chatWidthFromPointer(clientX: number, containerLeft: number, containerWidth: number, current: number): number {
  if (containerWidth <= 0) return clampChatWidth(current)
  return clampChatWidth(((clientX - containerLeft) / containerWidth) * 100)
}

// ============================================================
// 会话记录与会话文件
// ============================================================

/** 会话记录的时间：YYYY-MM-DD HH:mm，解析不了时「时间未知」（照参考）。 */
export function formatSessionTime(iso: string | null | undefined): string {
  const text = formatDateTime(iso)
  return text === '—' ? '时间未知' : text
}

/** 会话标题去空白后为空时显示「未命名会话」。 */
export function sessionTitle(title: string): string {
  return title.trim() || '未命名会话'
}

/** 工具栏文件按钮的角标：超过 99 显示 99+。 */
export function badgeCount(count: number): string {
  return count > 99 ? '99+' : String(count)
}

export type StewardTreeRow =
  | { type: 'directory'; key: string; name: string; path: string; depth: number; childCount: number }
  | { type: 'file'; key: string; file: StewardArtifact; name: string; depth: number }

interface TreeDirectory {
  name: string
  path: string
  directories: Map<string, TreeDirectory>
  files: StewardArtifact[]
}

function pathParts(file: StewardArtifact): string[] {
  return (file.relativePath || file.filename).split('/').filter(Boolean)
}

/** 全部目录路径（a、a/b …），用来决定新出现的目录默认折叠。 */
export function stewardDirectoryPaths(files: readonly StewardArtifact[]): Set<string> {
  const paths = new Set<string>()
  files.forEach((file) => {
    const parts = pathParts(file)
    parts.slice(0, -1).forEach((_, index) => paths.add(parts.slice(0, index + 1).join('/')))
  })
  return paths
}

/** 文件树的可见行：目录在前、文件在后，同级按名称（中文排序）；折叠的目录不展开子项（照参考）。 */
export function buildStewardTreeRows(files: readonly StewardArtifact[], collapsed: ReadonlySet<string>): StewardTreeRow[] {
  const root: TreeDirectory = { name: '', path: '', directories: new Map(), files: [] }
  files.forEach((file) => {
    let cursor = root
    pathParts(file).slice(0, -1).forEach((part) => {
      const path = cursor.path ? `${cursor.path}/${part}` : part
      let next = cursor.directories.get(part)
      if (!next) {
        next = { name: part, path, directories: new Map(), files: [] }
        cursor.directories.set(part, next)
      }
      cursor = next
    })
    cursor.files.push(file)
  })

  const rows: StewardTreeRow[] = []
  const visit = (directory: TreeDirectory, depth: number) => {
    [...directory.directories.values()]
      .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
      .forEach((child) => {
        rows.push({ type: 'directory', key: `dir-${child.path}`, name: child.name, path: child.path, depth, childCount: child.directories.size + child.files.length })
        if (!collapsed.has(child.path)) visit(child, depth + 1)
      })
    ;[...directory.files]
      .sort((left, right) => left.filename.localeCompare(right.filename, 'zh-CN'))
      .forEach((file) => rows.push({ type: 'file', key: file.id, file, name: pathParts(file).pop() || file.filename, depth }))
  }
  visit(root, 0)
  return rows
}

/** 会话文件来源的中文名（照参考）。 */
export function artifactSourceLabel(source: string): string {
  switch (source) {
    case 'download': return '网页下载'
    case 'generated': return '管家创建'
    case 'edited': return '管家编辑'
    default: return '用户上传'
  }
}
