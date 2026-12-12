import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { SessionCompactResponse, SseHandlers } from '../interfaces/console/api'
import type { ContextUsageSnapshot, SessionMessageResponse, SseEvent } from '../interfaces/console/model'
import {
  cancelInteraction,
  cancelTurn,
  compactSession,
  getActiveTurn,
  getPendingInteraction,
  getSessionList,
  getSessionMessageList,
  getSessionPendingInputList,
  getSessionTasks,
  getSessionTurnList,
  respondInteraction,
  sendMessage,
  SseOpenError,
  subscribeTurn,
} from '../http/console'
import { ApiError } from '../http/index'
import { getSessionSubAgentRuns } from '../http/session-runtime'
import { useConsoleStore } from './console'

/**
 * 持久化执行重构后的发言与停止：按 frontend-contract 第 3～8 节的示例帧驱动 store。
 * 会话 101，回合 ID 用 a0、a1、b2 这类短值代替文档里的 UUID。
 */

vi.mock('../http/session-runtime', () => ({
  getSessionSubAgentRuns: vi.fn(),
  getSessionTeamMemberList: vi.fn(async () => []),
  getSessionTeamMessageList: vi.fn(async () => []),
  getSessionTeamActivationList: vi.fn(async () => []),
  subscribeTeamActivation: vi.fn(() => () => {}),
  subscribeTeamStream: vi.fn(() => () => {}),
}))

vi.mock('../http/console', async (importOriginal) => ({
  ...await importOriginal<typeof import('../http/console')>(),
  cancelInteraction: vi.fn(),
  cancelTurn: vi.fn(),
  compactSession: vi.fn(),
  getActiveTurn: vi.fn(),
  getPendingInteraction: vi.fn(),
  getSessionList: vi.fn(),
  getSessionMessageList: vi.fn(),
  getSessionPendingInputList: vi.fn(),
  getSessionTasks: vi.fn(),
  getSessionTurnList: vi.fn(),
  respondInteraction: vi.fn(),
  sendMessage: vi.fn(),
  subscribeTurn: vi.fn(),
}))

const created = '2026-11-19T08:00:00Z'
const session = {
  id: 101, title: '团队', status: 'running', user_id: 1, workspace_id: 1, agent_id: null,
  visibility: 'private', metadata: {}, created_at: created, updated_at: created, last_active_at: created,
}

function message(overrides: Partial<SessionMessageResponse>): SessionMessageResponse {
  return {
    id: 1, session_id: 101, turn_id: 'a1', role: 'user', content: '', token_estimate: 12, created_at: created, in_flight: false, input_ids: [], ...overrides,
  }
}

const startMessage = message({ id: 1, content: '北京天气怎么样', input_ids: [6], in_flight: true })

function lastSubscription(): SseHandlers {
  return vi.mocked(subscribeTurn).mock.calls.at(-1)![2]
}

function lastSend(): SseHandlers {
  return vi.mocked(sendMessage).mock.calls.at(-1)![1]
}

function textBlock(index: number, text: string): SseEvent[] {
  return [
    { type: 'block_start', session_id: 101, block: { index, block_type: 'text' } },
    { type: 'text_delta', session_id: 101, block: { index }, text },
    { type: 'block_stop', session_id: 101, block: { index } },
  ]
}

function emit(handlers: SseHandlers, frames: SseEvent[]) {
  for (const frame of frames) handlers.onEvent(frame)
}

/** 对话区按顺序摘要：user 气泡带排队标记，回复只取正文。 */
function timeline(store: ReturnType<typeof useConsoleStore>): string[] {
  return store.state.messages.flatMap((item) => {
    if (item.role === 'user') return [`${item.queued ? '排队:' : '用户:'}${item.text}`]
    const texts = (item.blocks ?? []).flatMap((block) => {
      if (block.kind === 'answer') return [block.text]
      if (block.kind === 'attention') return ['[需要人工处理]']
      if (block.kind === 'interaction') return [`[交互:${block.status}]`]
      return []
    })
    return texts.length ? [`回复:${texts.join('|')}`] : []
  })
}

/** 打开会话 101 并跟上 active-turn 给出的回合。 */
async function openSession(active: { turn_id: string; status: string; executing: boolean } | null) {
  vi.mocked(getActiveTurn).mockResolvedValue(
    active ? { ...active, last_event_offset: 0 } : null,
  )
  const store = useConsoleStore()
  expect(await store.reloadConsole()).toBe(true)
  if (active) await vi.waitFor(() => expect(subscribeTurn).toHaveBeenCalled())
  return store
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  vi.mocked(getSessionList).mockResolvedValue([session])
  vi.mocked(getSessionMessageList).mockResolvedValue([startMessage])
  vi.mocked(getPendingInteraction).mockResolvedValue(null)
  vi.mocked(getSessionTasks).mockResolvedValue([])
  vi.mocked(getSessionSubAgentRuns).mockResolvedValue([])
  vi.mocked(getSessionPendingInputList).mockResolvedValue([])
  vi.mocked(getSessionTurnList).mockResolvedValue([])
  vi.mocked(sendMessage).mockReturnValue(() => {})
  vi.mocked(subscribeTurn).mockReturnValue(() => {})
})

