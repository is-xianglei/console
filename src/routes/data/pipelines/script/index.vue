<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { Pipeline, ScriptExecutionResult, ScriptVersion } from '@/interfaces/data-integration/model'
import { errorText } from '../../structured/field-contract'
import EditWizard from '../components/edit-wizard/index.vue'
import { isPublished, mergePipeline } from '../pipeline-model'
import { usePipelineToast } from '../use-pipeline-toast'
import CodeEditor from './components/code-editor/index.vue'
import ResultPanel from './components/result-panel/index.vue'
import VersionsDrawer from './components/versions-drawer/index.vue'
import {
  DRAFT_DEBOUNCE_MS,
  EDITOR_PLACEHOLDER,
  SPLIT_MAX,
  SPLIT_MIN,
  canSaveScript,
  checkItems,
  clampSplit,
  draftAction,
  dragSplit,
  elapsedText,
  exportFileName,
  failedResult,
  formatClock,
  inferColumnTypes,
  initialScript,
  isPythonPipeline,
  nextStepOf,
  parseTracebackLines,
  readDraft,
  readSplit,
  removeDraft,
  revertedScript,
  sampleColumnsOf,
  savedScriptOf,
  scriptLineCount,
  tidyPythonSource,
  writeDraft,
  writeSplit,
  type ResultKind,
} from './script-model'

/**
 * Python 脚本页：左边脚本工作台（头部、提示条、CodeMirror、操作栏），右边脚本输出，中间分栏可拖拽（比例存 localStorage）。
 * 执行不落库；保存由服务端重新执行并复验，通过才写入并冻结一版。未保存的编辑自动缓存为草稿，再次进入时恢复。
 * 已发布时脚本只读，仍可执行核对输出。整页不滚动，只在面板内部滚动。
 */
defineOptions({ name: 'DataPipelineScriptPage' })

const route = useRoute()
const router = useRouter()
const toast = usePipelineToast()

const pipelineId = computed(() => Number(route.params.pipelineId))
const pipeline = ref<Pipeline | null>(null)
const loading = ref(true)
const loadError = ref('')
const script = ref('')
const savedScript = ref('')
const executing = ref(false)
const saving = ref(false)
const result = ref<ScriptExecutionResult | null>(null)
const resultKind = ref<ResultKind>('execute')
/** 当前内容执行成功且格式合法时记下，保存门槛据此判断；服务端保存时仍会复验。 */
const validatedScript = ref<string | null>(null)
/** 最近一次执行过的内容（不论成败），驱动「已执行当前内容」。 */
const executedScript = ref<string | null>(null)
const timeoutLimit = ref<number | null>(null)
const elapsedSeconds = ref(0)
const draftRestoredAt = ref<string | null>(null)
const versionsOpen = ref(false)
const versions = ref<ScriptVersion[] | null>(null)
const versionsLoading = ref(false)
const helpOpen = ref(false)
const wizardOpen = ref(false)
const showNextSteps = ref(false)
const confirm = ref<{ kind: 'revert' } | { kind: 'restore'; version: ScriptVersion } | null>(null)
const splitPercent = ref(readSplit())
const splitContainer = ref<HTMLDivElement | null>(null)
const editor = ref<InstanceType<typeof CodeEditor> | null>(null)

let abortController: AbortController | null = null
let cancelledByUser = false
let elapsedTimer: ReturnType<typeof setInterval> | undefined
let loadRequest = 0

