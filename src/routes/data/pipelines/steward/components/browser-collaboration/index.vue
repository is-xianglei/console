<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { BrowserCapture, BrowserCollaborationState, BrowserSource } from '@/interfaces/data-integration/model'
import {
  OBSERVING_COLLABORATION,
  PIP_DEFAULT_HEIGHT,
  PIP_DEFAULT_WIDTH,
  PIP_VIEWPORT_MARGIN,
  browserSourceLabel,
  clampPipPosition,
  collaborationView,
  companionCommand,
  fitPipInViewport,
  passedDragThreshold,
  pipMoveByKey,
  pipResizeByKey,
  pipResizeByPointer,
  type PipPoint,
  type PipRect,
  type PipResizeDirection,
  type Viewport,
} from './browser-model'

/**
 * 实时浏览器（照参考外壳）：大窗口是标题栏（协作状态、地址栏、打开、接口请求、浏览器来源、暂停管家、画中画、关闭）+
 * 下拉的浏览器来源抽屉 + 深色画面区（可切出右侧「捕获的接口与文件」）+ 底部说明；画中画是可拖动、可缩放（水平 / 垂直 / 对角，
 * 方向键可微调）、可恢复与关闭的小窗。
 * 浏览器接口未接入：来源列表为空，地址栏可编辑但「打开」、生成配对、刷新接口请求置灰（悬停提示 disabledReason），
 * 实时画面、输入转发、接管协作不做；协作状态停在「管家可操作」，未连接所以暂停按钮也是置灰（同参考）。
 */
defineOptions({ name: 'StewardBrowserCollaboration' })

const props = withDefaults(defineProps<{
  mode: 'modal' | 'pip'
  disabledReason?: string
  assistantName?: string
  shortName?: string
}>(), {
  disabledReason: '',
  assistantName: '数据管家',
  shortName: '管家',
})

const emit = defineEmits<{
  minimize: []
  restore: []
  close: []
}>()

const unavailable = computed(() => Boolean(props.disabledReason))

// ===== 浏览器状态（未接入，固定初始值） =====
const url = ref('https://')
const connected = ref(false)
const hasFrame = ref(false)
const attaching = ref(false)
const busy = ref(false)
const error = ref('')
const collaboration = ref<BrowserCollaborationState>(OBSERVING_COLLABORATION)
const controlBusy = ref(false)
const captures = ref<BrowserCapture[]>([])
const sources = ref<BrowserSource[]>([])
const selectedSource = ref('managed')
const showNetwork = ref(false)
const status = computed(() => collaborationView(collaboration.value, props.assistantName, props.shortName))
const userHoldingControl = computed(() => collaboration.value.controller === 'user' && collaboration.value.mode === 'held')

// ===== 浏览器来源抽屉 =====
const showSources = ref(false)
const sourceType = ref<'companion' | 'remote_cdp'>('companion')
const sourceName = ref('我的电脑')
const endpointUrl = ref('')
const headerJson = ref('{}')
const pairing = ref<{ sourceId: string; token: string } | null>(null)
const sourceBusy = ref(false)
const insecure = typeof window !== 'undefined' && window.location.protocol !== 'https:'
const pairingCommand = computed(() => (pairing.value ? companionCommand(window.location.origin, pairing.value.sourceId, pairing.value.token) : ''))
const sourceButton = ref<{ $el?: HTMLElement } | null>(null)
const drawer = ref<HTMLDivElement | null>(null)
const drawerClose = ref<{ $el?: HTMLElement } | null>(null)

function openSources() {
  showSources.value = true
  void nextTick(() => requestAnimationFrame(() => drawerClose.value?.$el?.focus()))
}

function closeSources() {
  showSources.value = false
  requestAnimationFrame(() => sourceButton.value?.$el?.focus())
}

/** 抽屉打开时 Esc 只关抽屉，不关大窗口。 */
function onEscape(event: KeyboardEvent) {
  if (!showSources.value) return
  event.preventDefault()
  closeSources()
}

/** 抽屉内 Tab 循环聚焦（照参考）。 */
function trapDrawerFocus(event: KeyboardEvent) {
  if (event.key !== 'Tab' || !drawer.value) return
  const focusable = [...drawer.value.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )]
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function discardAddressDraft() {
  // 未接入时没有当前页面地址可回退，保持输入内容
}

function minimizeToObserver() {
  showSources.value = false
  emit('minimize')
}