describe('上下文用量', () => {
  function usage(total: number): ContextUsageSnapshot {
    return {
      model_id: 'example-model', capacity_tokens: 200_000, capacity_source: 'endpoint_config',
      input_tokens: total, output_tokens_so_far: null, total_tokens: total, is_estimated: true,
      phase: 'generating', updated_at: created,
      categories: [
        { key: 'skills', tokens: 6_100, is_estimated: true },
        { key: 'mcp', tokens: 40_000, is_estimated: true },
        { key: 'conversation', tokens: total - 46_100, is_estimated: true },
      ],
    }
  }

  function usageFrame(sequence: number, total: number): SseEvent {
    return { type: 'context_usage', session_id: 101, sequence, context_window: usage(total) }
  }

  it('发言流在同一回合内整体替换用量，允许回落且保留正常结束时的快照', async () => {
    const store = await openSession(null)
    expect(store.dispatch('检查用量')).toBe(true)
    const handlers = lastSend()
    emit(handlers, [
      { type: 'run_started', session_id: 101, turn_id: 'a1', sequence: 1 },
      usageFrame(5, 175_720),
    ])
    expect(store.state.contextUsage).toEqual(usage(175_720))
    const next = { ...usage(76_000), capacity_tokens: null, capacity_source: null, categories: [] }
    emit(handlers, [
      { ...usageFrame(11, 76_000), context_window: next },
      usageFrame(11, 190_000),
      { ...usageFrame(12, 190_000), session_id: 102 },
      { type: 'run_end', turn_id: 'a1', status: 'completed', sequence: 13 },
    ])
    expect(store.state.contextUsage).toEqual(next)
    expect(store.state.busy).toBe(false)
  })

  const preview: ContextUsageSnapshot = {
    ...usage(70_500), phase: 'completed', output_tokens_so_far: 0, updated_at: '2026-11-19T08:01:00Z',
  }
  const compaction = { compacted: true, history_tokens_before: 18_000, history_tokens_after: 3_400 }

  it.each([
    { label: '有估算', contextWindow: preview },
    { label: '估算为空', contextWindow: null },
  ])('压缩期间防重，$label 时显示对应的快照并等下一轮接管', async ({ contextWindow }) => {
    const store = await openSession({ turn_id: 'a1', status: 'completed', executing: false })
    const before = usage(175_720)
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', sequence: 18, state: {
        status: 'completed', context_usage: before, context_usage_sequence: 17,
      } },
      { type: 'run_end', turn_id: 'a1', sequence: 18, status: 'completed' },
    ])
    let finish!: (result: SessionCompactResponse) => void
    vi.mocked(compactSession).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const pending = store.compactActiveSession()
    expect(store.compactingSession).toBe(true)
    await expect(store.compactActiveSession()).resolves.toBeUndefined()
    expect(compactSession).toHaveBeenCalledExactlyOnceWith('101')

    const result = { ...compaction, context_window: contextWindow }
    finish(result)
    await expect(pending).resolves.toEqual(result)
    expect(store.compactingSession).toBe(false)
    expect(store.state.contextUsage).toEqual(contextWindow ?? before)

    expect(store.dispatch('继续对话')).toBe(true)
    emit(lastSend(), [
      { type: 'run_started', session_id: 101, turn_id: 'b2', sequence: 1 },
      { type: 'run_snapshot', turn_id: 'b2', sequence: 2, state: { status: 'running', context_usage: null } },
      {
        ...usageFrame(3, 84_000), context_window: {
          ...usage(84_000), phase: 'assembling', input_tokens: null, total_tokens: null, categories: [],
        },
      },
    ])
    expect(store.state.contextUsage).toEqual(contextWindow ?? before)
    lastSend().onEvent(usageFrame(5, 84_000))
    expect(store.state.contextUsage).toEqual(usage(84_000))
  })

  it.each([false, true])('保留压缩估算，跳过旧轮次的订阅结果（已过期：%s）', async (expired) => {
    const store = await openSession({ turn_id: 'a1', status: 'completed', executing: false })
    vi.mocked(compactSession).mockResolvedValueOnce({ ...compaction, context_window: preview })
    await store.compactActiveSession()

    const handlers = lastSubscription()
    if (!expired) {
      handlers.onEvent({ type: 'run_snapshot', turn_id: 'a1', sequence: 18, state: {
        status: 'completed', context_usage: usage(175_720), context_usage_sequence: 17,
      } })
    }
    handlers.onEvent({ type: 'run_end', turn_id: 'a1', sequence: 18, status: 'completed', expired })
    expect(store.state.contextUsage).toEqual(preview)
  })

  it('下一轮的 SSE 用量已到达时，迟到的压缩估算不会覆盖它', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'completed', executing: false })
    let finish!: (result: SessionCompactResponse) => void
    vi.mocked(compactSession).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const pending = store.compactActiveSession()

    expect(store.dispatch('继续对话')).toBe(true)
    emit(lastSend(), [
      { type: 'run_started', session_id: 101, turn_id: 'b2', sequence: 1 },
      usageFrame(4, 84_000),
    ])
    expect(store.state.contextUsage).toEqual(usage(84_000))

    const result = { ...compaction, context_window: preview }
    finish(result)
    await expect(pending).resolves.toEqual(result)
    expect(store.state.contextUsage).toEqual(usage(84_000))
  })

  it('切换会话后不串用压缩结果，返回原会话时仍保持请求状态', async () => {
    const store = await openSession(null)
    let finish!: (result: SessionCompactResponse) => void
    vi.mocked(compactSession).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const pending = store.compactActiveSession()
    store.newSession()
    expect(store.compactingSession).toBe(false)
    await expect(store.compactActiveSession()).resolves.toBeUndefined()
    store.selectSession('101')
    expect(store.compactingSession).toBe(true)
    await expect(store.compactActiveSession()).resolves.toBeUndefined()
    store.newSession()
    finish({ compacted: true, history_tokens_before: 18_000, history_tokens_after: 3_400 })
    await expect(pending).resolves.toBeUndefined()
    store.selectSession('101')
    expect(store.compactingSession).toBe(false)
    expect(compactSession).toHaveBeenCalledTimes(1)
  })

  it('等待人工交互时禁用压缩，后端返回冲突时允许重试', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'awaiting_interaction', executing: false })
    expect(store.state.busy).toBe(false)
    await expect(store.compactActiveSession()).resolves.toBeUndefined()
    expect(compactSession).not.toHaveBeenCalled()

    lastSubscription().onEvent({ type: 'run_end', turn_id: 'a1', status: 'completed', sequence: 2 })
    const conflict = new ApiError('会话历史已更新', 'session_compaction_stale', 409)
    vi.mocked(compactSession).mockRejectedValueOnce(conflict)
    await expect(store.compactActiveSession()).rejects.toBe(conflict)
    expect(store.compactingSession).toBe(false)

    const unchanged = { compacted: false, history_tokens_before: 3_400, history_tokens_after: 3_400 }
    vi.mocked(compactSession).mockResolvedValueOnce(unchanged)
    await expect(store.compactActiveSession()).resolves.toEqual(unchanged)
  })

  it.each([false, true])('按原始用量序号回滚续跑前的数据（包含 run_started：%s）', async (includesStart) => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    const handlers = lastSubscription()
    emit(handlers, [
      { type: 'run_snapshot', turn_id: 'a1', sequence: 22, state: {
        status: 'running', context_usage: usage(150_000), context_usage_sequence: 14,
        execution_start_offset: includesStart ? 1 : 20,
      } },
      usageFrame(20, 160_000),
    ])
    expect(store.state.contextUsage).toEqual(usage(150_000))
    if (includesStart) handlers.onEvent({ type: 'run_started', session_id: 101, turn_id: 'a1', sequence: 23 })
    emit(handlers, [
      { type: 'run_resumed', turn_id: 'a1', sequence: 25, watermark: 10 },
      usageFrame(23, 180_000),
    ])
    expect(store.state.contextUsage).toBeNull()
    handlers.onEvent(usageFrame(28, 120_000))
    expect(store.state.contextUsage).toEqual(usage(120_000))
  })

  it('越过轮次边界后接受较小的序号，并忽略已经切走的会话的回调', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    const subscription = lastSubscription()
    subscription.onEvent(usageFrame(70, 180_000))
    store.dispatch('后继回合处理')
    const handlers = lastSend()
    emit(handlers, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7 },
      { type: 'run_end', turn_id: 'a1', status: 'completed', sequence: 71 },
      { type: 'run_switched', session_id: 101, turn_id: 'b2', input_id: 7, previous_turn_id: 'a1' },
      { type: 'run_snapshot', turn_id: 'b2', sequence: 0, state: { context_usage: null } },
    ])
    expect(store.state.contextUsage).toBeNull()
    emit(handlers, [
      { type: 'run_started', turn_id: 'b2', session_id: 101, sequence: 1 },
      usageFrame(4, 80_000),
    ])
    subscription.onEvent(usageFrame(73, 195_000))
    expect(store.state.contextUsage).toEqual(usage(80_000))
    store.newSession()
    handlers.onEvent(usageFrame(7, 85_000))
    expect(store.state.contextUsage).toBeNull()
  })

  it('订阅断线后重新查询最近回合，过期的终态流只恢复历史消息', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    const first = lastSubscription()
    first.onEvent(usageFrame(13, 80_000))
    vi.mocked(getActiveTurn).mockResolvedValue({ turn_id: 'b2', status: 'completed', executing: false, last_event_offset: 4 })
    vi.mocked(getSessionMessageList).mockResolvedValue([
      startMessage,
      message({ id: 2, turn_id: 'b2', role: 'assistant', content: '从历史恢复' }),
    ])
    first.onDone?.()
    await vi.waitFor(() => expect(subscribeTurn).toHaveBeenLastCalledWith(101, 'b2', expect.anything()))
    first.onEvent(usageFrame(14, 90_000))
    lastSubscription().onEvent({ type: 'run_end', turn_id: 'b2', sequence: 4, status: 'completed', expired: true })
    expect(store.state.contextUsage).toBeNull()
    await vi.waitFor(() => expect(timeline(store)).toContain('回复:从历史恢复'))
  })
})

