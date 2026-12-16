<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { CustomWorkbenchApp } from '@/interfaces/app/model'
import type { ApplicationBuildLogEvent, ApplicationBuildPhase, ApplicationRuntimeResponse } from '@/interfaces/application/model'
import {
  createApplicationPreviewUrl,
  getApplicationRuntime,
  retryApplicationBuild,
  streamApplicationBuildLogs,
} from '@/http/applications'

defineOptions({ name: 'ApplicationRuntimeWorkbench' })

const props = defineProps<{ app: CustomWorkbenchApp & { applicationId: string } }>()
const emit = defineEmits<{ 'runtime-updated': [runtime: ApplicationRuntimeResponse] }>()

const runtime = ref<ApplicationRuntimeResponse | null>(null)
const loading = ref(true)
const error = ref('')
const previewUrl = ref<string | null>(null)
const previewBuildId = ref<string | null>(null)
const previewExpiresAt = ref<number | null>(null)
const consoleOpen = ref(true)
const followLogs = ref(true)
const logView = useTemplateRef<HTMLElement>('log-view')
const logs = ref<Array<{ id: number; source: string; text: string; error: boolean }>>([])
const lastEventId = ref<string | null>(null)
const subscribedBuildId = ref<string | null>(null)
const retrying = ref(false)
let pollTimer: ReturnType<typeof setTimeout> | undefined
let stopLogs: (() => void) | undefined
let loadGeneration = 0

const phaseLabels: Record<ApplicationBuildPhase, string> = {
  creating_sandbox: '创建沙箱',
  initializing: '初始化工程',
  snapshotting_source: '保存模板源码',
  installing_dependencies: '安装依赖',
  starting_dev_server: '启动开发服务',
  checking: '检查运行状态',
  building_frontend: '构建前端',
  packaging: '打包预览制品',
  uploading_preview: '上传预览制品',
}

const statusLabel = computed(() => {
  if (runtime.value?.status === 'failed') return '构建失败'
  if (runtime.value?.status === 'building') return '正在构建'
  if (runtime.value?.status === 'candidate_ready') return '预览就绪'
  if (runtime.value?.status === 'ready') return '运行中'
  if (runtime.value?.status === 'queued') return '排队中'
  return '等待构建'
})
const phaseLabel = computed(() => {
  const phase = runtime.value?.phase
  return phase ? phaseLabels[phase] : '准备构建'
})
const isBuilding = computed(() => runtime.value?.status === 'queued' || runtime.value?.status === 'building')
function appendLog(event: ApplicationBuildLogEvent, eventId: string | null) {
  if (eventId) lastEventId.value = eventId
  if (event.type === 'command_output' && event.text) {
    logs.value = [
      ...logs.value.slice(-399),
      { id: logs.value.length + 1, source: event.stream === 'stderr' ? 'stderr' : 'stdout', text: event.text, error: event.stream === 'stderr' },
    ]
  } else if (event.type === 'build_started') {
    logs.value = [...logs.value.slice(-399), { id: logs.value.length + 1, source: 'build', text: '构建任务已开始', error: false }]
  } else if (event.type === 'build_finished') {
    const failed = event.status === 'failed'
    logs.value = [...logs.value.slice(-399), { id: logs.value.length + 1, source: 'build', text: failed ? (event.error_message ?? '构建失败') : '构建完成', error: failed }]
  } else if (event.type === 'output_truncated') {
    logs.value = [...logs.value.slice(-399), { id: logs.value.length + 1, source: 'build', text: '日志过长，部分输出已裁剪', error: false }]
  }
}

watch([logs, followLogs, consoleOpen], () => {
  if (consoleOpen.value && followLogs.value && logView.value) logView.value.scrollTop = logView.value.scrollHeight
}, { flush: 'post' })

function stopPolling() {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = undefined
}

function stopLogStream() {
  stopLogs?.()
  stopLogs = undefined
  subscribedBuildId.value = null
}

