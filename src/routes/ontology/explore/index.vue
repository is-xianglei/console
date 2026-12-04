<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useToast } from '@nuxt/ui/composables'
import { useRoute, useRouter } from 'vue-router'
import { useUnsavedGuard } from '@/hooks/useFormHelpers'
import {
  createExplorationSession,
  getExplorationSession,
  listExplorationSessions,
} from '@/http/ontology/exploration'
import type { ExplorationSessionDetail } from '@/interfaces/ontology/exploration'
import { useConsoleStore } from '@/stores/console'
import CanvasPanel from './components/canvas-panel/index.vue'
import ChatPanel from './components/chat-panel/index.vue'
import DocumentPanel from './components/document-panel/index.vue'
import GateBar from './components/gate-bar/index.vue'
import GateDrawer from './components/gate-drawer/index.vue'
import ModelPanel from './components/model-panel/index.vue'
import QuestionsDrawer from './components/questions-drawer/index.vue'

const MappingPanel = defineAsyncComponent(() => import('./components/mapping-panel/index.vue'))

defineOptions({ name: 'OntologyExplorePage' })

type View = 'scenario' | 'model' | 'mapping' | 'document'

const views = [
  { value: 'scenario', label: '业务场景', icon: 'i-lucide-layers' },
  { value: 'model', label: '本体模型', icon: 'i-lucide-boxes' },
  { value: 'mapping', label: '数据映射', icon: 'i-lucide-link' },
  { value: 'document', label: '需求文档', icon: 'i-lucide-file-text' },
]
const narrow = useMediaQuery('(max-width: 900px)')
const splitter = ref<{ panelsRef: Array<{ resize: (size: number) => void }> } | null>(null)
const panels = computed(() => [
  { slot: 'workspace', minSize: narrow.value ? 35 : 44, defaultSize: narrow.value ? 54 : 76 },
  { slot: 'conversation', minSize: narrow.value ? 35 : 20, defaultSize: narrow.value ? 46 : 24 },
])

watch(narrow, async (vertical) => {
  await nextTick()
  splitter.value?.panelsRef[0]?.resize(vertical ? 54 : 76)
})

const route = useRoute()
const router = useRouter()
const toast = useToast()
const consoleStore = useConsoleStore()

const loading = ref(false)
const error = ref('')
const detail = ref<ExplorationSessionDetail | null>(null)
const workspaceRevision = ref(0)
const view = ref<View>('scenario')
const modelDirty = ref(false)
const mappingDirty = ref(false)
const questionsOpen = ref(false)
const gateDrawerOpen = ref(false)
const activeGate = ref<string | null>(null)
const leaving = ref(false)
// 统一保护缓存中的工作台，避免隐藏页签的确认弹层互相干扰。
const workspaceDirty = computed(() => !leaving.value && (modelDirty.value || mappingDirty.value))
const { pending: leavePending, confirmLeave, cancelLeave } = useUnsavedGuard(workspaceDirty, {
  navigate: (target) => void router.push(target as Parameters<typeof router.push>[0]),
  onConfirm: () => { leaving.value = true },
})

function openGate(key: string) {
  activeGate.value = key
  gateDrawerOpen.value = true
}

function queryNumber(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value
  const number = Number(raw)
  return Number.isFinite(number) && number > 0 ? number : null
}

const ontologyId = computed(() => queryNumber(route.query.ontologyId))
const versionId = computed(() => queryNumber(route.query.versionId))
const sessionId = computed(() => queryNumber(route.query.sessionId))

async function ensureSession(): Promise<ExplorationSessionDetail> {
  if (ontologyId.value === null) {
    throw new Error('缺少 ontologyId，请从版本演进的草稿行进入在线配置')
  }
  if (sessionId.value !== null) {
    return getExplorationSession(ontologyId.value, sessionId.value)
  }
  if (versionId.value === null) {
    throw new Error('缺少 versionId，请从版本演进的草稿行进入在线配置')
  }
  const existing = await listExplorationSessions(ontologyId.value, versionId.value)
  if (existing.length) {
    return getExplorationSession(ontologyId.value, existing[0].session_id)
  }
  return createExplorationSession(ontologyId.value, {
    draft_version_id: versionId.value,
  })
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const next = await ensureSession()
    detail.value = next
    const loaded = await consoleStore.loadSessions(String(next.session_id))
    if (!loaded) {
      toast.add({ title: '会话消息加载失败，请刷新重试', color: 'error' })
    }
    // 地址补上会话 ID，刷新后仍回到同一个探索会话。
    if (sessionId.value === null) {
      await router.replace({
        name: 'ontology-explore',
        query: { ...route.query, sessionId: String(next.session_id) },
      })
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '业务澄清会话加载失败'
  } finally {
    loading.value = false
  }
}

async function refreshDetail() {
  if (!detail.value) return
  try {
    detail.value = await getExplorationSession(
      detail.value.ontology_id,
      detail.value.session_id,
    )
    workspaceRevision.value += 1
  } catch {
    // 刷新失败不打断对话；下一轮结束还会再试。
  }
}