describe('运行中发言', () => {
  it('执行中可以发送：排队中 → 被认领 → 同一回合接着回答', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    const abortFollow = vi.fn()
    vi.mocked(subscribeTurn).mockReturnValue(abortFollow)
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      ...textBlock(0, '我先查一下。'),
    ])
    expect(store.state.busy).toBe(true)

    expect(store.dispatch('那上海呢')).toBe(true)
    expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ session_id: 101, content: '那上海呢' }), expect.any(Object))
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:我先查一下。', '排队:那上海呢'])

    const handlers = lastSend()
    emit(handlers, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7 },
      { type: 'run_snapshot', turn_id: 'a1', state: {
        status: 'running',
        main: { segment: 1, in_turn: true, blocks: [{ index: 0, kind: 'text', text: '我先查一下。', closed: true}] },
      }},
    ])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:我先查一下。', '排队:那上海呢'])

    emit(handlers, [
      { type: 'input_claimed', sequence: 4, data: { session_id: 101, turn_id: 'a1', message_id: 502, input_ids: [7] }},
      ...textBlock(1, '上海也是晴。'),
    ])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:我先查一下。', '用户:那上海呢', '回复:上海也是晴。'])
    expect(store.state.messages[2]).toMatchObject({ messageId: 502, inputIds: [7], turnId: 'a1' })

    vi.mocked(getSessionMessageList).mockResolvedValue([])
    handlers.onEvent({ type: 'run_end', turn_id: 'a1', status: 'completed'})
    expect(store.state.busy).toBe(false)
    expect(store.hasOpenTurn()).toBe(false)
  })

  it('越过最后一个轮次边界：run_end 后紧跟 run_switched，由后继回合回答', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      ...textBlock(0, '北京今天晴。'),
    ])
    store.dispatch('那上海呢')
    const handlers = lastSend()
    // 文档第 3 节 run_switched 示例，原样逐帧回放。
    emit(handlers, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7 },
      { type: 'run_snapshot', turn_id: 'a1', state: {
        status: 'running',
        main: { segment: 1, in_turn: true, blocks: [{ index: 0, kind: 'text', text: '北京今天晴。', closed: true}] },
      }},
      { type: 'turn_end', session_id: 101, stop_reason: 'end_turn' },
      { type: 'run_end', turn_id: 'a1', status: 'completed'},
    ])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:北京今天晴。', '排队:那上海呢'])

    emit(handlers, [
      { type: 'run_switched', session_id: 101, turn_id: 'b2', input_id: 7, previous_turn_id: 'a1' },
      { type: 'run_snapshot', turn_id: 'b2', state: { turn_id: null, session_id: null, status: null, cancelled: false, run_end: null, session: null, tasks: null, interaction: null, workflow: [], errors: [], main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_started', turn_id: 'b2', session_id: 101},
      { type: 'session_ready', data: { session_id: 101, title: '团队', status: 'running' }},
      { type: 'task_snapshot', data: { session_id: 101, tasks: [], reason: 'baseline' }},
      { type: 'turn_start', session_id: 101},
      ...textBlock(0, '上海也是晴。'),
    ])
    expect(store.state.activeTurnId).toBe('b2')
    expect(store.state.busy).toBe(true)
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:北京今天晴。', '用户:那上海呢', '回复:上海也是晴。'])
    expect(store.state.messages[2]?.turnId).toBe('b2')

    handlers.onEvent({ type: 'run_end', turn_id: 'b2', status: 'completed'})
    expect(store.state.busy).toBe(false)
  })

  it('等待审批时发言排队、不代替审批；流在 run_end(awaiting_interaction) 后结束', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'awaiting_interaction', executing: false })
    const interaction = {
      request_id: 'req-1', suspension_id: 'sus-1', schema_version: 1, kind: 'enter_plan_mode' as const,
      request_payload: { message: '进入规划模式？' },
    }
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'awaiting_interaction', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [], interaction }},
      { type: 'run_end', turn_id: 'a1', status: 'awaiting_interaction'},
    ])
    expect(store.state.busy).toBe(false)
    expect(store.hasOpenTurn()).toBe(true)

    vi.mocked(getSessionPendingInputList).mockResolvedValue([
      { input_id: 7, client_input_id: 'c-7', session_id: 101, turn_id: 'a1', content: '顺便把 dist 也删了', created_at: created },
    ])
    vi.mocked(getActiveTurn).mockResolvedValue({ turn_id: 'a1', status: 'awaiting_interaction', executing: false, last_event_offset: 0})
    vi.mocked(getPendingInteraction).mockResolvedValue({
      suspension: { id: 'sus-1', session_id: 101, turn_id: 'a1', status: 'pending', version: 1, resolved_at: null, created_at: created, updated_at: created },
      requests: [{ id: 'req-1', suspension_id: 'sus-1', session_id: 101, turn_id: 'a1', tool_call_id: null, tool_use_id: null, schema_version: 1, sequence: 1, status: 'pending', request_payload: interaction.request_payload, response_payload: null, responded_by: null, responded_at: null, created_at: created, updated_at: created, kind: 'enter_plan_mode' }],
    })
    expect(store.dispatch('顺便把 dist 也删了')).toBe(true)
    const handlers = lastSend()
    emit(handlers, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7 },
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'awaiting_interaction', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [], interaction }},
      { type: 'run_end', turn_id: 'a1', status: 'awaiting_interaction'},
    ])
    handlers.onDone?.()
    // 收尾后重拉历史：排队发言从 pending-inputs 还原，交互卡仍可操作。
    await vi.waitFor(() => expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:[交互:pending]', '排队:顺便把 dist 也删了']))
    expect(store.hasOpenTurn()).toBe(true)
  })

  it('回合 queued 时可以发送；订阅 queued 回合先收到 turn_id 为 null 的空快照', async () => {
    const store = await openSession({ turn_id: 'b2', status: 'queued', executing: false })
    expect(store.state.busy).toBe(true)
    lastSubscription().onEvent({ type: 'run_snapshot', turn_id: 'b2', state: { turn_id: null, status: null, main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }})
    expect(store.state.activeTurnId).toBe('b2')
    expect(store.dispatch('再补一句')).toBe(true)
    expect(store.state.messages.at(-1)).toMatchObject({ text: '再补一句', queued: true })
  })

  it('发言被拒（409 准入冲突）时展示后端原因，不重试，再接上原来的回合', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    store.dispatch('那上海呢')
    vi.mocked(getActiveTurn).mockResolvedValue({ turn_id: 'a1', status: 'running', executing: true, last_event_offset: 0})
    lastSend().onError?.(new SseOpenError('会话回合准入冲突，请稍后重试', 'HTTP_ERROR', 409))
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(store.state.messages.flatMap((item) => item.blocks ?? [])).toContainEqual(expect.objectContaining({
      tag: 'ERROR', body: '会话回合准入冲突，请稍后重试',
    }))
    await vi.waitFor(() => expect(subscribeTurn).toHaveBeenCalledTimes(2))
    expect(subscribeTurn).toHaveBeenLastCalledWith(101, 'a1', expect.any(Object))
  })

  it('503 提示稍后重试，失败的发言可以原样重发', async () => {
    const store = await openSession(null)
    expect(store.dispatch('北京天气')).toBe(true)
    lastSend().onError?.(new SseOpenError('数据库繁忙：等待数据锁超时，请稍后重试', 'HTTP_ERROR', 503, { reason: 'lock_timeout' }))
    const failed = store.state.messages.find((item) => item.text === '北京天气')!
    expect(failed.retryable).toBe(true)
    expect(store.state.busy).toBe(false)
    const shown = store.state.messages.flatMap((item) => item.blocks ?? [])
    expect(shown).toContainEqual(expect.objectContaining({ tag: 'ERROR', body: '数据库繁忙：等待数据锁超时，请稍后重试' }))
    expect(JSON.stringify(shown)).not.toContain('lock_timeout')

    expect(store.resendMessage(failed.id)).toBe(true)
    expect(sendMessage).toHaveBeenCalledTimes(2)
    // 原样重发：请求体不变，带同一个 client_input_id。
    expect(vi.mocked(sendMessage).mock.calls[0]![0].client_input_id).toEqual(expect.any(String))
    expect(vi.mocked(sendMessage).mock.calls[1]![0]).toEqual(vi.mocked(sendMessage).mock.calls[0]![0])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '用户:北京天气'])
    expect(store.state.messages.flatMap((item) => item.blocks ?? []).some((block) => block.kind === 'tool' && block.tag === 'ERROR')).toBe(false)
  })

  it('附件发言遇到 503 后原样重发并保留附件信息', async () => {
    const store = await openSession(null)
    const artifacts = [{ artifactId: 'artifact-1', filename: 'report.pdf', contentType: 'application/pdf' }]
    expect(store.dispatch('分析报告', { artifactIds: ['artifact-1'], artifacts })).toBe(true)
    const originalPayload = vi.mocked(sendMessage).mock.calls[0]![0]
    const failed = store.state.messages.find((item) => item.text === '分析报告')!

    lastSend().onError?.(new SseOpenError('服务暂时不可用', 'HTTP_ERROR', 503))
    expect(failed.retryable).toBe(true)
    expect(store.resendMessage(failed.id)).toBe(true)
    expect(vi.mocked(sendMessage).mock.calls[1]![0]).toEqual(originalPayload)
    expect(store.state.messages.find((item) => item.role === 'user' && item.text === '分析报告')?.artifacts).toEqual(artifacts)
  })
})

