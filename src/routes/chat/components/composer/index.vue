<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { DropdownMenuItem, SelectItem } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables'
import { useAgentsStore } from '@/stores/agents'
import { useAuthStore } from '@/stores/auth'
import { useConsoleStore } from '@/stores/console'
import { useWorkflowsStore } from '@/stores/workflows'
import { useTeamsStore } from '@/stores/teams'
import { getArtifactSha256, lookupArtifact, uploadArtifact } from '@/http/artifact'
import type { AppPreviewSelection, CustomWorkbenchApp } from '@/interfaces/app/model'
import type { Artifact } from '@/interfaces/artifact/model'
import { WORKFLOW_MODE_LABEL } from '@/constants/workflow'
import { useSkillsStore } from '@/stores/skills'
import ContextWindow from '../context-window/index.vue'
import ChatModelControls from '../model-controls/index.vue'

defineOptions({ name: 'ChatComposer' })
const previewSelection = defineModel<AppPreviewSelection | null>('previewSelection', { default: null })
watch(previewSelection, (selection) => {
  if (selection) void nextTick(() => editor.value?.focus())
})

/** 占位实现：后端暂无「增强提示词」接口，默认 mock 仅作本地演示；
 *  接入真实接口时由父组件传入 onEnhance（只需 resolve 出增强后的文本）。 */
async function mockEnhance(prompt: string, signal?: AbortSignal): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 2000))
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  return `请帮我完成以下任务：${prompt}。要求：明确目标与范围，补充必要的上下文与约束，说明期望的输出格式与语气；若关键信息缺失，请先提出澄清问题。`
}

// defineProps 的默认值会被提升到 setup 外，无法引用局部的 mockEnhance，
// 因此这里不设默认值，改在调用处回退。
const props = defineProps<{
  onEnhance?: (prompt: string, signal?: AbortSignal) => Promise<string>
  customApp?: CustomWorkbenchApp
  customAppReady?: boolean
}>()

const escapeHtml = (str: string) =>
  str.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

type Phase = 'idle' | 'enhancing' | 'enhanced'
type AttachmentStatus = 'checking' | 'uploading' | 'uploaded' | 'failed'

interface AttachmentDraft {
  id: number
  file: File
  status: AttachmentStatus
  progress: number | null
  workspaceId: number | null
  artifact?: Artifact
  error?: string
}

const consoleStore = useConsoleStore()
const agentsStore = useAgentsStore()
const workflowsStore = useWorkflowsStore()
const teamsStore = useTeamsStore()
const authStore = useAuthStore()
const skillsStore = useSkillsStore()
const toast = useToast()
const ARTIFACT_EXTENSIONS = new Set(['csv', 'docx', 'gif', 'jpeg', 'jpg', 'md', 'pdf', 'png', 'pptx', 'txt', 'webp', 'xls', 'xlsx'])
const ARTIFACT_ACCEPT = [...ARTIFACT_EXTENSIONS].map((extension) => `.${extension}`).join(',')
const MAX_ARTIFACTS = 10
const MAX_ARTIFACT_SIZE = 100 * 1024 * 1024
const MAX_IMAGE_SIZE = 7_500_000
const {
  state,
  dispatch,
  stopExecution,
  setNewSessionAgent,
  setNewSessionWorkflow,
  setNewSessionTeam,
} = consoleStore

/** 单个下拉同时承载 Agent、Workflow、Team 三种运行目标，用前缀区分；后端三者互斥。 */
const DEFAULT_TARGET = 'default'
const AGENT_PREFIX = 'agent:'
const WORKFLOW_PREFIX = 'workflow:'
const TEAM_PREFIX = 'team:'
const selectedTarget = ref(DEFAULT_TARGET)
const activeSession = computed(() => state.sessions.find((session) => session.id === state.activeSessionId))
const persistedSession = computed(() => /^\d+$/.test(state.activeSessionId))
const readOnlySession = computed(() => activeSession.value?.readOnly === true)

const targetItems = computed<SelectItem[]>(() => {
  const items: SelectItem[] = [{ value: DEFAULT_TARGET, label: '平台默认 Agent' }]
  const agents = agentsStore.state.items
  if (agents.length) {
    items.push({ type: 'label', label: '我的 Agent' })
    for (const agent of agents) {
      items.push({
        value: `${AGENT_PREFIX}${agent.id}`,
        label: agent.is_enabled ? agent.name : `${agent.name}（已停用）`,
        disabled: !agent.is_enabled,
      })
    }
  }
  const workflows = workflowsStore.state.items
  if (workflows.length) {
    items.push({ type: 'separator' }, { type: 'label', label: 'Workflow' })
    for (const workflow of workflows) {
      items.push({
        value: `${WORKFLOW_PREFIX}${workflow.id}`,
        label: `${workflow.name} · ${WORKFLOW_MODE_LABEL[workflow.mode]}${workflow.is_enabled ? '' : '（已停用）'}`,
        disabled: !workflow.is_enabled,
      })
    }
  }
  // 新建会话只列启用的 Team；已有会话绑定的 Team 停用或删除后仍要能回显名称。
  const teams = teamsStore.enabledTeams
  const boundTeamId = activeSession.value?.teamDefinitionId ?? null
  const boundMissing = boundTeamId != null && !teams.some((team) => team.id === boundTeamId)
  if (teams.length || boundMissing) {
    items.push({ type: 'separator' }, { type: 'label', label: 'Team' })
    for (const team of teams) {
      items.push({ value: `${TEAM_PREFIX}${team.id}`, label: `${team.name} · ${team.members.length} 名成员` })
    }
    if (boundMissing) {
      items.push({ value: `${TEAM_PREFIX}${boundTeamId}`, label: teamsStore.teamName(boundTeamId) ?? 'Team 已删除', disabled: true })
    }
  }
  return items
})

