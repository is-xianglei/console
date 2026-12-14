<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import type { AppDraftSnapshot, AppPreviewSelection, CustomWorkbenchApp } from '@/interfaces/app/model'
import { useConsoleStore } from '@/stores/console'
import { createInitialAppDraft, useWorkbenchAppsStore } from '@/stores/workbench-apps'
import SidebarDialog from '../sidebar-dialog/index.vue'
import previewDocument from './preview.html?raw'

defineOptions({ name: 'CustomAppWorkbench' })
const props = defineProps<{ app: CustomWorkbenchApp }>()
const emit = defineEmits<{ attach: [selection: AppPreviewSelection] }>()
const store = useWorkbenchAppsStore()
const toast = useToast()
const { state } = useConsoleStore()
const orders = [
  { id: 'SO-24081', customer: '辰星制造', due: '12-18', risk: 'high', owner: '李宁', reason: '关键物料晚到 3 天，影响装配排程。' },
  { id: 'SO-24079', customer: '恒远精工', due: '12-19', risk: 'medium', owner: '周洋', reason: '供应商交期仍待确认。' },
  { id: 'SO-24076', customer: '云川设备', due: '12-20', risk: 'normal', owner: '李宁', reason: '当前排程可覆盖需求。' },
  { id: 'SO-24073', customer: '北陆工业', due: '12-21', risk: 'high', owner: '陈明', reason: '工序产能缺口 12 小时。' },
  { id: 'SO-24070', customer: '景行智造', due: '12-23', risk: 'normal', owner: '周洋', reason: '物料已经齐套。' },
] as const
const initialDraft = createInitialAppDraft()
const tab = ref<'preview' | 'versions'>('preview')
const displayed = ref<string | null>(null)
const draft = computed(() => props.app.lifecycle ? props.app.lifecycle.draft : initialDraft)
const releases = computed(() => props.app.lifecycle?.versions ?? [])
const version = computed(() => releases.value.find((item) => item.number === displayed.value))
const snapshot = computed(() => version.value?.snapshot ?? draft.value)
const status = computed(() => version.value ? `v${version.value.number}` : `草稿 r${draft.value?.revision ?? 1}`)
const frames = ref(['/'])
const frameIndex = ref(0)
const path = computed(() => frames.value[frameIndex.value] ?? '/')
const address = ref('/')
const view = ref<'desktop' | 'mobile'>('desktop')
const inspecting = ref(false)
const iframe = useTemplateRef<HTMLIFrameElement>('preview-frame')
const inspector = useTemplateRef<ComponentPublicInstance>('inspector')
const frameKey = ref(0)
const pageRevision = ref(0)
const resetFilters = ref(false)
const order = computed(() => orders.find((item) => path.value === `/orders/${item.id}`))
const known = computed(() => path.value === '/' || path.value === '/orders' || !!order.value)
const themeTokens = [
  '--bg-deep', '--bg-panel', '--bg-surface', '--border', '--text-primary', '--text-muted',
  '--accent-agent', '--accent-agent-dim', '--status-error', '--status-warning', '--status-success',
]
let previewPort: MessagePort | undefined

const logging = ref(false)
const follow = ref(true)
const logView = useTemplateRef<HTMLElement>('log-view')
const logClock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
let logId = 0
const logs = shallowRef<{ id: number; time: string; source: string; message: string; error: boolean }[]>([])
function log(source: string, message: string, error = false) {
  logs.value = [...logs.value.slice(-199), { id: ++logId, time: logClock.format(new Date()), source, message, error }]
}
watch([logs, follow, logging, tab], () => {
  if (tab.value === 'preview' && logging.value && follow.value && logView.value) logView.value.scrollTop = logView.value.scrollHeight
}, { flush: 'post' })

function sendPreviewState() {
  if (!previewPort) return
  const style = getComputedStyle(document.documentElement)
  const theme = Object.fromEntries(themeTokens.map((token) => [token, style.getPropertyValue(token)]))
  previewPort.postMessage({
    revision: pageRevision.value,
    resetFilters: resetFilters.value,
    path: path.value,
    known: known.value,
    snapshot: snapshot.value ? { ...snapshot.value } : null,
    published: Boolean(version.value),
    inspecting: inspecting.value,
    name: props.app.name,
    ontologyName: props.app.ontologyName,
    orders,
    theme,
    colorScheme: state.theme,
  })
}

function closePreviewPort() {
  previewPort?.close()
  previewPort = undefined
}