/** 回合结束后画布已由工具写完，刷新左侧；忙碌期间不反复拉取。 */
watch(
  () => consoleStore.state.busy,
  (busy, wasBusy) => {
    if (wasBusy && !busy) void refreshDetail()
  },
)

function goBack() {
  const id = ontologyId.value
  if (id === null) {
    void router.push({ name: 'ontology-list' })
    return
  }
  void router.push({
    name: 'ontology-detail',
    params: { id },
    query: {
      tab: 'versions',
      ...(versionId.value === null ? {} : { versionId: String(versionId.value) }),
    },
  })
}

onMounted(() => void load())
</script>

<template>
  <main :class="$style.page">
    <header :class="$style.header">
      <UButton
        icon="i-lucide-arrow-left"
        label="返回版本演进"
        color="neutral"
        variant="ghost"
        size="sm"
        @click="goBack"
      />
      <span :class="$style.headerDivider" aria-hidden="true"></span>
      <h1 :class="$style.title">在线配置</h1>
      <span :class="$style.context">{{ detail?.ontology_name ?? '业务澄清工作台' }}<template v-if="detail"> · {{ detail.version_number }}</template></span>
      <UBadge
        v-if="detail"
        :color="detail.editable ? 'success' : 'warning'"
        variant="subtle"
        :label="detail.editable ? '编辑中' : '只读'"
      />
      <span :class="$style.headerHint">在线配置工作台 · 业务澄清</span>
    </header>

    <div v-if="loading" :class="$style.state">
      <UIcon name="i-lucide-loader-circle" :class="$style.spin" />
      <p>正在打开业务澄清会话…</p>
    </div>

    <div v-else-if="error" :class="$style.state">
      <UIcon name="i-lucide-triangle-alert" :class="$style.stateIcon" />
      <p>{{ error }}</p>
      <UButton label="重新加载" icon="i-lucide-refresh-cw" color="neutral" variant="outline" @click="load" />
    </div>

    <USplitter
      v-else-if="detail"
      ref="splitter"
      id="exploration-workbench"
      :items="panels"
      :orientation="narrow ? 'vertical' : 'horizontal'"
      :class="$style.body"
      :ui="{ panel: $style.splitPanel, handle: $style.resizeHandle }"
    >
      <template #workspace>
        <section :class="$style.workspace" aria-label="配置工作区">
          <header :class="$style.workspaceHeader">
            <UTabs
              v-model="view"
              :items="views"
              :content="false"
              :class="$style.views"
              :ui="{ list: $style.viewList, trigger: $style.view, indicator: $style.viewIndicator }"
              aria-label="工作台视图"
            />
            <UButton
              v-if="view !== 'scenario'"
              icon="i-lucide-shield-check"
              aria-label="查看质量门"
              color="neutral"
              variant="ghost"
              @click="openGate(detail.readiness.current_gate ?? detail.readiness.gates[0]?.key ?? '')"
            />
          </header>
          <div :class="$style.workspaceContent">
            <KeepAlive>
              <DocumentPanel
                v-if="view === 'document'"
                :detail="detail"
                @applied="refreshDetail"
              />
              <ModelPanel
                v-else-if="view === 'model'"
                :detail="detail"
                :refresh-key="workspaceRevision"
                @mapping="view = 'mapping'"
                @document="view = 'document'"
                @saved="refreshDetail"
                @dirty-change="modelDirty = $event"
              />
              <MappingPanel
                v-else-if="view === 'mapping'"
                :detail="detail"
                :refresh-key="workspaceRevision"
                @model="view = 'model'"
                @saved="refreshDetail"
                @dirty-change="mappingDirty = $event"
              />
              <CanvasPanel
                v-else
                :canvas="detail.canvas"
                :counts="detail.counts"
                :blocking-open="detail.blocking_open"
                :editable="detail.editable"
              >
                <template #readiness>
                  <GateBar :readiness="detail.readiness" :active-gate="activeGate" @select="openGate" />
                </template>
              </CanvasPanel>
            </KeepAlive>
          </div>
        </section>
      </template>
      <template #conversation>
        <ChatPanel
          :detail="detail"
          @answered="refreshDetail"
          @questions="questionsOpen = true"
        />
      </template>
    </USplitter>

    <template v-if="detail">
      <GateDrawer
        v-model:open="gateDrawerOpen"
        :readiness="detail.readiness"
        :gate-key="activeGate"
      />
      <QuestionsDrawer
        v-model:open="questionsOpen"
        :detail="detail"
        @answered="refreshDetail"
      />
    </template>

    <UModal
      :open="leavePending"
      title="离开在线配置"
      description="本体模型或数据映射还有未保存的修改，离开后这些修改会丢失。"
      @update:open="(open) => { if (!open) cancelLeave() }"
    >
      <template #footer>
        <UButton label="继续编辑" color="neutral" variant="outline" @click="cancelLeave" />
        <UButton label="放弃修改并离开" color="error" @click="confirmLeave" />
      </template>
    </UModal>
  </main>
</template>

<style module src="./index.module.css"></style>