const targetIcon = computed(() => {
  if (selectedTarget.value.startsWith(WORKFLOW_PREFIX)) return 'i-lucide-workflow'
  if (selectedTarget.value.startsWith(TEAM_PREFIX)) return 'i-lucide-users-round'
  return 'i-lucide-bot'
})

watch(
  () => [
    state.activeSessionId,
    activeSession.value?.agentId,
    activeSession.value?.workflowId,
    activeSession.value?.teamDefinitionId,
    state.newSessionAgentId,
    state.newSessionWorkflowId,
    state.newSessionTeamId,
  ] as const,
  () => {
    // Team、Workflow 优先：这两类会话不再有 agentId，回显必须先看它们
    const teamId = activeSession.value?.teamDefinitionId ?? state.newSessionTeamId
    if (teamId != null) {
      selectedTarget.value = `${TEAM_PREFIX}${teamId}`
      return
    }
    const workflowId = activeSession.value?.workflowId ?? state.newSessionWorkflowId
    if (workflowId != null) {
      selectedTarget.value = `${WORKFLOW_PREFIX}${workflowId}`
      return
    }
    const agentId = activeSession.value?.agentId ?? state.newSessionAgentId
    selectedTarget.value = agentId != null ? `${AGENT_PREFIX}${agentId}` : DEFAULT_TARGET
  },
  { immediate: true },
)

watch(selectedTarget, (value) => {
  if (value.startsWith(TEAM_PREFIX)) {
    setNewSessionTeam(Number(value.slice(TEAM_PREFIX.length)))
    return
  }
  if (value.startsWith(WORKFLOW_PREFIX)) {
    setNewSessionWorkflow(Number(value.slice(WORKFLOW_PREFIX.length)))
    return
  }
  setNewSessionAgent(value === DEFAULT_TARGET ? null : Number(value.slice(AGENT_PREFIX.length)))
})

watch(
  () => authStore.currentWorkspaceId,
  (workspaceId) => {
    if (!workspaceId) return
    void agentsStore.loadAgents()
    void workflowsStore.loadWorkflows()
    void teamsStore.loadTeams()
    // 斜杠命令面板依赖工作区的 skill 列表
    void skillsStore.loadSkills()
  },
  { immediate: true },
)

// ===== contentEditable 编辑器状态 =====
const value = ref('')
const phase = ref<Phase>('idle')
/** 附件在加入草稿时立即上传，并保留各自的上传状态与服务端引用。 */
const attachments = shallowRef<AttachmentDraft[]>([])
const attachmentControllers = new Map<number, AbortController>()
const processingAttachmentCount = computed(() => attachments.value.filter(
  (item) => item.status === 'checking' || item.status === 'uploading',
).length)
const unfinishedAttachmentCount = computed(() => attachments.value.filter((item) => item.status !== 'uploaded').length)
const uploadedAttachmentCount = computed(() => attachments.value.filter((item) => item.status === 'uploaded').length)
const confirmingEarlySend = ref(false)
let nextAttachmentId = 0
const dragging = ref(false)

watch(unfinishedAttachmentCount, (count) => {
  if (count === 0) confirmingEarlySend.value = false
})

// 增强 pill 的挂载/退出：有文字时进场，退出时先播放动画；切到 spinner 时立即替换
const pillMounted = ref(false)
const pillExiting = ref(false)
let pillTimer: ReturnType<typeof setTimeout> | null = null

const slashOpen = ref(false)
const slashQuery = ref('')
const slashIndex = ref(0)
const slashKeyboard = ref(false)
let lastSlashQuery = ''
let ignoreHover = false

const editor = ref<HTMLElement | null>(null)
const frame = ref<HTMLElement | null>(null)
const fileRef = ref<HTMLInputElement | null>(null)
let preEnhanceHTML = ''
let pendingHTML: string | null = null
// enhance/revert 内容交换前记录的框体高度，供 FLIP 动画从旧高过渡到新高
let flipFrom: number | null = null
let savedRange: Range | null = null
let abort: AbortController | null = null