const published = computed(() => Boolean(pipeline.value && isPublished(pipeline.value)))
const wrongEngine = computed(() => Boolean(pipeline.value && !isPythonPipeline(pipeline.value)))
const dirty = computed(() => script.value !== savedScript.value)
const canSave = computed(() => canSaveScript({
  loaded: Boolean(pipeline.value),
  published: published.value,
  executing: executing.value,
  saving: saving.value,
  script: script.value,
  validatedScript: validatedScript.value,
}))
const sampleColumns = computed(() => sampleColumnsOf(result.value))
const columnTypes = computed(() => (result.value ? inferColumnTypes(result.value.sample, sampleColumns.value) : {}))
const tracebackLines = computed(() => (result.value?.traceback ? parseTracebackLines(result.value.traceback) : []))
const checks = computed(() => checkItems({ script: script.value, executedScript: executedScript.value, result: result.value }))
const nextStep = computed(() => nextStepOf({
  published: published.value,
  showNextSteps: showNextSteps.value,
  resultKind: resultKind.value,
  result: result.value,
  dirty: dirty.value,
}))
const gridColumns = computed(() => `minmax(460px, ${splitPercent.value}fr) 10px minmax(400px, ${100 - splitPercent.value}fr)`)
const statusText = computed(() => {
  if (dirty.value) return ''
  return savedScript.value ? `最近保存时间 · ${formatClock(pipeline.value?.updated_at)}` : '尚未保存'
})
const confirmTitle = computed(() => (confirm.value?.kind === 'restore' ? `恢复 v${confirm.value.version.version_no} 到编辑器` : '放弃修改'))
const confirmDescription = computed(() => (confirm.value?.kind === 'restore'
  ? '当前编辑器中的内容将被该版本覆盖，未保存的修改会丢失；恢复后需重新执行校验才能保存。'
  : '将丢弃当前未保存的修改，回退到最近一次保存的脚本，草稿缓存一并清除。'))

// ===== 加载 =====
async function load() {
  const current = ++loadRequest
  const id = pipelineId.value
  loading.value = true
  loadError.value = ''
  pipeline.value = null
  if (!Number.isSafeInteger(id) || id <= 0) {
    loading.value = false
    return
  }
  try {
    const loaded = await pipelinesApi.getPipeline(id)
    if (current !== loadRequest) return
    const saved = savedScriptOf(loaded)
    const initial = initialScript(saved, readDraft(id))
    pipeline.value = loaded
    savedScript.value = saved
    script.value = initial.script
    draftRestoredAt.value = initial.restoredAt
    validatedScript.value = null
    executedScript.value = null
    result.value = null
    showNextSteps.value = false
  } catch (caught) {
    if (current === loadRequest) loadError.value = errorText(caught, '流水线加载失败')
  } finally {
    if (current === loadRequest) loading.value = false
  }
}

// 离开本页时 route 先变、组件后卸载，这一拍不能拿别的页面参数去重新加载
watch(pipelineId, () => {
  if (route.name === 'data-pipeline-script') void load()
}, { immediate: true })

// 编辑即缓存草稿（防抖 500ms），已发布只读不写
watchDebounced(script, (value) => {
  if (!pipeline.value) return
  const action = draftAction({ script: value, saved: savedScript.value, published: published.value })
  if (action === 'write') writeDraft(pipeline.value.id, value)
  else if (action === 'remove') removeDraft(pipeline.value.id)
}, { debounce: DRAFT_DEBOUNCE_MS })

function clearDraft() {
  if (pipeline.value) removeDraft(pipeline.value.id)
  draftRestoredAt.value = null
}

function resetValidation() {
  validatedScript.value = null
  executedScript.value = null
}

// 执行读秒：每 500ms 刷新一次
watch(executing, (value) => {
  clearInterval(elapsedTimer)
  if (!value) return
  const started = Date.now()
  elapsedSeconds.value = 0
  elapsedTimer = setInterval(() => { elapsedSeconds.value = Math.floor((Date.now() - started) / 1000) }, 500)
})