function connectPreview(event: Event) {
  const frame = event.currentTarget as HTMLIFrameElement
  if (frame !== iframe.value || !frame.contentWindow) return
  closePreviewPort()
  const { port1, port2 } = new MessageChannel()
  previewPort = port1
  port1.onmessage = ({ data }) => {
    if (previewPort === port1) receivePreviewMessage(data)
  }
  // 沙盒文档使用不透明来源。连接消息只发给当前 iframe，后续通信通过专用端口完成。
  frame.contentWindow.postMessage({ type: 'agentos-preview-connect' }, '*', [port2])
  sendPreviewState()
}

watch(iframe, () => { if (!iframe.value) closePreviewPort() })
watch([pageRevision, snapshot, version, inspecting, () => state.theme, () => props.app.name], sendPreviewState, { flush: 'post' })
onBeforeUnmount(closePreviewPort)

function loadPage(reset = false) {
  address.value = path.value
  inspecting.value = false
  resetFilters.value = reset
  pageRevision.value++
}

function refreshPreview() {
  closePreviewPort()
  loadPage()
  frameKey.value++
}

function navigate(target: string) {
  if (target !== path.value) {
    frames.value = [...frames.value.slice(0, frameIndex.value + 1), target]
    frameIndex.value++
  }
  loadPage()
}

function move(step: number) {
  const index = frameIndex.value + step
  if (index < 0 || index >= frames.value.length) return
  frameIndex.value = index
  loadPage()
}

function submitAddress() {
  const target = address.value.trim() || '/'
  if (!target.startsWith('/') || target.startsWith('//')) {
    toast.add({ title: '请输入以 / 开头的应用路径', color: 'warning' })
    return
  }
  navigate(target.replace(/\/+$/, '') || '/')
}

function receivePreviewMessage(message: unknown) {
  if (!message || typeof message !== 'object') return
  const { type, revision, path: target, area, orderId, value, message: detail } = message as Record<string, unknown>
  if (revision !== pageRevision.value && type !== 'error') return
  if (type === 'rendered') {
    log('preview', `预览 ${path.value} · ${known.value ? 200 : 404}`, !known.value)
    return
  }
  if (type === 'error' && typeof detail === 'string') {
    log('browser', detail.slice(0, 500), true)
    return
  }
  if (type === 'navigate' && typeof target === 'string') {
    if (target === '/' || target === '/orders' || orders.some((item) => target === `/orders/${item.id}`)) navigate(target)
    return
  }
  if (type === 'cancel-inspection') {
    stopInspecting()
    return
  }
  if (type === 'select' && known.value) {
    if (area === 'summary' && inspecting.value && path.value === '/' && snapshot.value?.summaryVersion) {
      pick('风险摘要')
    } else if (area === 'orders' && inspecting.value && !order.value) {
      pick('订单列表')
    } else if (area === 'detail' && typeof orderId === 'string' && orders.some((item) => item.id === orderId)) {
      pick('订单详情', orderId)
    }
    return
  }
  if (path.value !== '/' || version.value || !draft.value) return
  if (type === 'component-version' && (value === 'off' || value === '1.3.0' || value === '1.2.0')) {
    updateSummary({ summaryVersion: value === 'off' ? null : value })
  }
  if (type === 'component-source' && (value === 'orders' || value === 'at-risk')) {
    updateSummary({ summarySource: value })
  }
}

function pick(label: string, orderId?: string) {
  inspecting.value = false
  log('browser', `已为主 Agent 附加「${label}」 · ${path.value}`)
  emit('attach', { path: path.value, label, version: status.value, ...(orderId ? { orderId } : {}) })
}

function stopInspecting(event?: KeyboardEvent) {
  if (!inspecting.value) return
  event?.preventDefault()
  inspecting.value = false
  void nextTick(() => (inspector.value?.$el as HTMLElement | undefined)?.focus())
}

function scopeTo(number: string | null) {
  displayed.value = number
  tab.value = 'preview'
  frames.value = ['/']
  frameIndex.value = 0
  logs.value = []
  log('runtime', `${status.value} · 示例预览`)
  loadPage(true)
}

const releaseFormId = useId()
const publishOpen = ref(false)
const publishNumber = ref('')
const restoreNumber = ref<string | null>(null)
const detailError = ref('')
const confirmationOpen = computed({
  get: () => publishOpen.value || restoreNumber.value !== null,
  set: (open: boolean) => {
    if (!open) {
      publishOpen.value = false
      restoreNumber.value = null
    }
  },
})

function openPublish() {
  if (!draft.value) return
  const [major, minor] = (releases.value[0]?.number ?? '1.-1.0').split('.')
  publishNumber.value = `${major}.${BigInt(minor ?? '-1') + 1n}.0`
  detailError.value = ''
  publishOpen.value = true
}