describe('停止', () => {
  it('执行中且有排队发言：停止后发言接口的流自己切到后继回合', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    store.dispatch('那上海呢')
    const abortSend = vi.fn()
    const handlers = lastSend()
    vi.mocked(sendMessage).mockReturnValue(abortSend)
    emit(handlers, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7 },
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
    ])
    vi.mocked(cancelTurn).mockResolvedValue({ turn_id: 'a1', status: 'interrupted', session_status: 'running', successor_turn_id: 'b2' })
    expect(await store.cancelActiveTurn()).toEqual({ ok: true })
    expect(cancelTurn).toHaveBeenCalledWith(101, 'a1')

    emit(handlers, [
      { type: 'run_end', turn_id: 'a1', status: 'interrupted', cancelled: true},
      { type: 'run_switched', session_id: 101, turn_id: 'b2', input_id: 7, previous_turn_id: 'a1' },
      { type: 'run_snapshot', turn_id: 'b2', state: { turn_id: null, status: null, main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_started', turn_id: 'b2', session_id: 101},
      ...textBlock(0, '上海晴。'),
    ])
    expect(store.state.activeTurnId).toBe('b2')
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '用户:那上海呢', '回复:上海晴。'])
    expect(abortSend).not.toHaveBeenCalled()
    expect(subscribeTurn).not.toHaveBeenCalledWith(101, 'b2', expect.any(Object))
  })

  it('停止后直接订阅 successor_turn_id，不再查 active-turn', async () => {
    const abortFollow = vi.fn()
    vi.mocked(subscribeTurn).mockReturnValueOnce(abortFollow)
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    lastSubscription().onEvent({ type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }})
    expect(getActiveTurn).toHaveBeenCalledTimes(1)
    // 刷新后，接手排队发言的后继回合已在列表里有起始发言。
    vi.mocked(getSessionMessageList).mockResolvedValue([
      startMessage,
      message({ id: 2, turn_id: 'b2', content: '那上海呢', input_ids: [7], client_input_ids: ['c-7'] }),
    ])
    vi.mocked(cancelTurn).mockResolvedValue({ turn_id: 'a1', status: 'interrupted', session_status: 'running', successor_turn_id: 'b2' })

    expect(await store.cancelActiveTurn()).toEqual({ ok: true })
    expect(abortFollow).toHaveBeenCalled()
    expect(subscribeTurn).toHaveBeenLastCalledWith(101, 'b2', expect.any(Object))
    expect(getActiveTurn).toHaveBeenCalledTimes(1)
    expect(store.state.activeTurnId).toBe('b2')
    expect(store.state.busy).toBe(true)

    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'b2', state: { turn_id: null, status: null, main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_started', turn_id: 'b2', session_id: 101},
      ...textBlock(0, '上海晴。'),
    ])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '用户:那上海呢', '回复:上海晴。'])
  })

  it('queued 回合：停止后流里只有一帧 run_end(interrupted, cancelled)', async () => {
    const store = await openSession({ turn_id: 'b2', status: 'queued', executing: false })
    const handlers = lastSubscription()
    handlers.onEvent({ type: 'run_snapshot', turn_id: 'b2', state: { status: null, main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }})
    vi.mocked(cancelTurn).mockResolvedValue({ turn_id: 'b2', status: 'interrupted', session_status: 'idle', successor_turn_id: null })
    vi.mocked(getActiveTurn).mockResolvedValue({ turn_id: 'b2', status: 'interrupted', executing: false, last_event_offset: 0})

    expect(await store.cancelActiveTurn()).toEqual({ ok: true })
    expect(cancelTurn).toHaveBeenCalledWith(101, 'b2')
    expect(store.state.busy).toBe(false)
    expect(store.hasOpenTurn()).toBe(false)
    // successor_turn_id 为 null：没有后继回合，不再查 active-turn，也不再订阅。
    expect(getActiveTurn).toHaveBeenCalledTimes(1)
    expect(subscribeTurn).toHaveBeenCalledTimes(1)
    // 旧流的迟到帧不再处理。
    handlers.onEvent({ type: 'run_end', turn_id: 'b2', status: 'interrupted', cancelled: true})
    expect(store.hasOpenTurn()).toBe(false)
  })

  it('执行中断、等待续跑（running、executing: false）也能停', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: false })
    expect(store.hasOpenTurn()).toBe(true)
    vi.mocked(cancelTurn).mockResolvedValue({ turn_id: 'a1', status: 'interrupted', session_status: 'idle', successor_turn_id: null })
    expect(await store.cancelActiveTurn()).toEqual({ ok: true })
    expect(cancelTurn).toHaveBeenCalledWith(101, 'a1')
  })

  it('等待审批：不在跟随流也能停，待处理的交互卡收尾', async () => {
    const interaction = {
      request_id: 'req-1', suspension_id: 'sus-1', schema_version: 1, kind: 'enter_plan_mode' as const,
      request_payload: { message: '进入规划模式？' },
    }
    const store = await openSession({ turn_id: 'a1', status: 'awaiting_interaction', executing: false })
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'awaiting_interaction', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [], interaction }},
      { type: 'run_end', turn_id: 'a1', status: 'awaiting_interaction'},
    ])
    vi.mocked(cancelTurn).mockResolvedValue({ turn_id: 'a1', status: 'interrupted', session_status: 'idle', successor_turn_id: null })
    vi.mocked(getActiveTurn).mockResolvedValue({ turn_id: 'a1', status: 'interrupted', executing: false, last_event_offset: 0})
    expect(await store.cancelActiveTurn()).toEqual({ ok: true })
    expect(cancelTurn).toHaveBeenCalledWith(101, 'a1')
    expect(store.hasOpenTurn()).toBe(false)
  })

  it('跟随中的流收到停掉等待审批的三帧：交互卡收尾，回合不再算没结束', async () => {
    const interaction = {
      request_id: 'req-1', suspension_id: 'sus-1', schema_version: 1, kind: 'enter_plan_mode' as const,
      request_payload: { message: '进入规划模式？' },
    }
    const store = await openSession({ turn_id: 'c3', status: 'running', executing: true })
    const handlers = lastSubscription()
    emit(handlers, [
      { type: 'run_snapshot', turn_id: 'c3', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'interaction_request', session_id: 101, interaction },
      { type: 'session_ready', data: { session_id: 101, title: '团队', status: 'idle' }},
      { type: 'turn_end', session_id: 101, stop_reason: 'user_cancelled' },
    ])
    expect(timeline(store)).toContain('回复:[交互:cancelled]')
    handlers.onEvent({ type: 'run_end', turn_id: 'c3', status: 'interrupted', cancelled: true})
    expect(store.hasOpenTurn()).toBe(false)
    expect(store.state.sessions[0]?.status).toBe('idle')
  })

  it('回合已结束时停止返回 409：按后端终态清除本地执行状态', async () => {
    const abortFollow = vi.fn()
    vi.mocked(subscribeTurn).mockReturnValueOnce(abortFollow)
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    vi.mocked(cancelTurn).mockRejectedValue(new ApiError('该轮次没有执行中的任务', 'HTTP_ERROR', 409))
    vi.mocked(getActiveTurn).mockResolvedValue({
      turn_id: 'a1',
      status: 'failed',
      executing: false,
      last_event_offset: 24,
    })
    vi.mocked(getSessionMessageList).mockResolvedValue([])

    expect(await store.cancelActiveTurn()).toEqual({ ok: true })
    expect(abortFollow).toHaveBeenCalled()
    expect(store.state.busy).toBe(false)
    expect(store.hasOpenTurn()).toBe(false)
    expect(store.state.sessions[0]?.status).toBe('failed')
  })
})