// ===== 画中画：拖动、缩放、收进视口 =====
const pipWindow = ref<HTMLElement | null>(null)
const pipRestore = ref<{ $el?: HTMLElement } | null>(null)
const modalPipButton = ref<{ $el?: HTMLElement } | null>(null)
const pipPosition = ref<PipPoint | null>(null)
const pipWidth = ref<number | null>(null)
const pipHeight = ref<number | null>(null)
const pipDragging = ref(false)
const pipResizeDirection = ref<PipResizeDirection | null>(null)
const pipResizing = computed(() => pipResizeDirection.value !== null)

let drag: { pointerId: number; startX: number; startY: number; rect: PipRect; moved: boolean } | null = null
let resize: { pointerId: number; direction: PipResizeDirection; startX: number; startY: number; rect: PipRect; moved: boolean } | null = null

function viewport(): Viewport {
  return { width: window.innerWidth, height: window.innerHeight }
}

function pipRect(): PipRect | null {
  const rect = pipWindow.value?.getBoundingClientRect()
  return rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null
}

const pipStyle = computed(() => ({
  width: pipWidth.value !== null ? `${pipWidth.value}px` : `min(${PIP_DEFAULT_WIDTH}px, calc(100vw - ${PIP_VIEWPORT_MARGIN * 2}px))`,
  height: pipHeight.value !== null ? `${pipHeight.value}px` : `min(${PIP_DEFAULT_HEIGHT}px, calc(100vh - ${PIP_VIEWPORT_MARGIN * 2}px))`,
  ...(pipPosition.value
    ? { left: '0px', top: '0px', transform: `translate3d(${pipPosition.value.x}px, ${pipPosition.value.y}px, 0)` }
    : { right: `${PIP_VIEWPORT_MARGIN}px`, bottom: `${PIP_VIEWPORT_MARGIN}px` }),
}))

function startPipDrag(event: PointerEvent) {
  if (event.button !== 0) return
  const rect = pipRect()
  if (!rect) return
  drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, rect, moved: false }
  pipPosition.value = { x: rect.left, y: rect.top }
  event.preventDefault()
}

function startPipResize(direction: PipResizeDirection, event: PointerEvent) {
  if (event.button !== 0) return
  const rect = pipRect()
  if (!rect) return
  resize = { pointerId: event.pointerId, direction, startX: event.clientX, startY: event.clientY, rect, moved: false }
  pipPosition.value = { x: rect.left, y: rect.top }
  pipWidth.value = rect.width
  pipHeight.value = rect.height
  event.preventDefault()
  event.stopPropagation()
}

function onPointerMove(event: PointerEvent) {
  if (drag?.pointerId === event.pointerId) {
    const deltaX = event.clientX - drag.startX
    const deltaY = event.clientY - drag.startY
    if (drag.moved || passedDragThreshold(deltaX, deltaY)) {
      drag.moved = true
      pipDragging.value = true
      pipPosition.value = clampPipPosition(drag.rect.left + deltaX, drag.rect.top + deltaY, drag.rect.width, drag.rect.height, viewport())
    }
  }
  if (resize?.pointerId === event.pointerId) {
    const deltaX = event.clientX - resize.startX
    const deltaY = event.clientY - resize.startY
    if (resize.moved || passedDragThreshold(deltaX, deltaY)) {
      resize.moved = true
      pipResizeDirection.value = resize.direction
      const next = pipResizeByPointer(resize.direction, resize.rect, deltaX, deltaY, viewport())
      if (next.width !== null) pipWidth.value = next.width
      if (next.height !== null) pipHeight.value = next.height
    }
  }
  if (drag || resize) event.preventDefault()
}

function onPointerUp(event: PointerEvent) {
  if (drag?.pointerId === event.pointerId) {
    drag = null
    pipDragging.value = false
  }
  if (resize?.pointerId === event.pointerId) {
    resize = null
    pipResizeDirection.value = null
  }
}

function finishAllPointers() {
  drag = null
  resize = null
  pipDragging.value = false
  pipResizeDirection.value = null
}

function movePipWithKeyboard(event: KeyboardEvent) {
  const rect = pipRect()
  if (!rect) return
  const next = pipMoveByKey(rect, event.key, event.shiftKey, viewport())
  if (!next) return
  event.preventDefault()
  pipPosition.value = next
}