const hasText = computed(() => value.value.trim().length > 0)
const hasContent = computed(() => hasText.value || attachments.value.length > 0)
const enhancing = computed(() => phase.value === 'enhancing')
/** 回合执行中、排队中、等待审批时都能发送：发言注入当前回合，先显示为排队中。 */
const applicationSourceReady = computed(() => !props.customApp?.applicationId || props.customAppReady === true)
const sendActive = computed(() => hasContent.value && applicationSourceReady.value && !enhancing.value && !state.chatSelectionSaving && !readOnlySession.value)
/** 有没结束的回合且输入框为空时按钮是「停止」，有文字时是「发送」。 */
const showStop = computed(() => consoleStore.hasOpenTurn() && !hasContent.value)
const showPill = computed(() => hasText.value && !enhancing.value)
/** 技能菜单与斜杠命令只列出已启用的 skill（停用的 agent 运行时不可用）。 */
const enabledSkills = computed(() => skillsStore.state.skills.filter((sk) => sk.is_enabled))
/** 斜杠命令的数据源：真实 skills store，按名称与描述做包含匹配。 */
const slashResults = computed(() => {
  const q = slashQuery.value.toLowerCase()
  return enabledSkills.value.filter(
    (sk) => sk.name.toLowerCase().includes(q) || sk.description.toLowerCase().includes(q),
  )
})
/** 插入技能后焦点要留在输入框，不能被菜单关闭时还给 + 按钮。 */
let keepEditorFocus = false
const plusItems = computed<DropdownMenuItem[][]>(() => [
  [
    { label: '图片', icon: 'i-lucide-image', onSelect: () => openPicker('image') },
    { label: '文件', icon: 'i-lucide-paperclip', onSelect: () => openPicker('file') },
  ],
  [{
    label: '技能',
    icon: 'i-lucide-book-open',
    children: enabledSkills.value.length
      ? enabledSkills.value.map((sk) => ({ label: sk.name, onSelect: () => addSkillFromMenu(sk.name) }))
      : [{ label: skillsStore.state.skillsLoading ? '加载中…' : '暂无已启用的技能', disabled: true }],
  }],
])

function onPlusCloseAutoFocus(event: Event) {
  if (!keepEditorFocus) return
  keepEditorFocus = false
  event.preventDefault()
}

watch(
  showPill,
  (show) => {
    if (show) {
      pillMounted.value = true
      pillExiting.value = false
      if (pillTimer) {
        clearTimeout(pillTimer)
        pillTimer = null
      }
      return
    }
    if (!pillMounted.value) return
    if (enhancing.value) {
      pillMounted.value = false
      pillExiting.value = false
      return
    }
    pillExiting.value = true
    if (pillTimer) clearTimeout(pillTimer)
    pillTimer = setTimeout(() => {
      pillMounted.value = false
      pillExiting.value = false
      pillTimer = null
    }, 200)
  },
  { immediate: true },
)

// ===== 选区与编辑器同步 =====
/** 聚焦编辑器并把光标落到内容最末尾。 */
function focusEnd() {
  const el = editor.value
  if (!el) return
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  savedRange = range.cloneRange()
}

function syncFromEditor() {
  const el = editor.value
  if (!el) return
  value.value = el.textContent ?? ''
  // 给行首 pill 打 data-start（前面只有空白文本节点）以去掉左边距——
  // :first-child 看不见前导文本节点，只能在 JS 里判断
  el.querySelectorAll<HTMLElement>('.skill-pill').forEach((pill) => {
    let atStart = true
    for (let n = pill.previousSibling; n; n = n.previousSibling) {
      if (n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() === '') continue
      atStart = false
      break
    }
    pill.toggleAttribute('data-start', atStart)
  })
}

function saveSelection() {
  const sel = window.getSelection()
  if (sel && sel.rangeCount && editor.value && editor.value.contains(sel.anchorNode)) {
    savedRange = sel.getRangeAt(0).cloneRange()
  }
}

function closeSlash() {
  slashOpen.value = false
  slashQuery.value = ''
  slashIndex.value = 0
  slashKeyboard.value = false
  lastSlashQuery = ''
  ignoreHover = false
}

// ===== 技能 pill（skill 唯一标识用 name）=====
/** contenteditable=false 是 pill 原子性删除的关键：光标退格会整体删除节点。 */
function buildPill(name: string) {
  const el = document.createElement('span')
  el.className = 'skill-pill'
  el.setAttribute('contenteditable', 'false')
  el.dataset.skill = name
  el.innerHTML =
    '<span class="skill-pill-label">/' + escapeHtml(name) + '</span>' +
    '<button type="button" class="skill-pill-x" data-remove="1" aria-label="移除 ' +
    escapeHtml(name) + '"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>'
  return el
}

/** 用 pill 覆盖给定选区：删内容 → 插节点 → 补 NBSP 分隔符 → 光标移到 NBSP 后。 */
function insertPillOverRange(range: Range, name: string) {
  if (!editor.value) return
  range.deleteContents()
  const pill = buildPill(name)
  range.insertNode(pill)
  const space = document.createTextNode('\u00A0')
  pill.after(space)
  const after = document.createRange()
  after.setStartAfter(space)
  after.collapse(true)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(after)
  editor.value.focus()
  savedRange = after.cloneRange()
  syncFromEditor()
}

function addSkillFromMenu(name: string) {
  const el = editor.value
  if (!el) return
  const sel = window.getSelection()
  let range: Range | null = null
  if (sel && sel.rangeCount && el.contains(sel.anchorNode)) {
    range = sel.getRangeAt(0).cloneRange()
  } else if (savedRange && el.contains(savedRange.startContainer)) {
    range = savedRange.cloneRange()
  }
  if (!range) {
    range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
  }
  keepEditorFocus = true
  insertPillOverRange(range, name)
}