describe('人工交互', () => {
  const interaction = {
    request_id: 'req-1', suspension_id: 'sus-1', schema_version: 1, kind: 'enter_plan_mode' as const,
    request_payload: { message: '进入规划模式？' },
  }

  async function awaiting() {
    const store = await openSession({ turn_id: 'a1', status: 'awaiting_interaction', executing: false })
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'awaiting_interaction', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [], interaction }},
      { type: 'run_end', turn_id: 'a1', status: 'awaiting_interaction'},
    ])
    return store
  }

  it('决定接口只记下决定，流跟随下一次执行，回复接在同一回合', async () => {
    const store = await awaiting()
    vi.mocked(respondInteraction).mockReturnValue(() => {})
    store.respondInteraction('req-1', { kind: 'enter_plan_mode', response_payload: { decision: 'approve' } }, '已进入规划模式')
    const handlers = vi.mocked(respondInteraction).mock.calls.at(-1)![3]
    emit(handlers, [
      { type: 'run_started', turn_id: 'a1', session_id: 101},
      { type: 'session_ready', data: { session_id: 101, title: '团队', status: 'running' }},
      ...textBlock(0, '开始规划。'),
    ])
    expect(store.state.activeTurnId).toBe('a1')
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:[交互:resolved]', '回复:开始规划。'])
  })

  it('提交 AskUserQuestion 答案后，续流的 tool_result 立即完成工具卡', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    const questionInteraction = {
      request_id: 'req-question-1',
      suspension_id: 'sus-question-1',
      schema_version: 1,
      tool_use_id: 'call-question-1',
      kind: 'user_question' as const,
      request_payload: {
        questions: [{
          question: '人事流程需要哪些审批角色？',
          header: '审批角色',
          options: [{ label: '部门负责人', description: '负责部门内初审' }],
          multiSelect: true,
        }],
      },
    }
    emit(lastSubscription(), [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: true, blocks: [] }, sub_runs: [] }},
      { type: 'tool_use', sequence: 1, session_id: 101, tool: { id: 'call-question-1', name: 'AskUserQuestion', input: { questions: questionInteraction.request_payload.questions } } },
      { type: 'interaction_request', sequence: 2, session_id: 101, interaction: questionInteraction },
      { type: 'run_end', turn_id: 'a1', status: 'awaiting_interaction'},
    ])
    const toolCard = store.state.messages.flatMap((item) => item.blocks ?? []).find((block) => block.kind === 'tool')
    expect(toolCard).toMatchObject({
      kind: 'tool',
      done: false,
      toolId: 'call-question-1',
      interactionKind: 'user_question',
    })

    vi.mocked(respondInteraction).mockReturnValue(() => {})
    store.respondInteraction(
      'req-question-1',
      {
        kind: 'user_question',
        response_payload: { decision: 'submit', answers: { '人事流程需要哪些审批角色？': '部门负责人、人力资源' } },
      },
      '回答已提交',
    )
    const resumedStream = vi.mocked(respondInteraction).mock.calls.at(-1)![3]
    expect(respondInteraction).toHaveBeenLastCalledWith(
      101,
      'req-question-1',
      {
        kind: 'user_question',
        response_payload: { decision: 'submit', answers: { '人事流程需要哪些审批角色？': '部门负责人、人力资源' } },
      },
      expect.any(Object),
    )

    emit(resumedStream, [
      { type: 'run_started', turn_id: 'a1', session_id: 101},
      { type: 'tool_result', sequence: 3, session_id: 101, tool: { id: 'call-question-1', name: 'AskUserQuestion', output: '已收到审批角色：部门负责人、人力资源', is_error: false } },
    ])

    expect(toolCard).toMatchObject({
      kind: 'tool',
      done: true,
      tag: 'RESULT',
      body: '已收到审批角色：部门负责人、人力资源',
      interactionKind: undefined,
    })
  })

  it('工具审批续流收到 tool_result 时回填暂停前的工具卡', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    const originalStream = lastSubscription()
    emit(originalStream, [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: true, blocks: [] }, sub_runs: [] }},
      { type: 'tool_use', session_id: 101, turn_id: 'a1', tool: { id: 'call-bash-1', name: 'Bash', input: { command: 'pwd' } } },
      {
        type: 'interaction_request',
        session_id: 101,
        turn_id: 'a1',
        interaction: {
          request_id: 'approval-1',
          suspension_id: 'suspension-bash-1',
          schema_version: 1,
          tool_use_id: 'call-bash-1',
          kind: 'tool_approval',
          request_payload: {
            tool: { id: 'call-bash-1', name: 'Bash', input: { command: 'pwd' } },
            reason: '危险工具默认需审批',
            allowed_decisions: ['allow_once', 'always_allow', 'deny'],
            can_update_input: true,
          },
        },
      },
      { type: 'run_end', turn_id: 'a1', status: 'awaiting_interaction'},
    ])
    const toolCard = store.state.messages.flatMap((item) => item.blocks ?? []).find((block) => block.kind === 'tool')
    expect(toolCard).toMatchObject({
      kind: 'tool',
      done: false,
      toolId: 'call-bash-1',
      interactionKind: 'tool_approval',
    })

    vi.mocked(respondInteraction).mockReturnValue(() => {})
    store.respondInteraction(
      'approval-1',
      { kind: 'tool_approval', response_payload: { decision: 'allow_once' } },
      '已允许执行 Bash',
    )
    const resumedStream = vi.mocked(respondInteraction).mock.calls.at(-1)![3]
    emit(resumedStream, [
      { type: 'run_started', turn_id: 'a1', session_id: 101},
      { type: 'tool_result', session_id: 101, turn_id: 'a1', tool: { id: 'call-bash-1', name: 'Bash', output: '退出码: 0\\n/Users/xianglei', is_error: false } },
    ])

    expect(toolCard).toMatchObject({
      kind: 'tool',
      done: true,
      tag: 'RESULT',
      body: '退出码: 0\\n/Users/xianglei',
      interactionKind: undefined,
    })
  })

  it.each([
    ['人工交互已经取消，不能再提交决定', { request_status: 'cancelled' }],
    ['人工交互已经失效，不能再提交决定', { request_status: 'expired' }],
  ])('决定被拒 409：卡片显示「%s」', async (reason, details) => {
    const store = await awaiting()
    vi.mocked(respondInteraction).mockReturnValue(() => {})
    store.respondInteraction('req-1', { kind: 'enter_plan_mode', response_payload: { decision: 'approve' } }, '已进入规划模式')
    vi.mocked(respondInteraction).mock.calls.at(-1)![3].onError?.(new SseOpenError(reason, 'HTTP_ERROR', 409, details))
    const card = store.state.messages.flatMap((item) => item.blocks ?? []).find((block) => block.kind === 'interaction')
    expect(card).toMatchObject({ status: 'cancelled', responseLabel: reason })
    expect(store.state.busy).toBe(false)
  })

  it('暂停点取消带回后继回合时直接订阅它', async () => {
    const store = await awaiting()
    vi.mocked(cancelInteraction).mockResolvedValue({
      id: 'sus-1', session_id: 101, turn_id: 'a1', status: 'cancelled', version: 2, resolved_at: created,
      created_at: created, updated_at: created, session_status: 'running', successor_turn_id: 'b2',
    })
    const activeTurnCalls = vi.mocked(getActiveTurn).mock.calls.length
    expect(await store.cancelInteraction('req-1', 'sus-1')).toEqual({ ok: true })
    expect(subscribeTurn).toHaveBeenLastCalledWith(101, 'b2', expect.any(Object))
    expect(getActiveTurn).toHaveBeenCalledTimes(activeTurnCalls)
    expect(store.state.activeTurnId).toBe('b2')
  })

  it('暂停点取消没有后继回合时不再订阅', async () => {
    const store = await awaiting()
    vi.mocked(cancelInteraction).mockResolvedValue({
      id: 'sus-1', session_id: 101, turn_id: 'a1', status: 'cancelled', version: 2, resolved_at: created,
      created_at: created, updated_at: created, session_status: 'idle', successor_turn_id: null,
    })
    expect(await store.cancelInteraction('req-1', 'sus-1')).toEqual({ ok: true })
    expect(subscribeTurn).toHaveBeenCalledTimes(1)
    expect(store.hasOpenTurn()).toBe(false)
  })

  it('暂停点取消被拒 409 时返回后端原因', async () => {
    const store = await awaiting()
    const reason = '人工交互已经决定，不能再取消；要停止本轮执行，请使用轮次取消接口'
    vi.mocked(cancelInteraction).mockRejectedValue(new ApiError(reason, 'HTTP_ERROR', 409))
    expect(await store.cancelInteraction('req-1', 'sus-1')).toEqual({ ok: false, message: reason })
  })
})