function resizePipWithKeyboard(direction: PipResizeDirection, event: KeyboardEvent) {
  const rect = pipRect()
  if (!rect) return
  const next = pipResizeByKey(direction, rect, event.key, event.shiftKey, viewport())
  if (!next) return
  event.preventDefault()
  pipWidth.value = next.width
  pipHeight.value = next.height
  pipPosition.value = next.position
}

/** 视口变小时把画中画收进来；没拖动过（贴右下角）时只收尺寸。 */
function keepInsideViewport() {
  const rect = pipRect()
  if (!rect) return
  const next = fitPipInViewport(rect, viewport())
  if (next.width < rect.width - 0.5) pipWidth.value = next.width
  if (next.height < rect.height - 0.5) pipHeight.value = next.height
  if (pipPosition.value) pipPosition.value = next.position
}

function bindPipListeners() {
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('blur', finishAllPointers)
  window.addEventListener('resize', keepInsideViewport)
}

function unbindPipListeners() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  window.removeEventListener('blur', finishAllPointers)
  window.removeEventListener('resize', keepInsideViewport)
  finishAllPointers()
}

// 切换形态时把焦点交给对应按钮：进入画中画聚焦「恢复」，回到大窗口聚焦「画中画」
watch(() => props.mode, (mode, previous) => {
  if (mode === 'pip') {
    bindPipListeners()
    void nextTick(() => requestAnimationFrame(() => {
      keepInsideViewport()
      pipRestore.value?.$el?.focus()
    }))
  } else {
    unbindPipListeners()
    if (previous === 'pip') void nextTick(() => requestAnimationFrame(() => modalPipButton.value?.$el?.focus()))
  }
}, { immediate: true })

onBeforeUnmount(unbindPipListeners)
</script>

