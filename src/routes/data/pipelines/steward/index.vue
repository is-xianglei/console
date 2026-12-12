<script setup lang="ts">
import { useDocumentVisibility, useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { Pipeline, StewardArtifact, StewardConversationDTO, StewardPipeline, StewardStatus } from '@/interfaces/data-integration/model'
import { useChatModelsStore } from '@/stores/chat-models'
import EditWizard from '../components/edit-wizard/index.vue'
import { usePipelineToast } from '../use-pipeline-toast'
import BrowserCollaboration from './components/browser-collaboration/index.vue'
import type { BrowserDisplayMode } from './components/browser-collaboration/browser-model'
import ConversationTimeline from './components/conversation-timeline/index.vue'
import ManagedPipelinesPanel from './components/managed-pipelines-panel/index.vue'
import SessionHistoryPopover from './components/session-history-popover/index.vue'
import StewardComposer from './components/steward-composer/index.vue'
import WorkspaceModal from './components/workspace-modal/index.vue'
import {
  CHAT_WIDTH_DEFAULT,
  CHAT_WIDTH_MAX,
  CHAT_WIDTH_MIN,
  RECORDS_POLL_MS,
  STEWARD_SERVICE_PENDING_TEXT,
  STEWARD_SERVICE_PENDING_TIP,
  badgeCount,
  buildStewardTimeline,
  chatWidthFromPointer,
  clampChatWidth,
  errorText,
  orchestrablePipelines,
  queryRecordId,
  stewardN8nReady,
  stewardN8nWarning,
  type StewardChatMessage,
  type StewardPendingUpload,
} from './steward-model'

/**
 * 数据管家：左侧对话（标题栏 + 时间线 + 输入区），右侧可编排流水线面板；宽屏（≥1280px）左右并排、中间可拖动分隔条（30%～78%，默认 58%），
 * 窄屏上下堆叠。顶部按 /steward/status 显示 n8n 不可用提示，并固定显示「对话服务尚未接入」提示。
 * 只做界面：发送、会话记录、会话文件、实时浏览器的后端尚未提供，相关按钮置灰或只给空态；右侧面板接真实数据
 * （GET /pipelines 筛出可编排的 n8n 流水线，可见时每 10 秒静默刷新），编辑走 D3 的编辑向导。?record=<流水线 ID> 预选并展开该流水线。
 */
defineOptions({ name: 'DataPipelineStewardPage' })

/** 可编排流水线一次最多取 100 条（GET /pipelines 分页上限）。 */
const RECORDS_PAGE_SIZE = 100
/** 模型下拉「默认模型」的值：Select 不接受空串。 */
const MODEL_DEFAULT = '__none__'

const route = useRoute()
const toast = usePipelineToast()
const visibility = useDocumentVisibility()
const isWide = useMediaQuery('(min-width: 1280px)')
const chatModels = useChatModelsStore()

// ===== n8n 状态 =====
const status = ref<StewardStatus | null>(null)
const n8nReady = computed(() => stewardN8nReady(status.value))
const n8nWarning = computed(() => stewardN8nWarning(status.value))
const n8nApiUrl = computed(() => status.value?.n8n.api_url ?? '')

async function loadStatus() {
  try {
    status.value = await pipelinesApi.getStewardStatus()
  } catch {
    status.value = null
  }
}

// ===== 对话（纯前端状态；发送等接口未接入） =====
const messages = ref<StewardChatMessage[]>([])
const files = ref<StewardArtifact[]>([])
const uploads = ref<StewardPendingUpload[]>([])
const conversationId = ref<string | null>(null)
const conversations = ref<StewardConversationDTO[]>([])
const input = ref('')
const busy = ref(false)
const webSearch = ref(false)
const modelId = ref(MODEL_DEFAULT)
const historyOpen = ref(false)
const showFiles = ref(false)
const browserDisplay = ref<BrowserDisplayMode>('closed')
const timeline = computed(() => buildStewardTimeline(messages.value, files.value, uploads.value))

const modelItems = computed(() => [
  { label: '默认模型', value: MODEL_DEFAULT },
  ...(chatModels.capabilities?.models ?? []).map((model) => ({ label: model.display_name || model.model_name, value: model.provider_id })),
])

/** 新建会话：只清空本地状态（照参考 resetChat）。 */
function resetChat() {
  conversationId.value = null
  messages.value = []
  files.value = []
  uploads.value = []
  historyOpen.value = false
}

/** 发送：对话接口未接入，按钮已置灰，这里只兜住 Enter。 */
function send() {
  // 后端接上后在这里调用 POST /steward/chat（SSE）
}

// ===== 可编排流水线 =====
const records = ref<StewardPipeline[]>([])
const recordsLoading = ref(true)
const initialRecordId = queryRecordId(route.query.record)
const expandedId = ref<string | null>(initialRecordId)
const selectedRecordId = ref<string | null>(initialRecordId)
const editTarget = ref<Pipeline | null>(null)
let recordsRequest = 0

/** silent：后台轮询不切加载态、失败也不清空面板，避免闪烁（照参考）。 */
async function loadRecords(silent = false) {
  const current = ++recordsRequest
  if (!silent) recordsLoading.value = true
  try {
    const page = await pipelinesApi.listPipelinePage({ engine: 'n8n', enabled: false, page: 1, page_size: RECORDS_PAGE_SIZE })
    if (current !== recordsRequest) return
    records.value = orchestrablePipelines(Array.isArray(page.items) ? page.items : [])
  } catch {
    if (current === recordsRequest && !silent) records.value = []
  } finally {
    if (current === recordsRequest && !silent) recordsLoading.value = false
  }
}

// 选中的目标流水线不在列表里（已发布、已启用、已删除）时取消选中（照参考）
watch([records, recordsLoading], () => {
  if (selectedRecordId.value && !recordsLoading.value && !records.value.some((record) => record.id === selectedRecordId.value)) {
    selectedRecordId.value = null
  }
})

function selectRecord(recordId: string) {
  selectedRecordId.value = recordId
  expandedId.value = recordId
}

function refreshPanel() {
  void loadRecords()
  void loadStatus()
}

async function openWizard(pipelineId: number) {
  try {
    editTarget.value = await pipelinesApi.getPipeline(pipelineId)
  } catch (caught) {
    toast.error('流水线加载失败', errorText(caught, '请稍后重试。'))
  }
}

function onWizardSaved() {
  void loadRecords()
  void loadStatus()
}

// ===== 轮询：可见时每 10 秒静默刷新，上一轮完成后再排下一轮；切回可见立即刷新一次 =====
let pollTimer: ReturnType<typeof setTimeout> | undefined
let alive = true

function schedulePoll() {
  pollTimer = setTimeout(async () => {
    if (!alive) return
    if (visibility.value === 'visible') await loadRecords(true)
    if (alive) schedulePoll()
  }, RECORDS_POLL_MS)
}

watch(visibility, (state) => {
  if (state === 'visible') void loadRecords(true)
})

// ===== 分隔条（仅宽屏） =====
const chatWidth = ref(CHAT_WIDTH_DEFAULT)
const container = ref<HTMLDivElement | null>(null)
const chatStyle = computed(() => (isWide.value ? { width: `${chatWidth.value}%` } : undefined))

function startResize(event: PointerEvent) {
  event.preventDefault()
  const element = container.value
  if (!element) return
  const onMove = (moveEvent: PointerEvent) => {
    const rect = element.getBoundingClientRect()
    chatWidth.value = chatWidthFromPointer(moveEvent.clientX, rect.left, rect.width, chatWidth.value)
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'
}

function onSplitKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  chatWidth.value = clampChatWidth(chatWidth.value + (event.key === 'ArrowLeft' ? -2 : 2))
}

// ===== 会话文件、实时浏览器 =====
function openBrowser() {
  browserDisplay.value = 'modal'
}

onMounted(() => {
  void loadStatus()
  void loadRecords()
  if (!chatModels.loaded && !chatModels.loading) void chatModels.load()
  schedulePoll()
})

onBeforeUnmount(() => {
  alive = false
  recordsRequest += 1
  if (pollTimer !== undefined) clearTimeout(pollTimer)
})
</script>

<template>
  <main :class="$style.page">
    <UAlert v-if="n8nWarning" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="n8nWarning" :class="$style.alert" />
    <UAlert color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="STEWARD_SERVICE_PENDING_TEXT" :class="$style.alert" />

    <div ref="container" :class="$style.split">
      <section :class="$style.chat" :style="chatStyle" aria-label="数据管家对话">
        <div :class="$style.chatHead">
          <h2 :class="$style.chatTitle">
            <span :class="$style.chatIcon"><UIcon name="i-lucide-sparkles" /></span>
            数据管家
          </h2>
          <div :class="$style.chatActions">
            <USelect
              v-model="modelId"
              :items="modelItems"
              aria-label="选择数据管家对话模型"
              title="对话模型"
              :class="$style.modelSelect"
            />
            <UChip :show="files.length > 0" :text="badgeCount(files.length)" size="3xl" color="primary">
              <UButton
                icon="i-lucide-folder-open"
                color="primary"
                variant="soft"
                square
                title="查看会话文件"
                aria-label="查看会话文件"
                @click="showFiles = true"
              />
            </UChip>
            <UButton
              icon="i-lucide-monitor"
              color="info"
              variant="soft"
              square
              :title="browserDisplay === 'pip' ? '恢复实时浏览器大窗口' : '打开实时浏览器'"
              :aria-label="browserDisplay === 'pip' ? '恢复实时浏览器大窗口' : '打开实时浏览器'"
              @click="openBrowser"
            />
            <SessionHistoryPopover
              v-model:open="historyOpen"
              :items="conversations"
              :current-id="conversationId"
              actions-disabled
              empty-description="新建会话后，可随时回到之前的数据采集与流水线编排过程。"
              @create="resetChat"
            >
              <UButton
                icon="i-lucide-history"
                color="neutral"
                :variant="historyOpen ? 'subtle' : 'soft'"
                square
                title="查看会话记录"
                aria-label="查看会话记录"
                :class="$style.historyButton"
              />
            </SessionHistoryPopover>
          </div>
        </div>

        <div :class="$style.timeline">
          <ConversationTimeline
            :timeline="timeline"
            :busy="busy"
            suggestions-disabled
            :disabled-tip="STEWARD_SERVICE_PENDING_TIP"
          />
        </div>

        <StewardComposer
          v-model:input="input"
          v-model:web-search="webSearch"
          :records="records"
          :records-loading="recordsLoading"
          :selected-record-id="selectedRecordId"
          :messages="messages"
          :busy="busy"
          :n8n-ready="n8nReady"
          :send-disabled-reason="STEWARD_SERVICE_PENDING_TIP"
          :attach-disabled-reason="STEWARD_SERVICE_PENDING_TIP"
          @select-record="selectRecord"
          @clear-record="selectedRecordId = null"
          @send="send"
        />
      </section>

      <div
        v-if="isWide"
        :class="$style.handle"
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        aria-label="调整对话区与可编排流水线面板宽度"
        :aria-valuenow="Math.round(chatWidth)"
        :aria-valuemin="CHAT_WIDTH_MIN"
        :aria-valuemax="CHAT_WIDTH_MAX"
        @pointerdown="startResize"
        @keydown="onSplitKeydown"
      >
        <span :class="$style.handleBar" />
      </div>

      <ManagedPipelinesPanel
        :class="$style.side"
        :records="records"
        :loading="recordsLoading"
        :expanded-id="expandedId"
        :n8n-api-url="n8nApiUrl"
        @expand="(id: string | null) => { expandedId = id }"
        @refresh="refreshPanel"
        @open-wizard="openWizard"
      />
    </div>

    <EditWizard v-if="editTarget" :key="editTarget.id" :pipeline="editTarget" @close="editTarget = null" @saved="onWizardSaved" />
    <WorkspaceModal v-if="showFiles" :files="files" :disabled-reason="STEWARD_SERVICE_PENDING_TIP" @close="showFiles = false" />
    <BrowserCollaboration
      v-if="browserDisplay !== 'closed'"
      :mode="browserDisplay"
      :disabled-reason="STEWARD_SERVICE_PENDING_TIP"
      @minimize="browserDisplay = 'pip'"
      @restore="browserDisplay = 'modal'"
      @close="browserDisplay = 'closed'"
    />
  </main>
</template>

<style module src="./index.module.css"></style>