describe('续跑与需要人工处理', () => {
  it('run_resumed 保留已显示的半截内容，续跑的输出接着渲染，并按覆盖处理再次到来的 session_ready', async () => {
    const store = await openSession({ turn_id: 'd4', status: 'running', executing: true })
    const handlers = lastSubscription()
    emit(handlers, [
      { type: 'run_snapshot', turn_id: 'd4', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_started', turn_id: 'd4', session_id: 101},
      ...textBlock(0, '已落库'),
      { type: 'block_start', session_id: 101, block: { index: 1, block_type: 'text' } },
      { type: 'text_delta', session_id: 101, block: { index: 1 }, text: '半截' },
      // 被打断的那次执行没有自己的 run_end。
      { type: 'run_started', turn_id: 'd4', session_id: 101},
      { type: 'run_resumed', turn_id: 'd4', attempt: 2},
      { type: 'session_ready', data: { session_id: 101, title: '团队', status: 'running' }},
      { type: 'task_snapshot', data: { session_id: 101, tasks: [], reason: 'baseline' }},
      ...textBlock(0, '续跑'),
    ])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:已落库|半截|续跑'])
    expect(store.state.busy).toBe(true)
  })

  it('流里的 TURN_NEEDS_ATTENTION 与 run_end(needs_attention) 挂一张提示卡，之后照常可以发言', async () => {
    vi.mocked(getSessionTurnList).mockResolvedValue([])
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: false })
    const handlers = lastSubscription()
    // 文档第 8 节示例。
    emit(handlers, [
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_started', turn_id: 'a1', session_id: 101},
      { type: 'run_resumed', turn_id: 'a1', attempt: 2},
      { type: 'session_ready', data: { session_id: 101, title: '团队', status: 'running' }},
      { type: 'task_snapshot', data: { session_id: 101, tasks: [], reason: 'baseline' }},
      { type: 'error', session_id: 101, error: { code: 'TURN_NEEDS_ATTENTION', message: '工具 Bash 执行中断，结果未知，未自动重试', retriable: false, fatal: true } },
    ])
    vi.mocked(getActiveTurn).mockResolvedValue({ turn_id: 'a1', status: 'needs_attention', executing: false, last_event_offset: 0})
    handlers.onEvent({ type: 'run_end', turn_id: 'a1', status: 'needs_attention'})
    const cards = store.state.messages.flatMap((item) => item.blocks ?? []).filter((block) => block.kind === 'attention')
    expect(cards).toEqual([{ kind: 'attention', message: '工具 Bash 执行中断，结果未知，未自动重试', calls: [] }])
    expect(store.state.messages.flatMap((item) => item.blocks ?? []).some((block) => block.kind === 'tool' && block.fn === 'TURN_NEEDS_ATTENTION')).toBe(false)
    expect(store.hasOpenTurn()).toBe(false)
    expect(store.state.sessions[0]?.status).toBe('failed')
    expect(store.dispatch('那先别删了')).toBe(true)
    // 回合已结束，这条是新回合的起始发言，不排队。
    const sent = store.state.messages.find((item) => item.text === '那先别删了')
    expect(sent?.queued).toBeFalsy()
    expect(store.state.busy).toBe(true)
  })

  it('刷新后按回合列表还原提示卡（含历史回合），带结果未知的工具调用', async () => {
    const call = { tool_use_id: 'b1', tool_name: 'Bash', source: null, status: 'unknown', input_summary: '{"command":"rm -rf build","timeout":30}', started_at: '2026-11-19T12:26:37.947381Z', sub_run_id: null }
    vi.mocked(getSessionMessageList).mockResolvedValue([
      message({ id: 500, turn_id: 'a1', content: '清理构建目录', input_ids: [6] }),
      message({ id: 501, turn_id: 'a1', role: 'assistant', content: [{ kind: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'rm -rf build' } }]}),
      message({ id: 503, turn_id: 'a2', content: '好的', input_ids: [8] }),
    ])
    vi.mocked(getSessionTurnList).mockResolvedValue([
      { turn_id: 'a1', status: 'needs_attention', started_message_id: 500, created_at: created, unknown_tool_calls: [call] },
      { turn_id: 'a2', status: 'completed', started_message_id: 503, created_at: created, unknown_tool_calls: [] },
    ])
    const store = await openSession(null)
    expect(store.state.messages[1]?.blocks?.at(-1)).toEqual({ kind: 'attention', calls: [call] })
    expect(store.state.messages.flatMap((item) => item.blocks ?? []).filter((block) => block.kind === 'attention')).toHaveLength(1)
  })
})