function confirmVersion() {
  const rollback = restoreNumber.value
  const number = rollback ?? publishNumber.value.trim()
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(number) || number.length > 24) {
    detailError.value = '请输入由三段整数组成的版本号，例如 1.0.0。'
    return
  }
  try {
    store.updateLifecycle(props.app.id, (lifecycle) => {
      const exists = lifecycle.versions.some((item) => item.number === number)
      if (rollback) {
        if (!exists) throw new Error('该版本已不存在')
        return { ...lifecycle, current: number }
      }
      if (exists || !lifecycle.draft) throw new Error(exists ? '该版本号已存在' : '没有待发布的草稿')
      return { current: number, draft: null, versions: [{ number, snapshot: { ...lifecycle.draft } }, ...lifecycle.versions] }
    })
    confirmationOpen.value = false
    scopeTo(number)
    tab.value = 'versions'
    toast.add({ title: rollback ? `已切换到本地版本 v${number}` : `已发布本地版本 v${number}`, color: 'success' })
  } catch (error) {
    detailError.value = error instanceof Error ? error.message : '保存应用版本失败'
  }
}

function develop() {
  try {
    store.updateLifecycle(props.app.id, (lifecycle) => {
      if (lifecycle.draft) return lifecycle
      const current = lifecycle.versions.find((item) => item.number === lifecycle.current)
      const revision = lifecycle.versions.reduce((max, item) => Math.max(max, item.snapshot.revision), 0)
      return { ...lifecycle, draft: { ...(current?.snapshot ?? initialDraft), revision: revision + 1 } }
    })
    scopeTo(null)
  } catch {
    toast.add({ title: '创建开发草稿失败', color: 'error' })
  }
}

function updateSummary(change: Partial<AppDraftSnapshot>) {
  try {
    store.updateLifecycle(props.app.id, (lifecycle) => {
      if (!lifecycle.draft) throw new Error('没有开发草稿')
      return { ...lifecycle, draft: { ...lifecycle.draft, ...change, revision: lifecycle.draft.revision + 1 } }
    })
    log('runtime', '风险摘要配置已更新')
  } catch {
    toast.add({ title: '保存草稿失败', color: 'error' })
  }
}

scopeTo(draft.value ? null : props.app.lifecycle?.current ?? null)
</script>