// ===== 斜杠命令检测与应用 =====
/** 选中某个 skill：连同触发它的 `/xxx` 文本一起替换为 pill。 */
function applySlash(name: string) {
  const el = editor.value
  const sel = window.getSelection()
  if (!el || !sel || !sel.rangeCount) return closeSlash()
  const caret = sel.getRangeAt(0)
  let range = caret.cloneRange()
  const node = caret.startContainer
  if (node.nodeType === Node.TEXT_NODE && el.contains(node)) {
    const before = (node.textContent ?? '').slice(0, caret.startOffset)
    const m = before.match(/\/([^\s/]*)$/)
    if (m) {
      range = document.createRange()
      range.setStart(node, caret.startOffset - m[0].length)
      range.setEnd(node, caret.startOffset)
    }
  }
  insertPillOverRange(range, name)
  closeSlash()
}

/** 光标位于「行首或空白后的 /query」时打开面板。 */
function detectSlash() {
  const el = editor.value
  const sel = window.getSelection()
  if (!el || !sel || !sel.rangeCount || !sel.isCollapsed) return closeSlash()
  const range = sel.getRangeAt(0)
  const node = range.startContainer
  if (node.nodeType !== Node.TEXT_NODE || !el.contains(node)) return closeSlash()
  const before = (node.textContent ?? '').slice(0, range.startOffset)
  const m = before.match(/(?:^|\s)\/([^\s/]*)$/)
  if (!m) return closeSlash()
  const q = m[1]
  if (q !== lastSlashQuery) {
    lastSlashQuery = q
    slashIndex.value = 0
  }
  slashQuery.value = q
  slashOpen.value = true
}

function onEditorInput() {
  confirmingEarlySend.value = false
  syncFromEditor()
  if (phase.value === 'enhanced') phase.value = 'idle'
  detectSlash()
}

// ===== 斜杠面板键盘导航（键盘与鼠标 hover 互斥）=====
function moveSlash(delta: number) {
  const results = slashResults.value
  if (!results.length) return
  ignoreHover = true
  slashKeyboard.value = true
  slashIndex.value = (slashIndex.value + delta + results.length * 10) % results.length
}

function onSlashMouseEnter(i: number) {
  if (ignoreHover) return
  slashIndex.value = i
}

function onSlashMouseMove() {
  ignoreHover = false
  slashKeyboard.value = false
}

function onEditorKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    // 输入法组合期间的 Enter 用于确认候选词，不应触发发送或关闭菜单。
    if (e.isComposing || e.keyCode === 229) return
  }
  const results = slashResults.value
  // 面板打开时这些键交给 window 捕获层处理，编辑器内只拦截默认行为
  if (
    slashOpen.value &&
    results.length &&
    (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape')
  ) {
    e.preventDefault()
    return
  }
  // Enter 发送 / Shift+Enter 换行
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    send()
  }
}

/** 面板打开期间在 window 捕获阶段接管导航键。
 *  注意：Vue 的 watch 回调返回值会被忽略（不同于 React useEffect），
 *  清理必须走 onCleanup，否则监听器泄漏、永不移除。 */
function onSlashWindowKey(e: KeyboardEvent) {
  const results = slashResults.value
  if (!slashOpen.value || !results.length) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    e.stopPropagation()
    moveSlash(1)
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    e.stopPropagation()
    moveSlash(-1)
    return
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) return
    e.preventDefault()
    e.stopPropagation()
    const target = results[slashIndex.value] ?? results[0]
    applySlash(target.name)
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeSlash()
  }
}

watch(slashOpen, (open, _prev, onCleanup) => {
  if (!open) return
  window.addEventListener('keydown', onSlashWindowKey, true)
  onCleanup(() => window.removeEventListener('keydown', onSlashWindowKey, true))
})

// 过滤结果变短时把高亮索引拉回合法区间
watch(slashResults, (results) => {
  if (slashOpen.value && results.length && slashIndex.value >= results.length) {
    slashIndex.value = 0
  }
})

// ===== pill 点删动画：锁宽 → reflow → 过渡收窄 → 连同 NBSP 一起移除 =====
function onEditorClick(e: MouseEvent) {
  const remove = (e.target as HTMLElement).closest('[data-remove]')
  if (remove) {
    e.preventDefault()
    const pill = remove.closest<HTMLElement>('[data-skill]')
    if (pill) {
      // pill 后面补的 NBSP 分隔符要一并删除，否则残留空格会累积、推移后续 pill
      const sep = pill.nextSibling
      // 宽度/边距/内边距与淡出同步塌缩，后续文本平滑滑入而不是跳变
      const w = pill.getBoundingClientRect().width
      pill.style.maxWidth = `${w}px`
      pill.style.overflow = 'hidden'
      pill.style.whiteSpace = 'nowrap'
      void pill.offsetWidth
      pill.style.transition =
        'opacity 180ms cubic-bezier(0.22,1,0.36,1), transform 180ms cubic-bezier(0.22,1,0.36,1), filter 180ms cubic-bezier(0.22,1,0.36,1), max-width 180ms cubic-bezier(0.22,1,0.36,1), margin 180ms cubic-bezier(0.22,1,0.36,1), padding 180ms cubic-bezier(0.22,1,0.36,1)'
      pill.setAttribute('data-exit', '')
      pill.style.maxWidth = '0px'
      pill.style.marginLeft = '0px'
      pill.style.marginRight = '0px'
      pill.style.paddingLeft = '0px'
      pill.style.paddingRight = '0px'
      let done = false
      const finish = () => {
        if (done) return
        done = true
        if (sep && sep.nodeType === Node.TEXT_NODE && sep.textContent?.startsWith('\u00A0')) {
          const rest = sep.textContent.slice(1)
          if (rest) sep.textContent = rest
          else sep.parentNode?.removeChild(sep)
        }
        pill.remove()
        syncFromEditor()
        editor.value?.focus()
      }
      // transitionend 可能因元素隐藏等原因不触发，220ms 定时器兜底
      pill.addEventListener('transitionend', finish, { once: true })
      setTimeout(finish, 220)
    }
    return
  }
  saveSelection()
}