describe('刷新与在途内容', () => {
  it('刷新后还原排队中的发言，排在末尾', async () => {
    vi.mocked(getSessionPendingInputList).mockResolvedValue([
      { input_id: 7, client_input_id: 'c-7', session_id: 101, turn_id: 'a1', content: '顺便把 dist 也删了', created_at: created },
    ])
    const store = await openSession(null)
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '排队:顺便把 dist 也删了'])
    expect(store.state.messages.at(-1)).toMatchObject({ queued: true, queuedTurnId: 'a1', inputIds: [7] })
  })

  it('in_flight 回合以快照为准：列表里的回复不和快照各画一遍，快照认领的发言排在快照块之后', async () => {
    vi.mocked(getSessionMessageList).mockResolvedValue([
      message({ id: 3, turn_id: 'a1', content: '那上海呢', in_flight: true, input_ids: [8] }),
      message({ id: 4, turn_id: 'a1', role: 'assistant', content: [{ kind: 'text', text: '我先查一下。' }], in_flight: true }),
      message({ id: 5, turn_id: 'a1', role: 'tool', content: { tool_use_id: 'toolu_01', tool_name: 'web_search', input_args: { query: '上海天气' }, output: '晴', is_error: false }, in_flight: true }),
      message({ id: 502, turn_id: 'a1', content: '顺便查下广州', in_flight: true, input_ids: [9]}),
    ])
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    lastSubscription().onEvent({ type: 'run_snapshot', turn_id: 'a1', state: {
      status: 'running',
      inputs: [{ message_id: 502, input_ids: [9], sequence: 4}],
      main: { segment: 1, in_turn: true, blocks: [
        { segment: 1, index: 0, kind: 'text', text: '我先查一下。', closed: true},
        { segment: 1, index: 1, kind: 'text', text: '上海晴。', closed: true},
        { segment: 1, index: 2, kind: 'text', text: '广州多云', closed: false},
      ] },
      sub_runs: [],
    } })
    expect(timeline(store)).toEqual(['用户:那上海呢', '回复:我先查一下。|上海晴。|广州多云', '用户:顺便查下广州'])
  })

  it('快照是本回合的完整内容：列表里同回合的助手消息不再画，快照里的工具结果落到工具卡上', async () => {
    vi.mocked(getSessionMessageList).mockResolvedValue([
      message({ id: 3, turn_id: 'a1', content: '那上海呢', in_flight: true }),
      message({ id: 4, turn_id: 'a1', role: 'assistant', content: [{ kind: 'text', text: '我先查一下。' }, { kind: 'tool_use', id: 'toolu_01', name: 'web_search', input: { query: '上海天气' } }], in_flight: true }),
    ])
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    lastSubscription().onEvent({ type: 'run_snapshot', turn_id: 'a1', state: {
      status: 'running',
      main: { segment: 1, in_turn: true, blocks: [
        { segment: 1, index: 0, kind: 'text', text: '我先查一下。', closed: true},
        { segment: 1, index: 1, kind: 'tool_use', tool: { id: 'toolu_01', name: 'web_search', input: { query: '上海天气' } }, result: { output: '晴', is_error: false }},
        { segment: 1, index: 2, kind: 'text', text: '上海晴。', closed: false},
      ] },
      sub_runs: [],
    } })
    expect(timeline(store)).toEqual(['用户:那上海呢', '回复:我先查一下。|上海晴。'])
    expect(store.state.messages[1]?.blocks?.[1]).toMatchObject({ kind: 'tool', tag: 'RESULT', body: '晴', done: true })
  })
})