<template>
  <Teleport v-if="mode === 'pip'" to="body">
    <section
      ref="pipWindow"
      role="region"
      aria-label="实时浏览器画中画"
      :class="$style.pip"
      :data-active="pipDragging || pipResizing || undefined"
      :style="pipStyle"
    >
      <div :class="$style.pipHead">
        <button
          type="button"
          aria-label="拖动画中画窗口；也可使用方向键移动"
          title="拖动窗口；方向键可微调，按住 Shift 可快速移动"
          :class="$style.pipDrag"
          :data-dragging="pipDragging || undefined"
          @pointerdown="startPipDrag"
          @keydown="movePipWithKeyboard"
        >
          <UIcon name="i-lucide-grip-horizontal" :class="$style.pipGrip" />
          <span :class="$style.dot" :data-on="connected || undefined" />
          <span :class="$style.pipTitles">
            <span :class="$style.pipTitle">实时浏览器</span>
            <span :class="$style.pipSubtitle">旁观中 · {{ assistantName }}可继续操作</span>
          </span>
        </button>
        <UButton ref="pipRestore" icon="i-lucide-maximize-2" color="neutral" variant="ghost" square aria-label="恢复实时浏览器大窗口" title="恢复大窗口" :class="$style.pipIconButton" @click="emit('restore')" />
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭实时浏览器画中画" title="关闭画中画" :class="[$style.pipIconButton, $style.pipClose]" @click="emit('close')" />
      </div>
      <div :class="$style.pipBody" aria-live="polite">
        <div v-if="attaching" :class="$style.pipState">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />
          正在连接当前会话的浏览器…
        </div>
        <div v-else :class="$style.pipState">
          <UIcon name="i-lucide-monitor" />
          暂无浏览器画面
        </div>
        <span v-if="pipResizing && pipWidth !== null && pipHeight !== null" :class="$style.pipSize">
          {{ Math.round(pipWidth) }} × {{ Math.round(pipHeight) }} px
        </span>
      </div>
      <button
        type="button"
        aria-label="当前画中画仅允许预览；上下拖动可垂直调整大小，也可使用上下方向键"
        aria-keyshortcuts="ArrowUp ArrowDown"
        title="仅预览；上下拖动调整高度，或使用上下方向键（Shift 可快速缩放）"
        :class="$style.pipFoot"
        :data-resizing="pipResizeDirection === 'vertical' || undefined"
        @pointerdown="startPipResize('vertical', $event)"
        @keydown="resizePipWithKeyboard('vertical', $event)"
      >
        <UIcon name="i-lucide-grip-horizontal" :class="$style.pipFootGrip" />
        <UIcon name="i-lucide-eye" :class="$style.pipFootIcon" />
        <span :class="$style.pipFootText">仅预览 · 恢复大窗口后可点击与输入</span>
        <span class="sr-only">画中画不占用浏览器控制权</span>
      </button>
      <button
        type="button"
        aria-label="水平调整画中画窗口大小；也可使用左右方向键"
        aria-keyshortcuts="ArrowLeft ArrowRight"
        title="左右拖动调整宽度，或使用左右方向键（Shift 可快速缩放）"
        :class="$style.pipResizeX"
        :data-resizing="pipResizeDirection === 'horizontal' || undefined"
        @pointerdown="startPipResize('horizontal', $event)"
        @keydown="resizePipWithKeyboard('horizontal', $event)"
      >
        <UIcon name="i-lucide-grip-horizontal" :class="$style.rotate" />
      </button>
      <button
        type="button"
        aria-label="双向调整画中画窗口大小；也可使用方向键"
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        title="沿右下角拖动可同时调整宽度和高度；方向键可微调（Shift 可快速缩放）"
        :class="$style.pipResizeXY"
        :data-resizing="pipResizeDirection === 'diagonal' || undefined"
        @pointerdown="startPipResize('diagonal', $event)"
        @keydown="resizePipWithKeyboard('diagonal', $event)"
      >
        <UIcon name="i-lucide-move-diagonal-2" />
      </button>
    </section>
  </Teleport>

  <UModal
    v-else
    :open="true"
    title="实时浏览器"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    :content="{ onEscapeKeyDown: onEscape }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #content>
      <div :class="$style.bar">
        <UIcon name="i-lucide-monitor" :class="$style.barIcon" />
        <span :class="$style.dot" :data-on="connected || undefined" />
        <div role="status" aria-live="polite" :class="$style.status" :data-tone="status.tone">
          <UIcon :name="status.icon" />
          {{ status.label }}
        </div>
        <UInput
          v-model="url"
          aria-label="网址"
          :class="$style.address"
          :ui="{ base: $style.addressInput }"
          @keydown.esc.prevent="discardAddressDraft"
        />
        <UTooltip :text="disabledReason" :disabled="!unavailable">
          <span :class="$style.tipWrap">
            <UButton label="打开" :icon="busy ? 'i-lucide-loader-circle' : 'i-lucide-globe'" color="primary" :disabled="busy || unavailable" />
          </span>
        </UTooltip>
        <UButton
          label="接口请求"
          icon="i-lucide-activity"
          :color="showNetwork ? 'primary' : 'neutral'"
          :variant="showNetwork ? 'soft' : 'outline'"
          @click="showNetwork = !showNetwork"
        />
        <UButton
          ref="sourceButton"
          label="浏览器来源"
          icon="i-lucide-settings"
          :color="showSources ? 'primary' : 'neutral'"
          :variant="showSources ? 'soft' : 'outline'"
          :aria-expanded="showSources"
          aria-controls="steward-browser-source-drawer"
          @click="showSources ? closeSources() : openSources()"
        />
        <UButton
          :label="userHoldingControl ? `继续交给${assistantName}` : `暂停${shortName}，我来处理`"
          :icon="controlBusy ? 'i-lucide-loader-circle' : userHoldingControl ? 'i-lucide-bot' : 'i-lucide-user'"
          :color="userHoldingControl ? 'success' : 'warning'"
          variant="soft"
          :aria-pressed="userHoldingControl"
          :disabled="!connected || controlBusy"
        />
        <UButton
          ref="modalPipButton"
          label="画中画"
          icon="i-lucide-picture-in-picture-2"
          color="neutral"
          variant="outline"
          aria-label="切换到画中画"
          title="画中画"
          :disabled="controlBusy"
          @click="minimizeToObserver"
        />
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭实时浏览器" @click="emit('close')" />
      </div>
      <div v-if="error" :class="$style.errorStrip" :data-ok="error.startsWith('✓') || undefined">{{ error }}</div>

      <div :class="$style.stage">
        <button type="button" tabindex="-1" aria-hidden="true" :class="$style.scrim" :data-open="showSources || undefined" @click="closeSources" />
        <div
          id="steward-browser-source-drawer"
          ref="drawer"
          role="dialog"
          aria-label="浏览器来源"
          :aria-hidden="!showSources"
          :inert="!showSources"
          :class="$style.drawer"
          :data-open="showSources || undefined"
          @keydown="trapDrawerFocus"
        >
          <div :class="$style.drawerHead">
            <div :class="$style.drawerTitleRow">
              <span :class="$style.drawerIcon"><UIcon name="i-lucide-settings" /></span>
              <p :class="$style.drawerTitle">浏览器来源</p>
              <UIcon v-if="sourceBusy" name="i-lucide-loader-circle" class="animate-spin" :class="$style.drawerBusy" />
            </div>
            <UButton ref="drawerClose" icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭浏览器来源抽屉" @click="closeSources" />
          </div>
          <div :class="$style.drawerBody">
            <div :class="$style.sourceCol">
              <p :class="$style.sectionTitle">当前会话的浏览器</p>
              <p :class="$style.sectionText">每个会话独立绑定，切换会关闭原浏览器上下文</p>
              <div :class="$style.sourceList">
                <p v-if="sources.length === 0" :class="$style.sourceEmpty">暂无可用的浏览器来源</p>
                <div v-for="source in sources" :key="source.id" :class="$style.sourceCard" :data-selected="selectedSource === source.id || undefined">
                  <UIcon :name="selectedSource === source.id ? 'i-lucide-circle-check' : 'i-lucide-circle'" :class="$style.sourceRadio" />
                  <div :class="$style.sourceText">
                    <p :class="$style.sourceName">
                      {{ source.name }}
                      <UIcon v-if="source.sourceType === 'companion'" :name="source.online ? 'i-lucide-wifi' : 'i-lucide-wifi-off'" :class="$style.sourceOnline" :data-online="source.online || undefined" />
                    </p>
                    <p :class="$style.sourceMeta">{{ browserSourceLabel(source) }}</p>
                  </div>
                  <UButton label="测试" color="primary" variant="link" size="xs" :disabled="unavailable" />
                  <UButton v-if="source.id !== 'managed'" icon="i-lucide-trash-2" color="neutral" variant="ghost" size="xs" square aria-label="删除来源" :disabled="unavailable" />
                </div>
              </div>
            </div>
            <div :class="$style.formCol">
              <p :class="$style.sectionTitle">添加兜底浏览器</p>
              <p :class="$style.sectionText">云端 IP 被 WAF 拒绝时，使用“我的电脑”可以复用你本机网络；平台不会公开你电脑的调试端口。</p>
              <div :class="$style.typeTabs">
                <UButton label="我的电脑" :color="sourceType === 'companion' ? 'primary' : 'neutral'" :variant="sourceType === 'companion' ? 'soft' : 'outline'" size="xs" @click="sourceType = 'companion'" />
                <UButton label="远程 CDP（管理员）" :color="sourceType === 'remote_cdp' ? 'primary' : 'neutral'" :variant="sourceType === 'remote_cdp' ? 'soft' : 'outline'" size="xs" @click="sourceType = 'remote_cdp'" />
              </div>
              <div :class="$style.form">
                <UInput v-model="sourceName" placeholder="来源名称" aria-label="来源名称" />
                <template v-if="sourceType === 'remote_cdp'">
                  <UInput v-model="endpointUrl" placeholder="https://browser.example.com/cdp" aria-label="远程浏览器地址" :ui="{ base: $style.mono }" />
                  <UTextarea v-model="headerJson" :rows="3" placeholder="{&quot;Authorization&quot;:&quot;Bearer …&quot;}" aria-label="请求头 JSON" :ui="{ base: $style.mono }" />
                </template>
                <UTooltip :text="disabledReason" :disabled="!unavailable">
                  <span :class="$style.tipWrapBlock">
                    <UButton
                      :label="sourceType === 'companion' ? '生成一次性配对信息' : '保存远程浏览器'"
                      color="primary"
                      block
                      :disabled="unavailable || sourceBusy || (sourceType === 'remote_cdp' && !endpointUrl.trim())"
                    />
                  </span>
                </UTooltip>
              </div>
              <UAlert
                v-if="sourceType === 'companion' && insecure"
                color="warning"
                variant="subtle"
                description="当前平台不是 HTTPS。为防止配对令牌和浏览器流量泄露，生产环境助手会拒绝连接；请先为平台配置 HTTPS。"
                :class="$style.httpsWarn"
              />
              <div v-if="pairing" :class="$style.pairing">
                <p :class="$style.pairingTitle">配对令牌只显示这一次</p>
                <ol :class="$style.pairingSteps">
                  <li>安装 Node.js 22+，下载助手脚本</li>
                  <li>在脚本目录运行下面命令，Chrome/Edge 会使用独立资料目录启动</li>
                </ol>
                <div :class="$style.pairingActions">
                  <UTooltip :text="disabledReason" :disabled="!unavailable">
                    <span :class="$style.tipWrap">
                      <UButton label="下载助手" color="neutral" variant="outline" size="xs" :disabled="unavailable" />
                    </span>
                  </UTooltip>
                  <UButton label="复制命令" icon="i-lucide-copy" color="neutral" variant="outline" size="xs" />
                </div>
                <code :class="$style.pairingCommand">{{ pairingCommand }}</code>
              </div>
            </div>
          </div>
        </div>

        <div :class="$style.screen">
          <div :class="$style.frame">
            <div v-if="hasFrame" />
            <div v-else-if="attaching" :class="$style.frameState">
              <UIcon name="i-lucide-loader-circle" class="animate-spin" :class="$style.frameIcon" />
              正在连接当前会话的浏览器…
            </div>
            <div v-else :class="$style.frameState">
              <UIcon name="i-lucide-monitor" :class="$style.frameIcon" />
              输入合法网址并点击“打开”；需要登录时直接在此画面手动操作
            </div>
          </div>
          <aside v-if="showNetwork" :class="$style.network">
            <div :class="$style.networkHead">
              <div>
                <p :class="$style.networkTitle">捕获的接口与文件</p>
                <p :class="$style.networkText">分页线索会自动标注；认证头不展示</p>
              </div>
              <UTooltip :text="disabledReason" :disabled="!unavailable">
                <span :class="$style.tipWrap">
                  <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="xs" square aria-label="刷新接口请求" :disabled="unavailable" />
                </span>
              </UTooltip>
            </div>
            <div :class="$style.networkList">
              <p v-if="captures.length === 0" :class="$style.networkEmpty">操作页面后，请求会显示在这里</p>
              <div v-for="item in captures" :key="item.id" :class="$style.capture">
                <div :class="$style.captureTags">
                  <span :class="$style.method">{{ item.method }}</span>
                  <span :data-ok="item.status < 400 || undefined" :class="$style.code">{{ item.status }}</span>
                  <UBadge v-if="item.pagination" :label="`分页 · ${item.pagination.mode}`" color="info" variant="soft" size="xs" />
                  <UBadge v-if="item.isFile" label="文件" color="warning" variant="soft" size="xs" />
                </div>
                <p :class="$style.captureUrl">{{ item.url }}</p>
                <UButton v-if="item.isFile" label="保存到会话" icon="i-lucide-download" color="primary" variant="link" size="xs" :disabled="unavailable" />
              </div>
            </div>
          </aside>
        </div>
      </div>

      <div :class="$style.foot">
        <span>协同浏览器支持你旁观并随时参与；普通点击结束后{{ shortName }}会自动继续。登录等长操作可先暂停{{ shortName }}，完成后直接交还，无需关闭窗口。</span>
        <span :class="$style.footNote">密码只由你在隔离浏览器中输入</span>
      </div>
    </template>
  </UModal>