<template>
  <section :class="$style.panel" aria-label="自定义应用工作台" @keydown.esc="stopInspecting">
    <header :class="$style.statusbar">
      <UIcon name="i-lucide-panels-top-left" class="size-4 shrink-0 text-primary" aria-hidden="true" />
      <strong class="truncate">{{ app.name }}</strong>
      <UBadge color="primary" variant="subtle" size="xs">{{ status }}</UBadge>
      <span class="ms-auto truncate text-muted">{{ app.ontologyName }} · {{ app.releaseVersion }}</span>
    </header>
    <div :class="$style.toolbar">
      <UButton size="xs" icon="i-lucide-eye" label="预览" :color="tab === 'preview' ? 'primary' : 'neutral'" variant="ghost" :aria-pressed="tab === 'preview'" @click="tab = 'preview'" />
      <UButton size="xs" icon="i-lucide-history" label="版本记录" :color="tab === 'versions' ? 'primary' : 'neutral'" variant="ghost" :aria-pressed="tab === 'versions'" @click="tab = 'versions'; inspecting = false" />
      <UButton v-if="!version && draft" class="ms-auto" size="xs" icon="i-lucide-upload" label="发布版本" @click="openPublish" />
      <UButton v-else class="ms-auto" size="xs" icon="i-lucide-square-pen" label="继续开发" variant="outline" @click="develop" />
    </div>

    <template v-if="tab === 'preview'">
      <div :class="$style.navigation" role="group" aria-label="预览工具栏">
        <UButton size="xs" square color="neutral" variant="ghost" icon="i-lucide-arrow-left" title="后退" aria-label="后退" :disabled="frameIndex === 0" @click="move(-1)" />
        <UButton size="xs" square color="neutral" variant="ghost" icon="i-lucide-arrow-right" title="前进" aria-label="前进" :disabled="frameIndex === frames.length - 1" @click="move(1)" />
        <UButton size="xs" square color="neutral" variant="ghost" icon="i-lucide-refresh-cw" title="刷新预览" aria-label="刷新预览" @click="refreshPreview" />
        <UButton size="xs" square color="neutral" variant="ghost" icon="i-lucide-house" title="预览首页" aria-label="预览首页" @click="navigate('/')" />
        <UButton ref="inspector" size="xs" square :color="inspecting ? 'primary' : 'neutral'" :variant="inspecting ? 'soft' : 'ghost'" icon="i-lucide-mouse-pointer-2" title="选择元素发给主 Agent" aria-label="选择元素发给主 Agent" :aria-pressed="inspecting" :disabled="!known" @click="inspecting = !inspecting" />
        <div :class="$style.devices" role="group" aria-label="预览设备">
          <UButton size="xs" square :color="view === 'desktop' ? 'primary' : 'neutral'" variant="ghost" icon="i-lucide-monitor" title="桌面预览" aria-label="桌面预览" :aria-pressed="view === 'desktop'" @click="view = 'desktop'" />
          <UButton size="xs" square :color="view === 'mobile' ? 'primary' : 'neutral'" variant="ghost" icon="i-lucide-smartphone" title="手机预览" aria-label="手机预览" :aria-pressed="view === 'mobile'" @click="view = 'mobile'" />
        </div>
        <form :class="$style.address" @submit.prevent="submitAddress">
          <UInput v-model="address" size="xs" class="mono w-full" aria-label="预览路径" title="预览路径，例如 /orders" :maxlength="120" spellcheck="false" autocomplete="off" />
        </form>
      </div>

      <div :class="$style.viewport" :data-viewport="view">
        <iframe
          :key="frameKey"
          ref="preview-frame"
          :class="$style.frame"
          :title="`${app.name}的应用预览`"
          :srcdoc="previewDocument"
          sandbox="allow-scripts"
          @load="connectPreview"
        />
      </div>

      <details :class="$style.console" :open="logging" @toggle="logging = ($event.currentTarget as HTMLDetailsElement).open">
        <summary><UIcon name="i-lucide-chevron-up" class="size-3.5" aria-hidden="true" />Console <span class="text-muted">本地预览</span></summary>
        <div :class="$style.consoleContent">
          <div :class="$style.consoleTools"><UCheckbox v-model="follow" size="xs" label="自动滚动" /><UButton type="button" color="neutral" variant="ghost" size="xs" icon="i-lucide-trash-2" label="清空" @click="logs = []" /></div>
          <div ref="log-view" :class="[$style.logs, 'mono']" role="log" aria-label="预览日志" tabindex="0">
            <p v-if="!logs.length" class="text-muted">暂无日志</p>
            <div v-for="entry in logs" :key="entry.id" :class="$style.log" :data-error="entry.error || undefined"><time class="text-muted">{{ entry.time }}</time><span>[{{ entry.source }}]</span><span>{{ entry.message }}</span></div>
          </div>
        </div>
      </details>
    </template>

    <div v-else :class="[$style.scroll, $style.versions]">
      <h2>版本记录</h2>
      <p class="text-muted">{{ app.lifecycle?.current ? `当前本地发布 v${app.lifecycle.current}` : '尚未发布' }}</p>
      <div v-if="draft" :class="$style.version"><strong>开发草稿 · r{{ draft.revision }}</strong><UButton size="xs" color="neutral" variant="outline" label="返回草稿" @click="scopeTo(null)" /></div>
      <div v-for="item in releases" :key="item.number" :class="$style.version">
        <strong class="mono">v{{ item.number }}</strong>
        <UBadge v-if="item.number === app.lifecycle?.current" size="xs" color="success" variant="subtle">当前发布</UBadge>
        <UButton class="ms-auto" size="xs" variant="outline" color="neutral" label="预览" @click="scopeTo(item.number)" />
        <UButton v-if="item.number !== app.lifecycle?.current" size="xs" variant="ghost" color="neutral" label="恢复此版本" @click="restoreNumber = item.number; detailError = ''" />
      </div>
    </div>

    <SidebarDialog v-model:open="confirmationOpen" :title="restoreNumber ? '恢复应用版本' : '发布应用版本'" description="此操作只更新当前浏览器中的应用版本。">
      <form :id="releaseFormId" :class="$style.releaseForm" @submit.prevent="confirmVersion">
        <p>{{ app.name }} · {{ restoreNumber ? `恢复到 v${restoreNumber}` : status }}</p>
        <UFormField v-if="!restoreNumber" label="版本号" required><UInput v-model="publishNumber" required :maxlength="24" class="w-full mono" /></UFormField>
        <p v-if="detailError" role="alert" class="text-error">{{ detailError }}</p>
      </form>
      <template #actions><UButton type="button" color="neutral" variant="outline" autofocus label="取消" @click="confirmationOpen = false" /><UButton type="submit" :form="releaseFormId" :label="restoreNumber ? '确认恢复' : '确认发布'" /></template>
    </SidebarDialog>
  </section>
</template>

<style module src="./index.module.css"></style>