function schedulePoll(generation: number, delay = 1500) {
  stopPolling()
  pollTimer = setTimeout(() => {
    if (generation === loadGeneration) void loadRuntime(generation)
  }, delay)
}

async function loadRuntime(generation = loadGeneration) {
  loading.value = runtime.value == null
  try {
    const next = await getApplicationRuntime(props.app.applicationId)
    if (generation !== loadGeneration) return
    runtime.value = next
    emit('runtime-updated', next)
    error.value = next.error_message ?? ''
    const buildId = next.latest_build_id
    if (buildId != null && subscribedBuildId.value !== buildId) {
      if (subscribedBuildId.value != null) logs.value = []
      stopLogStream()
      lastEventId.value = null
      subscribedBuildId.value = buildId
      stopLogs = streamApplicationBuildLogs(props.app.applicationId, buildId, {
        onEvent: appendLog,
        onError: (streamError) => {
          if (generation === loadGeneration) error.value = streamError.message
        },
      }, lastEventId.value)
    }
    const availablePreviewBuildId = next.status === 'candidate_ready' || next.status === 'ready'
      ? next.candidate_build_id ?? next.active_build_id
      : null
    const previewNeedsRefresh = previewExpiresAt.value == null
      || previewExpiresAt.value <= Date.now() + 30_000
    if (availablePreviewBuildId != null && (previewBuildId.value !== availablePreviewBuildId || previewNeedsRefresh)) {
      try {
        const preview = await createApplicationPreviewUrl(props.app.applicationId, availablePreviewBuildId)
        if (generation === loadGeneration) {
          previewUrl.value = preview.preview_url
          previewBuildId.value = availablePreviewBuildId
          previewExpiresAt.value = Date.parse(preview.expires_at)
        }
      } catch (previewError) {
        if (generation === loadGeneration) error.value = previewError instanceof Error ? previewError.message : '预览地址获取失败'
      }
    }
    // 终态仍保留低频轮询，主 Agent 后续保存修订后才能发现新构建。
    schedulePoll(generation, isBuilding.value ? 1500 : 5000)
  } catch (loadError) {
    if (generation !== loadGeneration) return
    error.value = loadError instanceof Error ? loadError.message : '应用运行状态获取失败'
    schedulePoll(generation)
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

async function retryBuild() {
  const buildId = runtime.value?.latest_build_id
  if (buildId == null || retrying.value) return
  retrying.value = true
  error.value = ''
  try {
    const nextBuild = await retryApplicationBuild(props.app.applicationId, buildId)
    const runtimeStatus = nextBuild.status === 'queued'
      ? 'queued'
      : nextBuild.status === 'failed'
        ? 'failed'
        : 'building'
    runtime.value = {
      ...(runtime.value as ApplicationRuntimeResponse),
      latest_build_id: nextBuild.id,
      status: runtimeStatus,
      phase: nextBuild.phase,
      latest_build: nextBuild,
    }
    emit('runtime-updated', runtime.value)
    logs.value = []
    lastEventId.value = null
    stopLogStream()
    await loadRuntime()
  } catch (retryErrorValue) {
    error.value = retryErrorValue instanceof Error ? retryErrorValue.message : '重试构建失败'
  } finally {
    retrying.value = false
  }
}

function openPreview() {
  if (previewUrl.value) window.open(previewUrl.value, '_blank', 'noopener,noreferrer')
}

function resetForApplication() {
  loadGeneration += 1
  stopPolling()
  stopLogStream()
  runtime.value = null
  previewUrl.value = null
  previewBuildId.value = null
  previewExpiresAt.value = null
  logs.value = []
  lastEventId.value = null
  error.value = ''
  void loadRuntime(loadGeneration)
}

watch(() => props.app.applicationId, resetForApplication)
onMounted(() => { void loadRuntime() })
onBeforeUnmount(() => {
  loadGeneration += 1
  stopPolling()
  stopLogStream()
})
</script>

<template>
  <section :class="$style.panel" :aria-label="`${app.name}应用运行工作台`">
    <header :class="$style.statusbar">
      <UIcon name="i-lucide-panels-top-left" class="size-4 shrink-0 text-primary" aria-hidden="true" />
      <strong class="truncate">{{ app.name }}</strong>
      <UBadge :color="runtime?.status === 'failed' ? 'error' : runtime?.status === 'candidate_ready' || runtime?.status === 'ready' ? 'success' : 'primary'" variant="subtle" size="xs">{{ statusLabel }}</UBadge>
      <span class="ms-auto truncate text-muted">{{ app.ontologyName }} · {{ app.releaseVersion }}</span>
    </header>

    <div :class="$style.toolbar">
      <span :class="$style.phase"><span :class="[$style.dot, { [$style.error]: runtime?.status === 'failed', [$style.success]: runtime?.status === 'candidate_ready' || runtime?.status === 'ready' }]" aria-hidden="true" />{{ phaseLabel }}</span>
      <span v-if="isBuilding" class="mono text-muted">请稍候，完成后会自动显示预览</span>
      <UButton v-if="previewUrl" class="ms-auto" size="xs" icon="i-lucide-external-link" label="新窗口打开" color="neutral" variant="outline" @click="openPreview" />
      <UButton v-if="runtime?.status === 'failed'" class="ms-auto" size="xs" icon="i-lucide-rotate-cw" label="重试构建" :loading="retrying" @click="retryBuild" />
    </div>

    <div v-if="loading && !runtime" :class="$style.empty" role="status" aria-live="polite">
      <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" aria-hidden="true" />
      <strong>正在读取应用运行状态</strong>
      <p>应用创建后会先生成工程、安装依赖并启动预览。</p>
    </div>
    <div v-else-if="previewUrl" :class="$style.viewport">
      <div v-if="isBuilding" :class="$style.previewNotice" role="status" aria-live="polite">
        <UIcon name="i-lucide-refresh-cw" class="size-3.5 animate-spin" aria-hidden="true" />正在准备新的预览
      </div>
      <iframe
        :src="previewUrl"
        :class="$style.frame"
        :title="`${app.name}的应用预览`"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        loading="eager"
      />
    </div>
    <div v-else-if="isBuilding" :class="$style.building" role="status" aria-live="polite">
      <div :class="$style.buildIcon"><UIcon name="i-lucide-package-check" class="size-6" aria-hidden="true" /></div>
      <h2>正在准备应用预览</h2>
      <p>当前阶段 · {{ phaseLabel }}</p>
      <UProgress :model-value="undefined" class="w-full" aria-label="应用构建进度" />
      <div :class="$style.steps">
        <span :data-active="runtime?.phase === 'creating_sandbox' || runtime?.phase === 'initializing'">生成工程</span>
        <span :data-active="runtime?.phase === 'installing_dependencies'">安装依赖</span>
        <span :data-active="runtime?.phase === 'starting_dev_server' || runtime?.phase === 'checking'">启动服务</span>
        <span :data-active="runtime?.phase === 'building_frontend' || runtime?.phase === 'packaging' || runtime?.phase === 'uploading_preview'">生成预览</span>
      </div>
    </div>
    <div v-else :class="$style.empty" role="alert">
      <UIcon name="i-lucide-triangle-alert" class="size-5 text-warning" aria-hidden="true" />
      <strong>应用暂时无法预览</strong>
      <p>{{ error || '没有可用的预览制品。' }}</p>
    </div>

    <details :open="consoleOpen" :class="$style.console" @toggle="consoleOpen = ($event.currentTarget as HTMLDetailsElement).open">
      <summary><UIcon name="i-lucide-chevron-up" class="size-3.5" aria-hidden="true" />Console <span class="text-muted">构建日志</span></summary>
      <div :class="$style.consoleContent">
        <div :class="$style.consoleTools">
          <UCheckbox v-model="followLogs" size="xs" label="自动滚动" />
          <UButton type="button" color="neutral" variant="ghost" size="xs" icon="i-lucide-trash-2" label="清空" @click="logs = []" />
        </div>
        <div ref="log-view" :class="[$style.logs, 'mono']" role="log" aria-label="应用构建日志" aria-live="polite" tabindex="0">
          <p v-if="!logs.length" class="text-muted">等待构建日志…</p>
          <div v-for="entry in logs" :key="entry.id" :class="$style.log" :data-error="entry.error || undefined"><span>[{{ entry.source }}]</span><span>{{ entry.text }}</span></div>
        </div>
      </div>
    </details>
  </section>
</template>

<style module>
.panel { display: flex; flex: 1; min-width: 0; min-height: 0; height: 100%; flex-direction: column; background: var(--bg-deep); }
.statusbar, .toolbar { display: flex; align-items: center; gap: 8px; min-height: 38px; padding: 0 12px; border-bottom: 1px solid var(--border); }
.statusbar { background: var(--bg-panel); }
.toolbar { min-height: 42px; background: var(--bg-surface); font-size: var(--fs-xs); }
.phase { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.dot { width: 7px; height: 7px; border-radius: 999px; background: var(--accent-agent); box-shadow: 0 0 0 3px var(--accent-agent-dim); }
.dot.success { background: var(--status-success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-success) 18%, transparent); }
.dot.error { background: var(--status-error); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-error) 18%, transparent); }
.empty, .building, .viewport { flex: 1; min-height: 0; }
.empty, .building { display: grid; place-items: center; align-content: safe center; gap: 10px; overflow: auto; overflow-wrap: anywhere; padding: 32px; text-align: center; color: var(--text-muted); }
.empty strong, .building h2 { margin: 0; color: var(--text-primary); font-size: var(--fs-md); }
.empty p, .building p { max-width: 460px; margin: 0; font-size: var(--fs-sm); }
.buildIcon { display: grid; place-items: center; width: 52px; height: 52px; border: 1px solid var(--border); border-radius: 16px; color: var(--accent-agent); background: var(--accent-agent-dim); }
.building > :global(.w-full) { max-width: 420px; }
.steps { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 16px; margin-top: 8px; font-size: var(--fs-xs); }
.steps span { color: var(--text-dim); }
.steps span[data-active="true"] { color: var(--accent-agent); }
.viewport { position: relative; padding: 10px; background: var(--bg-deep); }
.previewNotice { position: absolute; top: 18px; right: 18px; z-index: 1; display: inline-flex; align-items: center; gap: 6px; padding: 5px 8px; border: 1px solid var(--border); border-radius: 999px; color: var(--text-muted); background: color-mix(in srgb, var(--bg-panel) 92%, transparent); font-size: var(--fs-xs); }
.frame { display: block; width: 100%; height: 100%; border: 1px solid var(--border); border-radius: var(--radius-md); background: white; }
.console { flex: none; border-top: 1px solid var(--border); background: var(--bg-panel); }
.console summary { display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 10px; cursor: pointer; list-style: none; }
.console summary::-webkit-details-marker { display: none; }
.console[open] summary > svg { rotate: 180deg; }
.consoleContent { position: relative; }
.consoleTools { position: absolute; right: 7px; bottom: 100%; display: flex; align-items: center; gap: 7px; height: 32px; }
.logs { height: clamp(76px, 25dvh, 240px); overflow: auto; padding: 7px 10px; border-top: 1px solid var(--border); background: var(--bg-deep); font-size: 11px; }
.log { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px; overflow-wrap: anywhere; white-space: pre-wrap; }
.log > :first-child { color: var(--accent-agent); }
.log[data-error] > :nth-child(n) { color: var(--status-error); }
</style>