// ===== 执行与取消 =====
async function execute() {
  const target = pipeline.value
  if (!target || executing.value) return
  if (!script.value.trim()) {
    toast.warning('脚本内容为空，无法执行')
    return
  }
  const content = script.value
  const controller = new AbortController()
  abortController = controller
  cancelledByUser = false
  executing.value = true
  resultKind.value = 'execute'
  try {
    const response = await pipelinesApi.executeScript(target.id, content, controller.signal)
    result.value = response
    if (response.timeout_seconds) timeoutLimit.value = response.timeout_seconds
    executedScript.value = content
    validatedScript.value = response.ok && response.format_valid ? content : null
  } catch (caught) {
    // 用户取消：结果保持上一次的值（照参考）
    if (cancelledByUser) return
    validatedScript.value = null
    result.value = failedResult(errorText(caught, '执行请求失败'))
  } finally {
    cancelledByUser = false
    executing.value = false
    if (abortController === controller) abortController = null
  }
}

function cancel() {
  const target = pipeline.value
  if (!target || !executing.value) return
  cancelledByUser = true
  abortController?.abort()
  // 尽力终止服务端执行，失败不影响前端已取消
  pipelinesApi.cancelScript(target.id).catch(() => undefined)
  toast.info('已取消本次执行')
}

// ===== 保存 =====
async function save() {
  const target = pipeline.value
  if (!target || saving.value) return
  if (!canSave.value) {
    toast.warning('当前内容还不能保存', '请先执行编辑器中的当前内容，并通过输出格式校验。')
    return
  }
  const content = script.value
  saving.value = true
  resultKind.value = 'save'
  try {
    const response = await pipelinesApi.saveScript(target.id, content)
    pipeline.value = response.pipeline
    savedScript.value = content
    clearDraft()
    result.value = response.execution
    if (response.execution.timeout_seconds) timeoutLimit.value = response.execution.timeout_seconds
    showNextSteps.value = true
    toast.success('脚本已保存', `输出 ${response.execution.row_count} 行，格式校验通过。`)
  } catch (caught) {
    // 失败不弹提示，结果卡显示「保存失败」与原因；校验状态不清，保存按钮仍可点（照参考）
    result.value = failedResult(errorText(caught, '保存请求失败'))
  } finally {
    saving.value = false
  }
}

// ===== 放弃修改、放弃草稿、恢复版本 =====
function revert() {
  script.value = revertedScript(savedScript.value)
  clearDraft()
  resetValidation()
}

function discardDraft() {
  revert()
  toast.info('已放弃草稿，恢复为已保存版本')
}

function restoreVersion(version: ScriptVersion) {
  script.value = version.script
  resetValidation()
  toast.info(`已恢复 v${version.version_no} 到编辑器`, '恢复后需重新执行并通过格式校验，才能保存为最新版本。')
}

function askRestore(version: ScriptVersion) {
  // 先关抽屉再弹确认，避免两层遮罩叠在一起
  versionsOpen.value = false
  confirm.value = { kind: 'restore', version }
}

function confirmAction() {
  const current = confirm.value
  confirm.value = null
  if (current?.kind === 'restore') restoreVersion(current.version)
  else if (current?.kind === 'revert') revert()
}

async function openVersions() {
  const target = pipeline.value
  if (!target) return
  versionsOpen.value = true
  versionsLoading.value = true
  try {
    const response = await pipelinesApi.listScriptVersions(target.id)
    versions.value = Array.isArray(response?.items) ? response.items : []
  } catch (caught) {
    toast.error('历史版本加载失败', errorText(caught, '请稍后重试。'))
    versionsOpen.value = false
  } finally {
    versionsLoading.value = false
  }
}

// ===== 格式化、导出、行号跳转 =====
function formatScript() {
  if (published.value || !editor.value) return
  editor.value.format(tidyPythonSource)
  toast.success('已格式化', '已自动缩进并整理空白（Tab→空格、行尾空白、多余空行）。')
}

