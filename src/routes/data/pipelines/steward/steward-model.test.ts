import { describe, expect, it } from 'vitest'
import { ApiError } from '@/http/index'
import type { Pipeline, StewardArtifact, StewardPipeline, StewardStatus } from '@/interfaces/data-integration/model'
import {
  CHAT_WIDTH_DEFAULT,
  SUGGESTED_PROMPTS,
  artifactSourceLabel,
  badgeCount,
  buildStewardTimeline,
  buildStewardTreeRows,
  chatWidthFromPointer,
  clampChatWidth,
  composerPlaceholder,
  errorText,
  filterStewardTargets,
  formatSessionTime,
  isOrchestrable,
  messageAnchorId,
  nodeCountText,
  orchestrablePipelines,
  previewCells,
  previewCellView,
  previewFootnote,
  previewHasRows,
  previewMetaText,
  queryRecordId,
  runningStepText,
  sessionTitle,
  stewardDirectoryPaths,
  stewardN8nReady,
  stewardN8nUrl,
  stewardN8nWarning,
  targetButtonText,
  targetCountText,
  targetEmptyText,
  toStewardPipeline,
  toolMeta,
  userMessages,
  type StewardChatMessage,
} from './steward-model'

function message(id: string, role: 'user' | 'assistant', createdAt?: string, content = id): StewardChatMessage {
  return { id, role, content, steps: [], createdAt }
}

function artifact(id: string, overrides: Partial<StewardArtifact> = {}): StewardArtifact {
  return {
    id,
    filename: `${id}.csv`,
    source: 'upload',
    mimeType: 'text/csv',
    size: 10,
    sha256: '',
    extractedChars: 0,
    urls: [],
    createdAt: '2026-01-01T00:00:05Z',
    ...overrides,
  }
}