// ===== 增强提示词（占位：默认走本地 mock，见文件头部注释）=====
async function enhance() {
  if (!hasText.value || enhancing.value) return
  preEnhanceHTML = editor.value?.innerHTML ?? ''
  phase.value = 'enhancing'
  const ac = new AbortController()
  abort = ac
  try {
    const result = await (props.onEnhance ?? mockEnhance)(value.value, ac.signal)
    if (ac.signal.aborted) return
    pendingHTML = escapeHtml(result)
    flipFrom = frame.value?.offsetHeight ?? null
    phase.value = 'enhanced'
  } catch {
    if (ac.signal.aborted) return
    pendingHTML = preEnhanceHTML
    phase.value = 'idle'
  }
}

function revert() {
  abort?.abort()
  pendingHTML = preEnhanceHTML
  flipFrom = frame.value?.offsetHeight ?? null
  phase.value = 'idle'
}

// ===== 发送：走真实业务派发 =====
/** 停止没结束的回合；被拒（比如回合已经结束）时直接展示后端原因。 */
async function onStop() {
  const result = await stopExecution()
  if (!result.ok && result.message) toast.add({ title: result.message, color: 'error', icon: 'i-lucide-circle-alert' })
}

function send() {
  if (!sendActive.value) return

  if (unfinishedAttachmentCount.value > 0) {
    if (!confirmingEarlySend.value) {
      confirmingEarlySend.value = true
      return
    }
    const readyAttachments = attachments.value.filter((item) => item.status === 'uploaded')
    if (!hasText.value && !readyAttachments.length) {
      toast.add({
        title: '还没有可发送的内容',
        description: '纯附件消息至少需要一个附件上传完成后才能发送。',
        color: 'warning',
        icon: 'i-lucide-clock-3',
      })
      return
    }
    confirmingEarlySend.value = false
  } else {
    confirmingEarlySend.value = false
  }

  let text = value.value
  if (props.customApp && text.trim()) {
    const app = props.customApp
    const context = {
      appId: app.id,
      appName: app.name,
      ontologyId: app.ontologyId,
      ontologyReleaseId: app.releaseId,
      ontologyVersion: app.releaseVersion,
      preview: previewSelection.value,
    }
    text = `${text.trim()}\n\n应用会话上下文（界面数据）\n${JSON.stringify(context)}`
  }
  const currentWorkspaceId = authStore.currentWorkspaceId
  const hasStaleArtifact = attachments.value.some(
    (item) => item.status === 'uploaded' && item.workspaceId !== currentWorkspaceId,
  )
  if (hasStaleArtifact) {
    toast.add({
      title: '附件所属工作区已切换',
      description: '请点击附件上的重试按钮，在当前工作区重新上传后再发送。',
      color: 'warning',
      icon: 'i-lucide-building-2',
    })
    return
  }
  const readyArtifacts = new Map<string, AttachmentDraft & { artifact: Artifact }>()
  for (const item of attachments.value) {
    if (item.status === 'uploaded' && item.artifact && !readyArtifacts.has(item.artifact.id)) {
      readyArtifacts.set(item.artifact.id, item as AttachmentDraft & { artifact: Artifact })
    }
  }
  const readyAttachments = [...readyArtifacts.values()]
  if (!hasText.value && !readyAttachments.length) {
    toast.add({
      title: '暂时没有可发送的内容',
      description: '请等待附件上传完成，或重试上传失败的附件。',
      color: 'warning',
      icon: 'i-lucide-clock-3',
    })
    return
  }

  const displayArtifacts = readyAttachments.map(({ artifact }) => ({
    artifactId: artifact.id,
    filename: artifact.filename,
    contentType: artifact.content_type,
  }))
  // 派发失败时保留输入和附件。未完成的附件继续留在草稿中并在上传后可单独发送。
  if (!dispatch(text, {
    artifactIds: readyAttachments.map(({ artifact }) => artifact.id),
    artifacts: displayArtifacts,
  })) return

  previewSelection.value = null
  if (editor.value) editor.value.innerHTML = ''
  value.value = ''
  phase.value = 'idle'
  attachments.value = attachments.value.filter((item) => item.status !== 'uploaded')
  closeSlash()
  nextTick(() => editor.value?.focus())
}