function exportScript() {
  if (!script.value.trim()) {
    toast.warning('脚本内容为空，无可导出内容')
    return
  }
  const fileName = exportFileName()
  const url = URL.createObjectURL(new Blob([script.value], { type: 'text/x-python;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
  toast.success('脚本已导出', fileName)
}

function jumpToLine(line: number) {
  editor.value?.jumpToLine(line)
}

// ===== 发布向导 =====
function onWizardSaved(updated: Pipeline) {
  wizardOpen.value = false
  if (pipeline.value) pipeline.value = mergePipeline(pipeline.value, updated)
}

// ===== 快捷键：⌘/Ctrl+Enter 执行，⌘/Ctrl+S 保存 =====
function onKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || !pipeline.value || wrongEngine.value) return
  if (event.key === 'Enter') {
    event.preventDefault()
    // 参考在保存中按快捷键仍会执行；这里和按钮一致，保存中不执行
    if (!saving.value) void execute()
  } else if (event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (!saving.value) void save()
  }
}

onMounted(() => document.addEventListener('keydown', onKeydown))

// ===== 分栏拖拽：松开时写入比例；键盘左右键每次 2% =====
function onSplitPointerDown(event: PointerEvent) {
  event.preventDefault()
  const startX = event.clientX
  const startPercent = splitPercent.value
  const onMove = (moveEvent: PointerEvent) => {
    const width = splitContainer.value?.getBoundingClientRect().width ?? 0
    splitPercent.value = dragSplit(startPercent, moveEvent.clientX - startX, width)
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    writeSplit(splitPercent.value)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp, { once: true })
}

function onSplitKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  splitPercent.value = clampSplit(splitPercent.value + (event.key === 'ArrowLeft' ? -2 : 2))
  writeSplit(splitPercent.value)
}

function goBack() {
  void router.push({ name: 'data-pipelines' })
}

onBeforeUnmount(() => {
  loadRequest += 1
  document.removeEventListener('keydown', onKeydown)
  clearInterval(elapsedTimer)
  if (executing.value) {
    cancelledByUser = true
    abortController?.abort()
  }
})
</script>