</template>

<style module>
/* ===== 大窗口 ===== */
.dialog {
  display: flex;
  width: min(1500px, 96vw);
  max-width: none;
  height: 88vh;
  flex-direction: column;
  overflow: hidden;
}

.bar {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
}

.barIcon {
  width: 15px;
  height: 15px;
  color: var(--ui-primary);
}

.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
}

.dot[data-on] {
  background: var(--status-success);
}

.status {
  --tone: var(--status-success);

  display: inline-flex;
  height: 32px;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 35%, transparent);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--tone) 10%, transparent);
  color: var(--tone);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.status[data-tone='warning'] {
  --tone: var(--status-warning);
}

.status[data-tone='info'] {
  --tone: var(--status-info);
}

.status :global(svg) {
  width: 12px;
  height: 12px;
}

.address {
  min-width: 160px;
  flex: 1;
}

.addressInput,
.mono {
  font-family: var(--font-code);
  font-size: var(--fs-xs);
}

/* 置灰按钮不响应指针事件，悬停提示挂在外层 span 上 */
.tipWrap {
  display: inline-flex;
}

.tipWrapBlock {
  display: flex;
}

.errorStrip {
  flex: none;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--status-error) 10%, transparent);
  color: var(--status-error);
  font-size: var(--fs-sm);
}