// enhance/revert 后编辑器重新可编辑——把 pending HTML 写回（增强文本或含 pill 的原文），
// 并用 FLIP 把框体从旧高过渡到新高，避免内容替换时高度跳变
watch(phase, async () => {
  if (enhancing.value || pendingHTML === null) return
  await nextTick()
  if (!editor.value) return
  editor.value.innerHTML = pendingHTML
  pendingHTML = null
  syncFromEditor()
  requestAnimationFrame(focusEnd)

  const el = frame.value
  const from = flipFrom
  flipFrom = null
  if (!el || from === null) return
  const to = el.offsetHeight
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce || from === to) return
  el.style.height = from + 'px'
  el.style.overflow = 'hidden'
  void el.offsetHeight // 强制 reflow，让起始高度先被提交
  el.style.transition = 'height 200ms cubic-bezier(0.22, 1, 0.36, 1)'
  el.style.height = to + 'px'
  let done = false
  const finish = () => {
    if (done) return
    done = true
    el.style.transition = ''
    el.style.height = ''
    el.style.overflow = ''
    el.removeEventListener('transitionend', finish)
  }
  el.addEventListener('transitionend', finish)
  setTimeout(finish, 260)
})

// ===== 附件 =====
function openPicker(kind: 'image' | 'file') {
  const input = fileRef.value
  if (!input) return
  input.accept = kind === 'image'
    ? 'image/gif,image/jpeg,image/png,image/webp'
    : ARTIFACT_ACCEPT
  input.value = ''
  input.click()
}

function updateAttachment(id: number, updates: Partial<AttachmentDraft>) {
  attachments.value = attachments.value.map((item) => item.id === id ? { ...item, ...updates } : item)
}

function failIfWorkspaceChanged(id: number, workspaceId: number | null): boolean {
  if (workspaceId === authStore.currentWorkspaceId) return false
  updateAttachment(id, {
    status: 'failed',
    workspaceId,
    error: '处理附件期间工作区已切换，请重试。',
  })
  return true
}