<template>
  <main :class="$style.page">
    <p v-if="loading" :class="$style.loading" role="status">加载中...</p>

    <UEmpty
      v-else-if="loadError || !pipeline"
      :class="$style.fallback"
      variant="naked"
      icon="i-lucide-triangle-alert"
      :title="loadError || '流水线不存在'"
      :ui="{ avatar: $style.warnIcon }"
    >
      <template #actions>
        <UButton label="返回数据流水线" color="neutral" variant="outline" @click="goBack" />
      </template>
    </UEmpty>

    <UEmpty v-else-if="wrongEngine" :class="$style.fallback" variant="naked" icon="i-lucide-file-code-2" :title="`「${pipeline.name}」不是 Python 脚本流水线。`">
      <template #actions>
        <UButton label="返回数据流水线" color="neutral" variant="outline" @click="goBack" />
      </template>
    </UEmpty>

    <div v-else ref="splitContainer" :class="$style.split" :style="{ gridTemplateColumns: gridColumns }">
      <!-- 左：脚本工作台 -->
      <section :class="$style.panel" aria-label="脚本工作台">
        <header :class="$style.panelHead">
          <span :class="$style.headIcon" data-tone="info" aria-hidden="true"><UIcon name="i-lucide-file-code-2" /></span>
          <div :class="$style.headText">
            <div :class="$style.titleLine">
              <h1 :class="$style.title" :title="pipeline.name">{{ pipeline.name }}</h1>
              <UBadge label="Python 脚本" color="info" variant="soft" size="xs" :class="$style.badge" />
              <UBadge :label="published ? '已发布' : '未发布'" :color="published ? 'primary' : 'neutral'" variant="soft" size="xs" :class="[$style.badge, $style.pill]" />
            </div>
            <p v-if="pipeline.description" :class="$style.subtitle" :title="pipeline.description">{{ pipeline.description }}</p>
          </div>
          <div :class="$style.headActions">
            <UTooltip v-if="!published" text="打开编辑向导：执行预览 → 设置字段契约 → 发布">
              <UButton label="发布向导" icon="i-lucide-rocket" color="primary" variant="soft" @click="wizardOpen = true" />
            </UTooltip>
            <UPopover v-model:open="helpOpen" :content="{ align: 'end' }">
              <UButton
                icon="i-lucide-circle-help"
                :color="helpOpen ? 'primary' : 'neutral'"
                :variant="helpOpen ? 'soft' : 'outline'"
                square
                aria-label="输出约定、执行环境与平台限制"
                title="输出约定、执行环境与平台限制"
              />
              <template #content>
                <div :class="$style.help">
                  <h4 :class="$style.helpTitle">输出约定与执行环境</h4>
                  <ul :class="$style.helpList">
                    <li>最终结果赋值给 <code>result</code>，类型 list[dict]：每行一个 {列名: 值} 对象；pandas DataFrame 可直接赋值。</li>
                    <li>执行不落库；「保存」时平台重新执行并复验输出格式，通过才写入。</li>
                    <li>执行环境自带 requests / httpx / pandas / pymysql / openpyxl 等依赖。</li>
                    <li>单次输出上限 50,000 行{{ timeoutLimit ? `；执行时限 ${timeoutLimit} 秒` : '' }}，超限执行会失败。</li>
                    <li>任务池声明增量游标后，脚本上下文注入 <code>OB_RUN_PARAMS</code>（含 cursor_column / cursor_since / full_refresh），脚本可据此只拉取新数据。</li>
                    <li>流水线发布后脚本封版只读；变更需新建流水线。</li>
                  </ul>
                </div>
              </template>
            </UPopover>
            <UTooltip text="返回数据流水线">
              <UButton icon="i-lucide-arrow-left" color="neutral" variant="outline" square aria-label="返回数据流水线" @click="goBack" />
            </UTooltip>
          </div>
        </header>

        <div v-if="published" :class="$style.strip" data-tone="warning">
          <UIcon name="i-lucide-triangle-alert" />
          <span>流水线已发布，脚本已封版只读；仍可执行脚本核对输出。如需变更，请新建流水线。</span>
        </div>
        <div v-else-if="draftRestoredAt !== null" :class="$style.strip" data-tone="info">
          <UIcon name="i-lucide-file-code-2" />
          <span :class="$style.stripText">已恢复你上次未保存的编辑草稿（{{ formatClock(draftRestoredAt) }}）。</span>
          <UButton label="放弃草稿" color="info" variant="outline" size="xs" @click="discardDraft" />
        </div>

        <div :class="$style.editor">
          <CodeEditor ref="editor" v-model="script" :readonly="published" :placeholder="EDITOR_PLACEHOLDER" aria-label="Python 脚本" />
        </div>

        <footer :class="$style.toolbar">
          <UTooltip v-if="executing" text="取消本次执行（内核侧将终止）">
            <UButton label="取消" icon="i-lucide-square" color="error" variant="soft" @click="cancel" />
          </UTooltip>
          <UTooltip v-else text="在内核中真实执行编辑器当前内容（⌘/Ctrl+Enter）">
            <UButton label="执行" icon="i-lucide-play" color="primary" :disabled="saving" @click="execute" />
          </UTooltip>
          <template v-if="!published">
            <UTooltip :text="canSave ? '保存脚本（⌘/Ctrl+S；平台会重新执行并复验输出格式）' : '保存前请先通过上方三项检查'">
              <UButton
                :label="saving ? '校验并保存中...' : '保存'"
                :icon="saving ? undefined : 'i-lucide-save'"
                color="primary"
                variant="outline"
                :loading="saving"
                :disabled="!canSave"
                @click="save"
              />
            </UTooltip>
            <UTooltip v-if="dirty" text="放弃当前修改，回退到最近一次保存的脚本">
              <UButton label="放弃修改" icon="i-lucide-rotate-ccw" color="neutral" variant="outline" :disabled="executing || saving" @click="confirm = { kind: 'revert' }" />
            </UTooltip>
            <UTooltip text="一键格式化：语法感知自动缩进 + 整理空白（Tab→空格、行尾空白、多余空行）">
              <UButton label="格式化" icon="i-lucide-wand-sparkles" color="neutral" variant="outline" :disabled="executing || saving" @click="formatScript" />
            </UTooltip>
          </template>
          <UTooltip text="查看脚本的保存历史，可查看或恢复任一版本">
            <UButton label="历史版本" icon="i-lucide-history" color="neutral" variant="outline" :disabled="executing || saving" @click="openVersions" />
          </UTooltip>
          <UTooltip text="导出当前脚本为 .py 文件（文件名含时间戳，便于归档）">
            <UButton label="导出脚本" icon="i-lucide-download" color="neutral" variant="outline" :disabled="executing || saving" @click="exportScript" />
          </UTooltip>
          <span v-if="dirty" :class="$style.dirty"><span :class="$style.dot" aria-hidden="true" />有未保存修改 · 草稿已自动缓存</span>
          <span v-else :class="$style.status">{{ statusText }}</span>
          <span :class="$style.shortcuts">
            <UIcon name="i-lucide-keyboard" />
            <span><kbd>⌘/Ctrl+Enter</kbd> 执行</span>
            <span><kbd>⌘/Ctrl+S</kbd> 保存</span>
            <span class="mono">{{ scriptLineCount(script) }} 行</span>
          </span>
        </footer>
      </section>

      <div
        :class="$style.handle"
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        aria-label="调整编辑器与结果区分栏比例"
        :aria-valuenow="splitPercent"
        :aria-valuemin="SPLIT_MIN"
        :aria-valuemax="SPLIT_MAX"
        @pointerdown="onSplitPointerDown"
        @keydown="onSplitKeydown"
      >
        <span :class="$style.handleBar" />
      </div>

      <!-- 右：脚本输出 -->
      <section :class="$style.panel" aria-label="脚本输出">
        <header :class="$style.panelHead">
          <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-terminal" /></span>
          <div :class="$style.headText">
            <h2 :class="$style.title">脚本输出</h2>
          </div>
          <span v-if="executing" :class="$style.elapsed">{{ elapsedText(elapsedSeconds, timeoutLimit, 'header') }}</span>
        </header>
        <div :class="$style.output">
          <ResultPanel
            :result="result"
            :result-kind="resultKind"
            :executing="executing"
            :saving="saving"
            :elapsed-seconds="elapsedSeconds"
            :timeout-limit="timeoutLimit"
            :sample-columns="sampleColumns"
            :column-types="columnTypes"
            :traceback-lines="tracebackLines"
            :checks="checks"
            :next-step="nextStep"
            @cancel="cancel"
            @jump="jumpToLine"
            @open-wizard="wizardOpen = true"
            @dismiss-next="showNextSteps = false"
          />
        </div>
      </section>
    </div>

    <VersionsDrawer
      v-if="versionsOpen"
      :versions="versions"
      :loading="versionsLoading"
      :readonly="published"
      @close="versionsOpen = false"
      @restore="askRestore"
    />

    <EditWizard v-if="wizardOpen && pipeline" :pipeline="pipeline" @close="wizardOpen = false" @saved="onWizardSaved" />

    <UModal
      :open="confirm !== null"
      :title="confirmTitle"
      :description="confirmDescription"
      :ui="{ content: $style.confirm }"
      @update:open="(open: boolean) => { if (!open) confirm = null }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="confirm = null" />
        <UButton :label="confirm?.kind === 'restore' ? '恢复' : '放弃修改'" color="error" @click="confirmAction" />
      </template>
    </UModal>
  </main>
</template>

<style module src="./index.module.css"></style>