function pipeline(id: number, overrides: Partial<Pipeline> = {}): Pipeline {
  return {
    id,
    name: `流水线${id}`,
    description: `描述${id}`,
    status: 'draft',
    enabled: false,
    engine: 'n8n',
    definition: { engine: 'n8n', n8n: { workflow_id: `wf-${id}` } },
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function record(id: string, overrides: Partial<StewardPipeline> = {}): StewardPipeline {
  return {
    id,
    name: `名称${id}`,
    description: '',
    n8nWorkflowId: `wf-${id}`,
    status: 'draft',
    pipelineId: Number(id),
    pipelineStatus: 'draft',
    conversationId: null,
    summary: null,
    createdAt: null,
    updatedAt: null,
    active: false,
    ...overrides,
  }
}

const fileRef = (id: string) => ({ $type: 'file_ref', id, name: `${id}.pdf`, size: 1, download_url: `/api/file-assets/${id}` })

describe('时间线', () => {
  it('消息、上传文件、上传中附件按时间合并；只有 source 为 upload 的文件进时间线', () => {
    const items = buildStewardTimeline(
      [message('m1', 'user', '2026-01-01T00:00:00Z'), message('m2', 'assistant', '2026-01-01T00:00:10Z')],
      [artifact('f1'), artifact('f2', { source: 'download' })],
      [{ uid: 'u1', name: 'a.csv', ts: Date.parse('2026-01-01T00:00:20Z') }],
    )
    expect(items.map((item) => item.key)).toEqual(['m1', 'file-f1', 'm2', 'u1'])
    expect(items.map((item) => item.kind)).toEqual(['message', 'file', 'message', 'upload'])
  })

  it('消息缺时间或解析不了时排在上一条消息之后 1ms', () => {
    const items = buildStewardTimeline(
      [message('m1', 'user', '2026-01-01T00:00:00Z'), message('m2', 'assistant'), message('m3', 'user', 'bad')],
      [],
      [],
    )
    const base = Date.parse('2026-01-01T00:00:00Z')
    expect(items.map((item) => item.ts)).toEqual([base, base + 1, base + 2])
  })

  it('上传文件的时间解析不了按 0 排在最前', () => {
    const items = buildStewardTimeline([message('m1', 'user', '2026-01-01T00:00:00Z')], [artifact('f1', { createdAt: '' })], [])
    expect(items[0]?.key).toBe('file-f1')
  })

  it('我发送的消息只取用户消息，锚点 id 带前缀', () => {
    const messages = [message('a', 'user'), message('b', 'assistant'), message('c', 'user')]
    expect(userMessages(messages).map((item) => item.id)).toEqual(['a', 'c'])
    expect(messageAnchorId('a')).toBe('steward-msg-a')
  })

  it('空态推荐问题照参考', () => {
    expect(SUGGESTED_PROMPTS).toEqual(['帮我执行指定n8n流水线并展示结果', '新建一条n8n流水线并进行托管'])
  })
})

describe('错误文案', () => {
  it('优先取 detail，其次接口或异常的 message，都没有时给兜底', () => {
    expect(errorText({ detail: '后端说明' }, '兜底')).toBe('后端说明')
    expect(errorText(new ApiError('接口报错', 'bad_request', 400), '兜底')).toBe('接口报错')
    expect(errorText(new ApiError('  ', 'bad_request', 400), '兜底')).toBe('兜底')
    expect(errorText(new Error('异常'), '兜底')).toBe('异常')
    expect(errorText({ message: '对象 message' }, '兜底')).toBe('对象 message')
    expect(errorText({ detail: '  ', message: '' }, '兜底')).toBe('兜底')
    expect(errorText('字符串', '兜底')).toBe('兜底')
    expect(errorText(null, '兜底')).toBe('兜底')
  })
})

describe('工具步骤与输出样例', () => {
  it('认识的工具给中文名与图标，不认识的显示原名、闪电图标', () => {
    expect(toolMeta('create_pipeline')).toEqual({ label: '新建流水线', icon: 'i-lucide-plus' })
    expect(toolMeta('web_search').label).toBe('联网检索')
    expect(toolMeta('mystery')).toEqual({ label: 'mystery', icon: 'i-lucide-zap' })
  })

  it('运行中提示按是否已有步骤区分', () => {
    expect(runningStepText(0)).toBe('正在识别你的意图并选择最合适的处理路径…')
    expect(runningStepText(2)).toBe('正在综合工具结果继续…')
  })

  it('表头统计：有节点带节点名，总列数为 0 时不带列', () => {
    expect(previewMetaText({ node: 'HTTP', shownRows: 5, totalRows: 20, columns: ['a', 'b'], totalColumns: 6 })).toBe('HTTP · 5/20 行 · 2/6 列')
    expect(previewMetaText({ shownRows: 0, totalRows: 0, columns: [], totalColumns: 0 })).toBe('0/0 行')
  })

  it('底部说明：截断与缺失字段可组合，都没有时为空串', () => {
    expect(previewFootnote({ truncated: true, omittedColumns: 3, missingColumns: [] })).toBe('当前仅展示部分结果，另有 3 个字段未展开。')
    expect(previewFootnote({ truncated: true, omittedColumns: 0, missingColumns: ['x', 'y'] })).toBe('当前仅展示部分结果。 本次输出中未找到：x、y。')
    expect(previewFootnote({ truncated: false, omittedColumns: 0, missingColumns: [] })).toBe('')
  })

  it('有行也有列才画表格', () => {
    expect(previewHasRows({ rows: [{ a: 1 }], columns: ['a'] })).toBe(true)
    expect(previewHasRows({ rows: [], columns: ['a'] })).toBe(false)
    expect(previewHasRows({ rows: [{ a: 1 }], columns: [] })).toBe(false)
  })

  it('单元格：空值为空，布尔为是 / 否，对象转 JSON，其余转字符串', () => {
    expect(previewCellView(null)).toEqual({ kind: 'empty' })
    expect(previewCellView(undefined)).toEqual({ kind: 'empty' })
    expect(previewCellView('')).toEqual({ kind: 'empty' })
    expect(previewCellView(false)).toEqual({ kind: 'boolean', value: false })
    expect(previewCellView({ a: 1 })).toEqual({ kind: 'text', text: '{"a":1}' })
    expect(previewCellView(0)).toEqual({ kind: 'text', text: '0' })
  })

  it('含文件引用时渲染附件卡，最多 6 个，其余计数', () => {
    const refs = Array.from({ length: 8 }, (_, index) => fileRef(`f${index}`))
    const view = previewCellView(refs)
    expect(view.kind).toBe('files')
    if (view.kind !== 'files') return
    expect(view.files).toHaveLength(6)
    expect(view.more).toBe(2)
    expect(previewCellView({ file: fileRef('one') })).toMatchObject({ kind: 'files', more: 0 })
  })

  it('整表单元格按行按列算好', () => {
    const cells = previewCells({ columns: ['a', 'b'], rows: [{ a: 1, b: null }, { a: true }] })
    expect(cells).toEqual([
      [{ kind: 'text', text: '1' }, { kind: 'empty' }],
      [{ kind: 'boolean', value: true }, { kind: 'empty' }],
    ])
  })
})

describe('可编排流水线', () => {
  it('n8n、未发布、未归档、未启用、有工作流 ID 才算可编排', () => {
    expect(isOrchestrable(pipeline(1))).toBe(true)
    expect(isOrchestrable(pipeline(2, { engine: 'python', definition: { engine: 'python' } }))).toBe(false)
    expect(isOrchestrable(pipeline(3, { status: 'published' }))).toBe(false)
    expect(isOrchestrable(pipeline(4, { status: 'archived' }))).toBe(false)
    expect(isOrchestrable(pipeline(5, { enabled: true }))).toBe(false)
    // enabled 缺省按已启用处理（与列表页一致）
    expect(isOrchestrable(pipeline(6, { enabled: undefined }))).toBe(false)
    expect(isOrchestrable(pipeline(7, { definition: { engine: 'n8n', n8n: {} } }))).toBe(false)
    expect(isOrchestrable(pipeline(8, { definition: { engine: 'n8n', n8n: { workflow_id: '  ' } } }))).toBe(false)
  })

  it('映射成面板行：ID 转字符串，工作流摘要与会话为空', () => {
    expect(toStewardPipeline(pipeline(9, { description: undefined, updated_at: null }))).toEqual({
      id: '9',
      name: '流水线9',
      description: '',
      n8nWorkflowId: 'wf-9',
      status: 'draft',
      pipelineId: 9,
      pipelineStatus: 'draft',
      conversationId: null,
      summary: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: null,
      active: false,
    })
  })

  it('筛选后按更新时间倒序，没有更新时间的排最后', () => {
    const result = orchestrablePipelines([
      pipeline(1, { updated_at: '2026-01-02T00:00:00Z' }),
      pipeline(2, { updated_at: null }),
      pipeline(3, { updated_at: '2026-01-05T00:00:00Z' }),
      pipeline(4, { status: 'published' }),
    ])
    expect(result.map((item) => item.id)).toEqual(['3', '1', '2'])
  })

  it('操作目标搜索名称、描述、ID，不分大小写；空关键字原样返回', () => {
    const records = [record('12', { name: 'Orders 同步' }), record('34', { description: '客户 CRM' }), record('56')]
    expect(filterStewardTargets(records, '  ').map((item) => item.id)).toEqual(['12', '34', '56'])
    expect(filterStewardTargets(records, 'orders').map((item) => item.id)).toEqual(['12'])
    expect(filterStewardTargets(records, 'crm').map((item) => item.id)).toEqual(['34'])
    expect(filterStewardTargets(records, '56').map((item) => item.id)).toEqual(['56'])
  })

  it('节点数只有工作流摘要才显示', () => {
    expect(nodeCountText(record('1'))).toBe('')
    expect(nodeCountText(record('1', { summary: { node_count: 3, nodes: [], connections: 2, has_trigger: true, webhook_path: null } }))).toBe('3 个节点')
  })

  it('操作目标按钮文字与计数', () => {
    const records = [record('1'), record('2')]
    expect(targetButtonText(null, true)).toBe('正在加载可编排流水线…')
    expect(targetButtonText(null, false)).toBe('选择一条可编排流水线（可选）')
    expect(targetButtonText(records[0]!, false)).toBe('名称1')
    expect(targetCountText(records, null, true)).toBe('')
    expect(targetCountText(records, null, false)).toBe('2 条')
    expect(targetCountText(records, records[0]!, false)).toBe('')
    expect(targetEmptyText(0)).toBe('当前没有可编排流水线，可先让数据管家新建一条。')
    expect(targetEmptyText(3)).toBe('没有匹配的可编排流水线。')
  })

  it('输入框占位：n8n 不可用提示先配置，选了目标带名称', () => {
    expect(composerPlaceholder(false, '订单')).toBe('请先完成 n8n 配置')
    expect(composerPlaceholder(true, '订单')).toBe('告诉数据管家要如何操作「订单」…（Enter 发送，Shift+Enter 换行）')
    expect(composerPlaceholder(true, null)).toBe('描述数据源或流水线需求…（Enter 发送，Shift+Enter 换行）')
  })

  it('n8n 编辑器地址：api_url 去掉 /api 之后的部分；缺地址或工作流 ID 为空串', () => {
    expect(stewardN8nUrl({ n8nWorkflowId: 'abc' }, 'http://n8n.local:5678/api/v1/')).toBe('http://n8n.local:5678/workflow/abc')
    expect(stewardN8nUrl({ n8nWorkflowId: 'a/b' }, 'http://n8n.local/api/v1')).toBe('http://n8n.local/workflow/a%2Fb')
    expect(stewardN8nUrl({ n8nWorkflowId: '' }, 'http://n8n.local/api/v1')).toBe('')
    expect(stewardN8nUrl({ n8nWorkflowId: 'abc' }, '')).toBe('')
  })

  it('?record= 取第一个非空值', () => {
    expect(queryRecordId('12')).toBe('12')
    expect(queryRecordId([' 7 ', '8'])).toBe('7')
    expect(queryRecordId('')).toBeNull()
    expect(queryRecordId(undefined)).toBeNull()
    expect(queryRecordId(null)).toBeNull()
  })
})

describe('n8n 状态提示条', () => {
  const status = (n8n: Partial<StewardStatus['n8n']>): StewardStatus => ({
    n8n: { configured: true, enabled: true, api_url: 'http://n8n/api/v1', reachable: true, ...n8n },
    python: { configured: true },
    llmReady: false,
    pipelineCounts: {},
  })

  it('按未配置 → 停用 → 不可达的顺序给页面口径的文案，可用或未读到时为空串', () => {
    expect(stewardN8nWarning(null)).toBe('')
    expect(stewardN8nWarning(status({}))).toBe('')
    expect(stewardN8nWarning(status({ configured: false, enabled: false }))).toBe('启动配置缺少 n8n 地址或 API Key：请通过配置中心补齐 N8N_* 并重启平台。')
    expect(stewardN8nWarning(status({ enabled: false }))).toBe('当前测试环境注入的 n8n 集成处于停用状态。')
    expect(stewardN8nWarning(status({ reachable: false, error: 'HTTP 502' }))).toBe('n8n 无法连接：HTTP 502')
    expect(stewardN8nWarning(status({ reachable: false }))).toBe('n8n 无法连接：请检查服务是否在线')
  })

  it('n8n 可用 = 读到状态且已配置、启用、探活没有明确失败；llmReady 不参与', () => {
    expect(stewardN8nReady(null)).toBe(false)
    expect(stewardN8nReady(status({}))).toBe(true)
    expect(stewardN8nReady(status({ reachable: undefined }))).toBe(true)
    expect(stewardN8nReady(status({ reachable: false }))).toBe(false)
  })
})

describe('分隔条', () => {
  it('对话区宽度限制在 30～78，非法值回到默认 58', () => {
    expect(clampChatWidth(10)).toBe(30)
    expect(clampChatWidth(90)).toBe(78)
    expect(clampChatWidth(50.5)).toBe(50.5)
    expect(clampChatWidth(Number.NaN)).toBe(CHAT_WIDTH_DEFAULT)
  })

  it('指针位置换算成百分比；容器宽度为 0 时保持原值', () => {
    expect(chatWidthFromPointer(600, 100, 1000, 58)).toBe(50)
    expect(chatWidthFromPointer(150, 100, 1000, 58)).toBe(30)
    expect(chatWidthFromPointer(1100, 100, 1000, 58)).toBe(78)
    expect(chatWidthFromPointer(600, 100, 0, 62)).toBe(62)
  })
})

describe('会话记录与会话文件', () => {
  it('会话时间解析不了为「时间未知」，标题为空为「未命名会话」', () => {
    expect(formatSessionTime('')).toBe('时间未知')
    expect(formatSessionTime('not-a-date')).toBe('时间未知')
    expect(formatSessionTime('2026-03-04T05:06:00')).toBe('2026-03-04 05:06')
    expect(sessionTitle('  ')).toBe('未命名会话')
    expect(sessionTitle('采集')).toBe('采集')
  })

  it('文件角标超过 99 显示 99+', () => {
    expect(badgeCount(5)).toBe('5')
    expect(badgeCount(99)).toBe('99')
    expect(badgeCount(100)).toBe('99+')
  })

  it('目录路径收集到每一级', () => {
    const files = [artifact('1', { relativePath: 'a/b/c.txt' }), artifact('2', { relativePath: 'a/d.txt' }), artifact('3', { filename: 'root.txt' })]
    expect([...stewardDirectoryPaths(files)].sort()).toEqual(['a', 'a/b'])
  })

  it('文件树：目录在前、文件在后，同级按名称；折叠的目录不展开', () => {
    const files = [
      artifact('1', { filename: 'z.txt' }),
      artifact('2', { filename: 'c.txt', relativePath: 'docs/c.txt' }),
      artifact('3', { filename: 'b.txt', relativePath: 'docs/sub/b.txt' }),
      artifact('4', { filename: 'a.txt' }),
    ]
    const expanded = buildStewardTreeRows(files, new Set())
    expect(expanded.map((row) => (row.type === 'directory' ? `D:${row.path}:${row.depth}:${row.childCount}` : `F:${row.name}:${row.depth}`))).toEqual([
      'D:docs:0:2',
      'D:docs/sub:1:1',
      'F:b.txt:2',
      'F:c.txt:1',
      'F:a.txt:0',
      'F:z.txt:0',
    ])
    const collapsed = buildStewardTreeRows(files, new Set(['docs']))
    expect(collapsed.map((row) => row.key)).toEqual(['dir-docs', '4', '1'])
  })

  it('文件来源中文名', () => {
    expect(artifactSourceLabel('download')).toBe('网页下载')
    expect(artifactSourceLabel('generated')).toBe('管家创建')
    expect(artifactSourceLabel('edited')).toBe('管家编辑')
    expect(artifactSourceLabel('upload')).toBe('用户上传')
    expect(artifactSourceLabel('other')).toBe('用户上传')
  })
})