.errorStrip[data-ok] {
  background: color-mix(in srgb, var(--status-success) 10%, transparent);
  color: var(--status-success);
}

.stage {
  position: relative;
  min-height: 0;
  flex: 1;
  overflow: hidden;
}

.scrim {
  position: absolute;
  z-index: 20;
  inset: 0;
  background: var(--overlay-scrim);
  opacity: 0;
  pointer-events: none;
  transition: opacity 200ms;
}

.scrim[data-open] {
  opacity: 1;
  pointer-events: auto;
}

/* 浏览器来源抽屉：从顶部滑下 */
.drawer {
  position: absolute;
  z-index: 30;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  max-height: min(520px, 82%);
  flex-direction: column;
  overflow: hidden;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
  box-shadow: 0 24px 48px rgb(15 23 42 / 24%);
  opacity: 0;
  pointer-events: none;
  transform: translateY(-100%);
  transition: transform 240ms var(--ease-out), opacity 240ms var(--ease-out);
}

.drawer[data-open] {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}

@media (prefers-reduced-motion: reduce) {
  .scrim,
  .drawer {
    transition: none;
  }
}

.drawerHead {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-panel);
}

.drawerTitleRow {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
}

.drawerIcon {
  display: inline-flex;
  width: 28px;
  height: 28px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.drawerIcon :global(svg) {
  width: 14px;
  height: 14px;
}

.drawerTitle {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.drawerBusy {
  width: 13px;
  height: 13px;
  color: var(--ui-primary);
}

.drawerBody {
  display: grid;
  min-height: 0;
  flex: 1;
  grid-template-columns: 1fr;
  overflow-y: auto;
}

@media (min-width: 1024px) {
  .drawerBody {
    grid-template-columns: minmax(260px, 0.8fr) minmax(360px, 1.2fr);
  }
}

.sourceCol,
.formCol {
  padding: 16px;
}

.sourceCol {
  border-bottom: 1px solid var(--border);
}

@media (min-width: 1024px) {
  .sourceCol {
    border-right: 1px solid var(--border);
    border-bottom: 0;
  }
}

.sectionTitle {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.sectionText {
  margin: 2px 0 0;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  line-height: 20px;
}

.sourceList {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.sourceEmpty {
  margin: 0;
  padding: 24px 12px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
  color: var(--text-dim);
  font-size: var(--fs-sm);
  text-align: center;
}

.sourceCard {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
}

.sourceCard[data-selected] {
  border-color: color-mix(in srgb, var(--ui-primary) 35%, transparent);
  box-shadow: 0 0 0 1px var(--accent-agent-dim);
}

.sourceRadio {
  width: 16px;
  height: 16px;
  flex: none;
  margin-top: 2px;
  color: var(--ui-primary);
}

.sourceText {
  min-width: 0;
  flex: 1;
}

.sourceName {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sourceOnline {
  width: 12px;
  height: 12px;
  color: var(--text-dim);
}

.sourceOnline[data-online] {
  color: var(--status-success);
}

.sourceMeta {
  margin: 2px 0 0;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.typeTabs {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.form {
  display: grid;
  gap: 8px;
  margin-top: 12px;
}

.httpsWarn {
  margin-top: 12px;
}

.pairing {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--ui-primary) 35%, transparent);
  border-radius: 12px;
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.pairingTitle {
  margin: 0;
  font-size: var(--fs-xs);
  font-weight: 500;
}

.pairingSteps {
  margin: 4px 0 0;
  padding-left: 16px;
  font-size: var(--fs-xs);
  line-height: 20px;
  list-style: decimal;
}

.pairingActions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.pairingCommand {
  display: block;
  max-height: 64px;
  margin-top: 8px;
  padding: 8px;
  overflow: auto;
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
  font-family: var(--font-code);
  font-size: var(--fs-micro);
  line-height: 16px;
  word-break: break-all;
}

/* 画面区固定深色（照参考 #15171b） */
.screen {
  display: flex;
  height: 100%;
  min-height: 0;
  background: #15171b;
}

.frame {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 8px;
  overflow: auto;
}

.frameState {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: #8b9097;
  font-size: var(--fs-base);
  text-align: center;
}

.frameIcon {
  width: 38px;
  height: 38px;
  opacity: 0.4;
}

.network {
  width: 420px;
  flex: none;
  overflow: auto;
  border-left: 1px solid var(--border);
  background: var(--bg-panel);
}

.networkHead {
  position: sticky;
  z-index: 1;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-panel);
}

.networkTitle {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.networkText {
  margin: 0;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.networkList {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
}

.networkEmpty {
  margin: 0;
  padding: 48px 0;
  color: var(--text-dim);
  font-size: var(--fs-sm);
  text-align: center;
}

.capture {
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

.captureTags {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-xs);
}

.method {
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  font-weight: 600;
}

.code {
  color: var(--status-error);
}

.code[data-ok] {
  color: var(--status-success);
}

.captureUrl {
  margin: 6px 0 0;
  color: var(--text-muted);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  line-height: 16px;
  word-break: break-all;
}

.foot {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 16px;
  border-top: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text-muted);
  font-size: var(--fs-xs);
}

.footNote {
  flex: none;
  color: var(--text-dim);
}

/* ===== 画中画 ===== */
.pip {
  position: fixed;
  z-index: 70;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--border-visible);
  border-radius: 12px;
  background: #15171b;
  box-shadow: 0 20px 54px rgb(15 23 42 / 38%);
  transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
}

.pip[data-active] {
  border-color: var(--ui-primary);
  box-shadow: 0 26px 64px rgb(15 23 42 / 48%);
}

.pipHead {
  display: flex;
  height: 44px;
  flex: none;
  align-items: stretch;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.pipDrag {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  cursor: grab;
  outline: none;
  text-align: left;
  touch-action: none;
  user-select: none;
}

.pipDrag[data-dragging] {
  cursor: grabbing;
}

.pipDrag:hover,
.pipDrag:focus-visible {
  background: var(--bg-hover);
}

.pipGrip {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--text-muted);
}

.pipTitles {
  min-width: 0;
  flex: 1;
}

.pipTitle,
.pipSubtitle {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pipTitle {
  color: var(--text-primary);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.pipSubtitle {
  color: var(--text-dim);
  font-size: var(--fs-micro);
}

.pipIconButton {
  width: 44px;
  flex: none;
  justify-content: center;
  border-left: 1px solid var(--border);
  border-radius: 0;
}

.pipClose:hover {
  color: var(--status-error);
}

.pipBody {
  position: relative;
  min-height: 0;
  flex: 1;
  background: #15171b;
}

.pipState {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: #8b9097;
  font-size: var(--fs-xs);
}

.pipState :global(svg) {
  width: 25px;
  height: 25px;
  opacity: 0.4;
}

.pipSize {
  position: absolute;
  z-index: 10;
  right: 48px;
  bottom: 8px;
  padding: 4px 8px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-family: var(--font-code);
  font-size: var(--fs-micro);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.pipFoot {
  position: relative;
  z-index: 10;
  display: flex;
  height: 44px;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 48px 0 12px;
  border-top: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text-dim);
  cursor: ns-resize;
  font-size: var(--fs-micro);
  font-weight: 500;
  outline: none;
  touch-action: none;
  user-select: none;
}

.pipFoot[data-resizing] {
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.pipFoot:focus-visible {
  box-shadow: inset 0 0 0 2px var(--ui-primary);
}

.pipFootGrip {
  position: absolute;
  top: 0;
  left: 50%;
  width: 14px;
  height: 14px;
  color: var(--text-muted);
  transform: translate(-50%, -50%);
}

.pipFootIcon {
  width: 12px;
  height: 12px;
  flex: none;
}

.pipFootText {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pipResizeX,
.pipResizeXY {
  position: absolute;
  right: 0;
  display: flex;
  width: 44px;
  justify-content: flex-end;
  color: var(--text-muted);
  outline: none;
  touch-action: none;
  user-select: none;
}

.pipResizeX {
  z-index: 20;
  top: 44px;
  bottom: 44px;
  align-items: center;
  padding-right: 4px;
  cursor: ew-resize;
}

.pipResizeXY {
  z-index: 30;
  bottom: 0;
  height: 44px;
  align-items: flex-end;
  padding: 8px;
  border-top-left-radius: 12px;
  color: var(--text-dim);
  cursor: nwse-resize;
}

.pipResizeX:hover,
.pipResizeXY:hover,
.pipResizeX:focus-visible,
.pipResizeXY:focus-visible {
  background: var(--bg-hover);
}

.pipResizeX[data-resizing],
.pipResizeXY[data-resizing] {
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.pipResizeX :global(svg),
.pipResizeXY :global(svg) {
  width: 17px;
  height: 17px;
}

.rotate {
  transform: rotate(90deg);
}
</style>