describe('客户端发言 ID', () => {
  it('每条发言带一个新的 client_input_id，气泡记着它', async () => {
    const store = await openSession(null)
    store.dispatch('第一条')
    store.dispatch('第二条')
    const [first, second] = vi.mocked(sendMessage).mock.calls.map((call) => call[0].client_input_id)
    expect(first).toEqual(expect.any(String))
    expect(second).toEqual(expect.any(String))
    expect(first).not.toBe(second)
    expect(store.state.messages.find((item) => item.text === '第一条')?.clientInputIds).toEqual([first])
  })

  it('本页连发多条：前一条的流在 input_queued 之前就断开，认领时按 client_input_id 对上，正文相同也不会认错', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    lastSubscription().onEvent({ type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }})
    store.dispatch('继续')
    const firstId = vi.mocked(sendMessage).mock.calls[0]![0].client_input_id!
    // 第二条发出时第一条的流被断开，它还没收到 input_queued。
    store.dispatch('继续')
    const secondId = vi.mocked(sendMessage).mock.calls[1]![0].client_input_id!
    const handlers = lastSend()
    emit(handlers, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 8, client_input_id: secondId },
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'input_claimed', sequence: 4, data: { session_id: 101, turn_id: 'a1', message_id: 502, input_ids: [7], client_input_ids: [firstId] }},
    ])
    const bubbles = store.state.messages.filter((item) => item.role === 'user' && item.text === '继续')
    expect(bubbles.map((item) => [item.queued ?? false, item.clientInputIds, item.messageId])).toEqual([
      [false, [firstId], 502],
      [true, [secondId], undefined],
    ])
    expect(getSessionMessageList).toHaveBeenCalledTimes(1)
  })

  it('快照 inputs 按 client_input_ids 认领本页还在排队的发言', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    store.dispatch('那上海呢')
    const clientInputId = vi.mocked(sendMessage).mock.calls[0]![0].client_input_id!
    emit(lastSend(), [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7, client_input_id: clientInputId },
      { type: 'run_snapshot', turn_id: 'a1', state: {
        status: 'running',
        inputs: [{ message_id: 502, input_ids: [7], client_input_ids: [clientInputId], sequence: 4}],
        main: { segment: 1, in_turn: true, blocks: [
          { segment: 1, index: 0, kind: 'text', text: '北京晴。', closed: true},
          { segment: 1, index: 1, kind: 'text', text: '上海也晴。', closed: false},
        ] },
        sub_runs: [],
      } },
    ])
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '回复:北京晴。|上海也晴。', '用户:那上海呢'])
  })

  it('注入后断线：用同一 ID 重发，从 input_queued 开始照样跟到 run_switched，已认领的发言不挪回排队中', async () => {
    const store = await openSession({ turn_id: 'a1', status: 'running', executing: true })
    store.dispatch('那上海呢')
    const payload = vi.mocked(sendMessage).mock.calls[0]![0]
    const first = lastSend()
    emit(first, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7, client_input_id: payload.client_input_id },
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
    ])
    first.onError?.(new Error('断线'))
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    expect(vi.mocked(sendMessage).mock.calls[1]![0]).toEqual(payload)
    expect(subscribeTurn).toHaveBeenCalledTimes(1)
    expect(store.state.messages.filter((item) => item.text === '那上海呢')).toHaveLength(1)

    const resent = lastSend()
    emit(resent, [
      { type: 'input_queued', session_id: 101, turn_id: 'a1', input_id: 7, client_input_id: payload.client_input_id },
      { type: 'run_snapshot', turn_id: 'a1', state: { status: 'running', main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_end', turn_id: 'a1', status: 'completed'},
      { type: 'run_switched', session_id: 101, turn_id: 'b2', input_id: 7, client_input_id: payload.client_input_id, previous_turn_id: 'a1' },
      { type: 'run_snapshot', turn_id: 'b2', state: { turn_id: null, status: null, main: { segment: 0, in_turn: false, blocks: [] }, sub_runs: [] }},
      { type: 'run_started', turn_id: 'b2', session_id: 101},
      ...textBlock(0, '上海晴。'),
    ])
    expect(store.state.activeTurnId).toBe('b2')
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '用户:那上海呢', '回复:上海晴。'])
  })

  it('新会话首条发言在 run_started 之前断线：重发拿到原回合的订阅流，会话照常建好', async () => {
    const store = useConsoleStore()
    store.resetConsole()
    store.dispatch('你好')
    const payload = vi.mocked(sendMessage).mock.calls[0]![0]
    expect(payload.session_id).toBeUndefined()
    lastSend().onError?.(new Error('断线'))
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    expect(vi.mocked(sendMessage).mock.calls[1]![0]).toEqual(payload)
    lastSend().onEvent({ type: 'run_snapshot', turn_id: 'a0', state: {
      turn_id: 'a0', session_id: 42, status: 'running', session: { session_id: 42, title: '你好' },
      main: { segment: 1, in_turn: true, blocks: [{ index: 0, kind: 'text', text: '你好！', closed: false}] },
    } })
    expect(store.state.activeSessionId).toBe('42')
    expect(store.state.messages.map((item) => [item.role, item.turnId])).toEqual([['user', 'a0'], ['ai', 'a0']])
  })

  it('刷新后按 client_input_id 去重：已认领的发言不会再从排队接口冒出来', async () => {
    vi.mocked(getSessionMessageList).mockResolvedValue([
      startMessage,
      message({ id: 2, turn_id: 'a1', content: '那上海呢', input_ids: [7], client_input_ids: ['c-7']}),
    ])
    vi.mocked(getSessionPendingInputList).mockResolvedValue([
      { input_id: 7, client_input_id: 'c-7', session_id: 101, turn_id: 'a1', content: '那上海呢', created_at: created },
      { input_id: 9, client_input_id: 'c-9', session_id: 101, turn_id: 'a1', content: '顺便查下广州', created_at: created },
    ])
    const store = await openSession(null)
    expect(timeline(store)).toEqual(['用户:北京天气怎么样', '用户:那上海呢', '排队:顺便查下广州'])
    expect(store.state.messages[1]?.clientInputIds).toEqual(['c-7'])
    expect(store.state.messages[2]?.clientInputIds).toEqual(['c-9'])
  })
})