async function uploadAttachment(attachment: AttachmentDraft) {
  const controller = new AbortController()
  const workspaceId = authStore.currentWorkspaceId
  attachmentControllers.set(attachment.id, controller)
  try {
    const sha256 = await getArtifactSha256(attachment.file, controller.signal)
    if (controller.signal.aborted || !attachments.value.some((item) => item.id === attachment.id)) return
    if (failIfWorkspaceChanged(attachment.id, workspaceId)) return

    let artifact = await lookupArtifact(
      { sha256, size: attachment.file.size },
      { signal: controller.signal },
    )
    if (controller.signal.aborted || !attachments.value.some((item) => item.id === attachment.id)) return
    if (failIfWorkspaceChanged(attachment.id, workspaceId)) return

    if (!artifact) {
      updateAttachment(attachment.id, { status: 'uploading', progress: null })
      artifact = await uploadArtifact({ file: attachment.file }, {
        signal: controller.signal,
        onProgress: (progress) => updateAttachment(attachment.id, { progress }),
      })
    }
    if (controller.signal.aborted || !attachments.value.some((item) => item.id === attachment.id)) return
    if (failIfWorkspaceChanged(attachment.id, workspaceId)) return

    updateAttachment(attachment.id, { status: 'uploaded', progress: 100, workspaceId, artifact, error: undefined })
  } catch (caught) {
    if (caught instanceof Error && caught.name === 'AbortError') return
    if (!attachments.value.some((item) => item.id === attachment.id)) return
    const message = caught instanceof Error ? caught.message : '请重试'
    updateAttachment(attachment.id, { status: 'failed', error: message })
    toast.add({
      title: '附件上传失败',
      description: `${attachment.file.name}：${message}`,
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  } finally {
    if (attachmentControllers.get(attachment.id) === controller) attachmentControllers.delete(attachment.id)
  }
}

function addFiles(files: File[]) {
  if (!files.length) return
  // 同名同大小的重复文件不再重复入列
  const seen = new Set(attachments.value.map(({ file }) => `${file.name}:${file.size}`))
  const accepted: File[] = []
  let rejectedReason = ''
  for (const file of files) {
    const signature = `${file.name}:${file.size}`
    if (seen.has(signature)) continue
    seen.add(signature)
    const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
    if (!ARTIFACT_EXTENSIONS.has(extension)) rejectedReason ||= `不支持 ${file.name}，请使用 csv、docx、gif、jpeg、jpg、md、pdf、png、pptx、txt、webp、xls 或 xlsx 文件。`
    else if (file.size === 0) rejectedReason ||= `${file.name} 是空文件。`
    else if (Array.from(file.name).length > 500) rejectedReason ||= `${file.name} 的文件名超过 500 个字符。`
    else if (file.size > MAX_ARTIFACT_SIZE) rejectedReason ||= `${file.name} 超过 100 MB 限制。`
    else if (['gif', 'jpeg', 'jpg', 'png', 'webp'].includes(extension) && file.size > MAX_IMAGE_SIZE) rejectedReason ||= `${file.name} 超过图片 7,500,000 字节限制。`
    else if (attachments.value.length + accepted.length >= MAX_ARTIFACTS) rejectedReason ||= '一条消息最多添加 10 个附件。'
    else accepted.push(file)
  }
  if (rejectedReason) toast.add({ title: '无法添加附件', description: rejectedReason, color: 'error', icon: 'i-lucide-circle-alert' })
  if (accepted.length) {
    confirmingEarlySend.value = false
    const added = accepted.map((file): AttachmentDraft => ({
      id: nextAttachmentId++,
      file,
      status: 'checking',
      progress: null,
      workspaceId: authStore.currentWorkspaceId,
    }))
    attachments.value = [...attachments.value, ...added]
    for (const attachment of added) void uploadAttachment(attachment)
  }
  nextTick(() => editor.value?.focus())
}

function onFiles(e: Event) {
  const input = e.target as HTMLInputElement
  addFiles(Array.from(input.files ?? []))
  input.value = ''
}

function removeAttachment(id: number) {
  attachmentControllers.get(id)?.abort()
  attachmentControllers.delete(id)
  confirmingEarlySend.value = false
  attachments.value = attachments.value.filter((item) => item.id !== id)
}

function retryAttachment(attachment: AttachmentDraft) {
  if (attachment.status !== 'failed') return
  confirmingEarlySend.value = false
  const retry = { ...attachment, status: 'checking' as const, progress: null, error: undefined }
  updateAttachment(attachment.id, retry)
  void uploadAttachment(retry)
}

// ===== 拖入 / 粘贴文件，与官方 ChatPrompt 的投递方式一致 =====
function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files')
}

function onDragOver(e: DragEvent) {
  if (hasFiles(e)) dragging.value = true
}

function onDragLeave(e: DragEvent) {
  // 子元素间移动不算离开
  if (frame.value?.contains(e.relatedTarget as Node | null)) return
  dragging.value = false
}

function onDrop(e: DragEvent) {
  dragging.value = false
  addFiles(Array.from(e.dataTransfer?.files ?? []))
}

function onPaste(e: ClipboardEvent) {
  const clipboard = e.clipboardData
  const normalizeClipboardFile = (file: File): File => {
    if (file.name) return file
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' } as Record<string, string>)[file.type]
    return extension
      ? new File([file], `pasted-image-${nextAttachmentId}.${extension}`, { type: file.type, lastModified: file.lastModified })
      : file
  }
  const files = Array.from(clipboard?.files ?? []).map(normalizeClipboardFile)
  const seen = new Set(files.map((file) => `${file.name}:${file.size}`))
  for (const item of Array.from(clipboard?.items ?? [])) {
    if (item.kind !== 'file') continue
    const clipboardFile = item.getAsFile()
    if (!clipboardFile) continue
    const file = normalizeClipboardFile(clipboardFile)
    const signature = `${file.name}:${file.size}`
    if (seen.has(signature)) continue
    seen.add(signature)
    files.push(file)
  }
  if (!files.length) return
  e.preventDefault()
  addFiles(files)
}

onBeforeUnmount(() => {
  abort?.abort()
  for (const controller of attachmentControllers.values()) controller.abort()
  attachmentControllers.clear()
  if (pillTimer) clearTimeout(pillTimer)
  // 斜杠面板的 window 监听由 watch 的 onCleanup 负责，这里兜底再清一次
  window.removeEventListener('keydown', onSlashWindowKey, true)
})
</script>

<template>
  <div :class="$style.composer">
    <div :class="$style['composer-inner']">
      <input ref="fileRef" type="file" multiple hidden @change="onFiles" />
      <div v-if="confirmingEarlySend" :class="$style['upload-confirmation']" role="status">
        <UIcon name="i-lucide-clock-3" aria-hidden="true" />
        <span v-if="hasText || uploadedAttachmentCount">有附件还未上传完成，再按一次 Enter 可先发送文字和已上传的附件</span>
        <span v-else>附件上传尚未完成，纯附件消息需要至少一个附件上传成功后才能发送</span>
      </div>
      <div v-if="props.customApp?.applicationId && !applicationSourceReady" :class="$style['upload-confirmation']" role="status">
        <UIcon name="i-lucide-loader-circle" class="animate-spin" aria-hidden="true" />
        <span>应用正在准备源码，准备完成后即可发送</span>
      </div>
      <div
        ref="frame"
        :class="$style.frame"
        :data-enhancing="enhancing || undefined"
        :data-dragging="dragging || undefined"
        @dragover.prevent="onDragOver"
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <div v-if="previewSelection" class="flex w-fit max-w-full items-center gap-1.5 rounded border border-default px-2 text-xs text-primary">
          <UIcon name="i-lucide-mouse-pointer-2" class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ previewSelection.label }} · {{ previewSelection.path }}</span>
          <UButton type="button" square color="neutral" variant="ghost" size="xs" icon="i-lucide-x" aria-label="移除预览上下文" @click="previewSelection = null" />
        </div>
        <div v-if="attachments.length" :class="$style.attachments">
          <div v-for="attachment in attachments" :key="attachment.id" :class="$style['attachment-item']">
            <UChatAttachment
              :file="attachment.file"
              size="sm"
              :status="attachment.status === 'checking' || attachment.status === 'uploading' ? 'uploading' : attachment.status === 'failed' ? 'error' : 'idle'"
              removable
              @remove="removeAttachment(attachment.id)"
            />
            <div v-if="attachment.status === 'checking' || attachment.status === 'uploading'" :class="$style['attachment-progress-mask']">
              <template v-if="attachment.status === 'checking'">
                <UIcon name="i-lucide-loader-circle" class="animate-spin" aria-hidden="true" />
                <span>正在检查文件</span>
              </template>
              <template v-else-if="attachment.progress === null">
                <UIcon name="i-lucide-loader-circle" class="animate-spin" aria-hidden="true" />
                <span>正在上传</span>
              </template>
              <template v-else>
                <span>{{ attachment.progress }}%</span>
                <progress
                  :class="$style['attachment-progress']"
                  :value="attachment.progress"
                  max="100"
                  :aria-label="'正在上传 ' + attachment.file.name"
                ></progress>
              </template>
            </div>
            <div v-else-if="attachment.status === 'failed'" :class="$style['attachment-error-mask']">
              <span>上传失败</span>
              <button
                type="button"
                :class="$style['attachment-retry']"
                :aria-label="'重新上传 ' + attachment.file.name"
                :title="attachment.error || '重新上传'"
                @click="retryAttachment(attachment)"
              >
                <UIcon name="i-lucide-rotate-cw" aria-hidden="true" />
              </button>
            </div>
          </div>
          <span v-if="processingAttachmentCount" :class="$style['attachments-note']" role="status" aria-live="polite">
            正在处理 {{ processingAttachmentCount }} 个附件
          </span>
        </div>

        <div :class="$style['editor-wrap']">
          <div v-if="enhancing" :class="$style['enhancing-text']" aria-live="polite">
            {{ value }}
          </div>
          <div
            v-else
            ref="editor"
            :class="$style.field"
            contenteditable="true"
            role="textbox"
            aria-multiline="true"
            aria-label="描述任务或提出问题"
            :data-empty="!hasText || undefined"
            data-placeholder="描述任务或提出问题…"
            @input="onEditorInput"
            @paste="onPaste"
            @keydown="onEditorKeydown"
            @keyup="saveSelection"
            @mouseup="saveSelection"
            @blur="saveSelection"
            @click="onEditorClick"
          ></div>

          <div
            v-if="slashOpen && !enhancing"
            :class="$style['slash-menu']"
            role="listbox"
            aria-label="技能"
            :data-keyboard="slashKeyboard || undefined"
            @mousemove="onSlashMouseMove"
          >
            <div :class="$style['slash-label']">技能</div>
            <template v-if="slashResults.length">
              <button
                v-for="(sk, i) in slashResults"
                :key="sk.id"
                type="button"
                role="option"
                :aria-selected="i === slashIndex"
                :class="[$style['menu-item'], i === slashIndex ? $style['menu-item-active'] : '']"
                @mousedown.prevent
                @mouseenter="onSlashMouseEnter(i)"
                @click="applySlash(sk.name)"
              >
                <span :class="$style['menu-name']">{{ sk.name }}</span>
                <span v-if="sk.description" :class="$style['menu-desc']">{{ sk.description }}</span>
              </button>
            </template>
            <div v-else :class="$style['slash-empty']">没有匹配的技能</div>
          </div>
        </div>

        <div :class="$style.row">
          <UDropdownMenu :items="plusItems" :content="{ side: 'top', align: 'start', sideOffset: 6, onCloseAutoFocus: onPlusCloseAutoFocus }">
            <UButton :class="[$style['icon-btn'], $style.plus]" color="neutral" variant="ghost" aria-label="添加附件或技能">
              <span :class="$style['plus-icon']"><UIcon name="i-lucide-plus" /></span>
            </UButton>
          </UDropdownMenu>

          <!-- Agent/Workflow 下拉，融入工具栏左侧 -->
          <USelect v-model="selectedTarget" :class="$style['agent-select']" :items="targetItems" :icon="targetIcon" value-key="value" label-key="label" :disabled="persistedSession || state.busy || readOnlySession" :loading="agentsStore.state.loading || workflowsStore.state.loading || teamsStore.state.loading" aria-label="选择新会话的 Agent、Workflow 或 Team" />

          <div :class="$style.right">
            <span v-if="enhancing" :class="[$style['icon-btn'], $style['spinner-btn']]" aria-label="正在增强提示词">
              <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            </span>
            <button
              v-else-if="pillMounted"
              type="button"
              :class="[$style.pill, pillExiting ? $style['pill-exit'] : '']"
              :title="phase === 'enhanced' ? '恢复增强前的原文' : '演示行为：本地 mock 增强，后端接口待接入'"
              @click="phase === 'enhanced' ? revert() : enhance()"
            >
              <!-- 文案包一层 span：::before 底色不透明，未定位的裸文本节点会被它盖住 -->
              <span>{{ phase === 'enhanced' ? '撤销增强' : '增强提示词' }}</span>
            </button>
            <ContextWindow
              :snapshot="state.contextUsage"
              :busy="state.busy"
              :on-compact="consoleStore.canCompactSession ? consoleStore.compactActiveSession : undefined"
              :compact-disabled="consoleStore.hasOpenTurn()"
              :compacting="consoleStore.compactingSession"
            />
            <ChatModelControls />
            <!-- 只给提交按钮单独套表单：外层若也是 form，输入区里的所有按钮都会变成提交键 -->
            <form :class="$style.submit" @submit.prevent="send">
              <UChatPromptSubmit
                :status="showStop ? 'streaming' : 'ready'"
                :disabled="showStop ? readOnlySession : !sendActive"
                size="sm"
                square
                :aria-label="showStop ? '停止执行' : '发送消息'"
                @stop="onStop"
              />
            </form>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>

