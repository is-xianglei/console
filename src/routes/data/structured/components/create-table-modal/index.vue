<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/data-integration/datasets'
import type { CreateTableResult, DatasetImportJob, DatasetImportStatus } from '@/interfaces/data-integration/model'
import { FIELD_TYPES, FIELD_TYPE_LABELS, errorText, isAbortError } from '../../field-contract'
import {
  ACTIVE_STATUSES,
  IMPORT_FILE_ACCEPT,
  IMPORT_POLL_MS,
  IMPORT_STATUS_LABELS,
  POLLING_STATUSES,
  PREVIEW_PAGE_SIZES,
  buildCreateTablePayload,
  columnsFromJob,
  duplicateFieldKeys,
  emptyColumn,
  fileMetaText,
  importFailureText,
  importProgressLabel,
  importProgressPercent,
  pickImportFile,
  progressBarWidth,
  readyNotice,
  sampleHeader,
  sampleRowsFromJob,
  serverProgressOf,
  validateCreateTable,
  withoutExtension,
  type ColumnDraft,
  type ProgressMode,
} from './create-table-model'

/**
 * 在线新建表格：上传一个 CSV / Excel 由后端解析出字段（导入两步，轮询解析与导入进度），或直接定义空表。
 * 解析或提交中不能用 Esc、遮罩、右上角关闭；底部「取消」只在提交中禁用（照参考），关闭时中止上传和轮询。
 */
defineOptions({ name: 'CreateTableModal' })

const emit = defineEmits<{
  close: []
  created: [result: CreateTableResult]
}>()

const fileInput = ref<HTMLInputElement | null>(null)
const file = ref<File | null>(null)
const blankMode = ref(false)
const name = ref('')
const columns = ref<ColumnDraft[]>([])
const sampleRows = ref<string[][]>([])
const rowCount = ref(0)
const sheetName = ref('')
const jobId = ref('')
const status = ref<DatasetImportStatus | null>(null)
const phase = ref('')
const mode = ref<ProgressMode>('inspection')
const uploadPercent = ref(0)
const serverPercent = ref(0)
const elapsedSeconds = ref(0)
const parsing = ref(false)
const submitting = ref(false)
/** commit 请求在途：这期间不轮询，避免读到提交前的旧状态把字段设置冲掉。 */
const committing = ref(false)
const dragging = ref(false)
const error = ref('')
const notice = ref('')
const previewOpen = ref(false)
const previewPage = ref(1)
const previewPageSize = ref(20)

let startedAt: number | null = null
let uploadController: AbortController | null = null

const busy = computed(() => parsing.value || submitting.value)
const hasSource = computed(() => Boolean(file.value) || blankMode.value)
const duplicates = computed(() => duplicateFieldKeys(columns.value))
const previewPages = computed(() => Math.max(1, Math.ceil(sampleRows.value.length / previewPageSize.value)))
const pagedSampleRows = computed(() => sampleRows.value.slice((previewPage.value - 1) * previewPageSize.value, previewPage.value * previewPageSize.value))
const progressPercent = computed(() => importProgressPercent(status.value, mode.value, uploadPercent.value, serverPercent.value))
const progressLabel = computed(() => importProgressLabel(status.value, phase.value, uploadPercent.value))
const progressColor = computed(() => {
  if (status.value === 'failed') return 'error' as const
  if (status.value === 'ready' || status.value === 'completed') return 'success' as const
  return 'primary' as const
})
const typeItems = FIELD_TYPES.map((type) => ({ value: type, label: `${FIELD_TYPE_LABELS[type]}（${type}）` }))
const previewSizeItems = PREVIEW_PAGE_SIZES.map((size) => ({ value: size, label: String(size) }))

// ===== 已耗时：解析或提交中每 250ms 刷新 =====
let elapsedTimer: ReturnType<typeof setInterval> | undefined
watch([file, parsing, submitting], () => {
  clearInterval(elapsedTimer)
  elapsedTimer = undefined
  if (!file.value || (!parsing.value && !submitting.value)) return
  const tick = () => {
    if (startedAt != null) elapsedSeconds.value = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  }
  tick()
  elapsedTimer = setInterval(tick, 250)
})

// ===== 轮询导入任务：queued / parsing / import_queued / importing 时每 1200ms 一次，开始时立即一次 =====
let pollTimer: ReturnType<typeof setInterval> | undefined
let pollingJobId = ''
let pollToken = 0
let pollInFlight = false

function stopPolling() {
  clearInterval(pollTimer)
  pollTimer = undefined
  pollingJobId = ''
  pollToken += 1
}

function startPolling(id: string) {
  stopPolling()
  pollingJobId = id
  const token = pollToken
  const poll = async () => {
    if (pollInFlight) return
    pollInFlight = true
    try {
      const job = await datasetsApi.getImportJob(id)
      if (token === pollToken) applyJob(job)
    } catch (caught) {
      if (token !== pollToken) return
      parsing.value = false
      submitting.value = false
      error.value = errorText(caught, '无法查询后台导入进度，请稍后重试')
      // 任务不存在或无权访问时不再重试；网络或服务端错误继续按间隔重试
      if (caught instanceof ApiError && caught.status >= 400 && caught.status < 500) stopPolling()
    } finally {
      pollInFlight = false
    }
  }
  pollTimer = setInterval(() => { void poll() }, IMPORT_POLL_MS)
  void poll()
}

watch([jobId, status, committing], () => {
  const shouldPoll = Boolean(jobId.value) && status.value !== null && POLLING_STATUSES.has(status.value) && !committing.value
  if (!shouldPoll) {
    if (pollTimer) stopPolling()
    return
  }
  if (pollingJobId !== jobId.value) startPolling(jobId.value)
})

function applyJob(job: DatasetImportJob) {
  status.value = job.status
  phase.value = job.phase || IMPORT_STATUS_LABELS[job.status] || ''
  serverPercent.value = serverProgressOf(job)
  if (job.status === 'ready') {
    uploadPercent.value = 100
    columns.value = columnsFromJob(job)
    sampleRows.value = sampleRowsFromJob(job)
    rowCount.value = job.rowcount ?? 0
    sheetName.value = job.sheet_name || '第一个工作表'
    previewPage.value = 1
    previewOpen.value = false
    parsing.value = false
    submitting.value = false
    notice.value = readyNotice(job)
    return
  }
  if (job.status === 'completed' && job.result) {
    parsing.value = false
    submitting.value = false
    emit('created', job.result)
    return
  }
  if (job.status === 'failed') {
    parsing.value = false
    submitting.value = false
    error.value = importFailureText(job, mode.value)
  }
}

function resetSource() {
  uploadController?.abort()
  uploadController = null
  stopPolling()
  file.value = null
  sampleRows.value = []
  rowCount.value = 0
  columns.value = []
  name.value = ''
  sheetName.value = ''
  jobId.value = ''
  status.value = null
  phase.value = ''
  mode.value = 'inspection'
  uploadPercent.value = 0
  serverPercent.value = 0
  elapsedSeconds.value = 0
  startedAt = null
  parsing.value = false
  submitting.value = false
  previewOpen.value = false
  notice.value = ''
  if (fileInput.value) fileInput.value.value = ''
}

async function uploadForParsing(selected: File): Promise<boolean> {
  stopPolling()
  parsing.value = true
  error.value = ''
  notice.value = ''
  file.value = selected
  blankMode.value = false
  name.value = withoutExtension(selected.name)
  sampleRows.value = []
  rowCount.value = 0
  columns.value = []
  sheetName.value = ''
  jobId.value = ''
  status.value = 'uploading'
  phase.value = '正在上传文件'
  mode.value = 'inspection'
  uploadPercent.value = 0
  serverPercent.value = 0
  elapsedSeconds.value = 0
  startedAt = Date.now()
  const controller = new AbortController()
  uploadController = controller
  try {
    const job = await datasetsApi.startImport(selected, {
      signal: controller.signal,
      onProgress: (percent) => { uploadPercent.value = percent },
    })
    if (uploadController !== controller) return false
    uploadController = null
    uploadPercent.value = 100
    jobId.value = job.job_id
    applyJob(job)
    return true
  } catch (caught) {
    if (isAbortError(caught) || uploadController !== controller) return false
    uploadController = null
    file.value = null
    sampleRows.value = []
    rowCount.value = 0
    columns.value = []
    jobId.value = ''
    status.value = null
    phase.value = ''
    uploadPercent.value = 0
    serverPercent.value = 0
    startedAt = null
    error.value = errorText(caught, '表格上传失败')
    parsing.value = false
    return false
  }
}

function acceptFiles(incoming: File[]) {
  const picked = pickImportFile(incoming)
  if (!picked.file) {
    error.value = picked.error
    return
  }
  void uploadForParsing(picked.file).then((success) => {
    if (success && picked.ignoredNotice) notice.value = picked.ignoredNotice
  })
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  acceptFiles(Array.from(input.files ?? []))
  input.value = ''
}

function onDrop(event: DragEvent) {
  dragging.value = false
  acceptFiles(Array.from(event.dataTransfer?.files ?? []))
}

function chooseFile() {
  fileInput.value?.click()
}

function enterBlankMode() {
  resetSource()
  blankMode.value = true
  columns.value = [emptyColumn(), emptyColumn()]
}

function leaveBlankMode() {
  blankMode.value = false
  columns.value = []
}

function setColumn(index: number, patch: Partial<ColumnDraft>) {
  columns.value = columns.value.map((column, columnIndex) => (columnIndex === index ? { ...column, ...patch } : column))
  error.value = ''
}

function setPrimaryKey(index: number, checked: boolean) {
  const column = columns.value[index]
  // 勾上主键同时设为非空；取消勾选时 nullable 保持原值
  setColumn(index, { pk: checked, nullable: checked ? false : column.nullable })
}

function addColumn() {
  columns.value = [...columns.value, emptyColumn()]
}

function removeColumn(index: number) {
  columns.value = columns.value.filter((_, columnIndex) => columnIndex !== index)
}

function isDuplicate(column: ColumnDraft): boolean {
  return duplicates.value.has(column.name.trim())
}

function changePreviewSize(size: number) {
  previewPageSize.value = size
  previewPage.value = 1
}

function clearMessages() {
  error.value = ''
  notice.value = ''
}

async function submit() {
  const message = validateCreateTable({
    hasFile: Boolean(file.value),
    blankMode: blankMode.value,
    status: status.value,
    name: name.value,
    columns: columns.value,
  })
  if (message) {
    error.value = message
    return
  }
  const payload = buildCreateTablePayload(name.value, columns.value, Boolean(file.value))
  submitting.value = true
  error.value = ''
  if (file.value) {
    const previous = { status: status.value, phase: phase.value, percent: serverPercent.value }
    mode.value = 'import'
    status.value = 'import_queued'
    phase.value = '正在提交导入任务'
    serverPercent.value = 0
    elapsedSeconds.value = 0
    startedAt = Date.now()
    committing.value = true
    try {
      const job = await datasetsApi.commitImport(jobId.value, payload)
      committing.value = false
      applyJob(job)
    } catch (caught) {
      committing.value = false
      // 提交被拒（字段契约不通过等）：退回提交前的状态，字段设置保留，改完可直接重提
      status.value = previous.status
      phase.value = previous.phase
      serverPercent.value = previous.percent
      error.value = errorText(caught, '创建失败，请检查字段设置后重试')
      submitting.value = false
    }
    return
  }
  try {
    const result = await datasetsApi.createTable(payload)
    emit('created', result)
  } catch (caught) {
    error.value = errorText(caught, '创建失败，请检查字段设置后重试')
    submitting.value = false
  }
}

function requestClose() {
  if (!busy.value) emit('close')
}

onBeforeUnmount(() => {
  uploadController?.abort()
  stopPolling()
  clearInterval(elapsedTimer)
})
</script>

<template>
  <UModal
    :open="true"
    title="在线新建表格"
    :dismissible="!busy"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) requestClose() }"
  >
    <template #content>
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-table-2" /></span>
        <h2 :class="$style.title">在线新建表格</h2>
        <UButton
          v-if="!busy"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          square
          aria-label="关闭"
          :class="$style.close"
          @click="requestClose"
        />
      </header>

      <main :class="$style.main">
        <section :class="$style.section">
          <div :class="$style.sectionHead">
            <h3 :class="$style.sectionTitle">数据来源</h3>
            <UButton v-if="!blankMode" label="没有文件，直接定义空表" color="primary" variant="link" size="sm" @click="enterBlankMode" />
          </div>
          <input ref="fileInput" type="file" multiple hidden :accept="IMPORT_FILE_ACCEPT" @change="onFileChange">

          <div v-if="file">
            <div :class="$style.fileCard">
              <span :class="$style.fileIcon"><UIcon name="i-lucide-file-spreadsheet" /></span>
              <div :class="$style.fileText">
                <p :class="$style.fileName" :title="file.name">{{ file.name }}</p>
                <p :class="$style.fileMeta">{{ fileMetaText(file.size, sheetName, columns.length, rowCount) }}</p>
              </div>
              <UButton label="替换" color="primary" variant="link" size="sm" :disabled="busy" @click="chooseFile" />
              <UTooltip text="移除当前表格">
                <UButton icon="i-lucide-trash-2" color="error" variant="ghost" square size="sm" aria-label="移除当前表格" :disabled="busy" @click="resetSource" />
              </UTooltip>
            </div>
            <div v-if="status" :class="$style.progress">
              <div :class="$style.progressText">
                <span :data-tone="status === 'failed' ? 'error' : undefined">{{ progressLabel }}</span>
                <span :class="$style.elapsed">已耗时 {{ elapsedSeconds }} 秒</span>
              </div>
              <UProgress
                :model-value="progressBarWidth(status, progressPercent)"
                :color="progressColor"
                size="xs"
                :class="{ [$style.pulse]: ACTIVE_STATUSES.has(status) }"
                aria-label="表格导入进度"
              />
            </div>
          </div>

          <div v-else-if="blankMode" :class="$style.blankBar">
            <UIcon name="i-lucide-circle-check" :class="$style.blankIcon" />
            <span>已选择直接定义空表，创建后可在“维护数据”中逐行录入。</span>
            <UButton label="重新选择" color="primary" variant="link" size="sm" :class="$style.blankReset" @click="leaveBlankMode" />
          </div>

          <button
            v-else
            type="button"
            :class="$style.dropzone"
            :data-dragging="dragging || undefined"
            @click="chooseFile"
            @dragenter.prevent="dragging = true"
            @dragover.prevent
            @dragleave="dragging = false"
            @drop.prevent="onDrop"
          >
            <UIcon :name="parsing ? 'i-lucide-loader-circle' : 'i-lucide-upload'" :class="[$style.dropIcon, { 'animate-spin': parsing }]" />
            <span :class="$style.dropTitle">{{ parsing ? '正在上传并等待后端解析…' : '拖入表格，或点击选择文件' }}</span>
          </button>
        </section>

        <template v-if="hasSource">
          <section :class="$style.section">
            <UFormField label="数据集名称" :ui="{ label: $style.fieldLabel }">
              <UInput v-model="name" placeholder="例如：设备台账" class="w-full" />
            </UFormField>
          </section>

          <section :class="$style.section">
            <div :class="$style.sectionHead">
              <h3 :class="$style.sectionTitle">字段设置</h3>
              <UButton v-if="blankMode" label="添加字段" icon="i-lucide-plus" color="primary" variant="link" size="sm" @click="addColumn" />
            </div>
            <div :class="$style.fieldTableWrap">
              <table :class="$style.fieldTable">
                <thead>
                  <tr>
                    <th>中文名</th>
                    <th>字段标识</th>
                    <th :class="$style.colType">数据类型</th>
                    <th :class="$style.colCheck">非空</th>
                    <th :class="$style.colCheck"><span :class="$style.pkHead"><UIcon name="i-lucide-key-round" />主键</span></th>
                    <th v-if="blankMode" :class="$style.colRemove"><span class="sr-only">删除</span></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(column, index) in columns" :key="column.id">
                    <td>
                      <UInput
                        :model-value="column.displayName"
                        placeholder="例如：设备名称"
                        :aria-label="`第 ${index + 1} 列中文名`"
                        class="w-full"
                        @update:model-value="(value: string) => setColumn(index, { displayName: value })"
                      />
                    </td>
                    <td>
                      <UInput
                        :model-value="column.name"
                        placeholder="例如：device_name"
                        title="字段标识必须唯一；以小写字母开头，仅允许小写字母、数字和下划线"
                        autocapitalize="none"
                        autocorrect="off"
                        :spellcheck="false"
                        :color="isDuplicate(column) ? 'error' : undefined"
                        :highlight="isDuplicate(column)"
                        :aria-invalid="isDuplicate(column) || undefined"
                        :aria-label="`第 ${index + 1} 列字段标识`"
                        :ui="{ base: $style.codeInput }"
                        class="w-full"
                        @update:model-value="(value: string) => setColumn(index, { name: value })"
                      />
                      <p v-if="isDuplicate(column)" :class="$style.fieldError" role="alert">字段标识重复，请为每一列使用唯一标识</p>
                    </td>
                    <td>
                      <USelect
                        :model-value="column.type"
                        :items="typeItems"
                        :aria-label="`${column.name || column.displayName || `第 ${index + 1} 列`} 字段类型`"
                        class="w-full"
                        @update:model-value="(value: ColumnDraft['type']) => setColumn(index, { type: value })"
                      />
                    </td>
                    <td :class="$style.center">
                      <UCheckbox
                        :model-value="!column.nullable || column.pk"
                        :disabled="column.pk"
                        :aria-label="`${column.name || column.displayName || `第 ${index + 1} 列`} 非空`"
                        @update:model-value="(value: boolean | 'indeterminate') => setColumn(index, { nullable: value !== true })"
                      />
                    </td>
                    <td :class="$style.center">
                      <UCheckbox
                        :model-value="column.pk"
                        color="warning"
                        :aria-label="`${column.name || column.displayName || `第 ${index + 1} 列`} 主键`"
                        @update:model-value="(value: boolean | 'indeterminate') => setPrimaryKey(index, value === true)"
                      />
                    </td>
                    <td v-if="blankMode" :class="$style.center">
                      <UButton
                        icon="i-lucide-trash-2"
                        color="error"
                        variant="ghost"
                        square
                        size="xs"
                        :aria-label="`删除第 ${index + 1} 列`"
                        :disabled="columns.length <= 1"
                        @click="removeColumn(index)"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section v-if="file" :class="[$style.section, $style.lastSection]">
            <UButton
              :label="previewOpen ? '收起数据样例' : `查看数据样例（前 ${sampleRows.length} 行）`"
              icon="i-lucide-eye"
              color="primary"
              variant="link"
              size="sm"
              :disabled="!sampleRows.length"
              @click="previewOpen = !previewOpen"
            />
            <div v-if="previewOpen" :class="$style.sample">
              <div :class="$style.sampleScroll">
                <table :class="$style.sampleTable">
                  <thead>
                    <tr>
                      <th :class="$style.sampleIndex">#</th>
                      <th v-for="column in columns" :key="column.id">{{ sampleHeader(column) }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, rowIndex) in pagedSampleRows" :key="`${previewPage}-${rowIndex}`">
                      <td :class="$style.sampleIndex">{{ (previewPage - 1) * previewPageSize + rowIndex + 1 }}</td>
                      <td v-for="(column, columnIndex) in columns" :key="column.id" :title="row[columnIndex]">{{ row[columnIndex] }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div :class="$style.samplePager">
                <span :class="$style.pageSize">
                  每页
                  <USelect
                    :model-value="previewPageSize"
                    :items="previewSizeItems"
                    size="xs"
                    aria-label="结构预览每页显示条数"
                    :class="$style.pageSizeSelect"
                    @update:model-value="changePreviewSize"
                  />
                  条
                </span>
                <UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" square size="xs" aria-label="样例上一页" :disabled="previewPage <= 1" @click="previewPage = Math.max(1, previewPage - 1)" />
                <span :class="$style.pageText">{{ previewPage }} / {{ previewPages }}</span>
                <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" square size="xs" aria-label="样例下一页" :disabled="previewPage >= previewPages" @click="previewPage = Math.min(previewPages, previewPage + 1)" />
              </div>
            </div>
          </section>
        </template>
      </main>

      <UAlert
        v-if="error || notice"
        :class="$style.message"
        :color="error ? 'error' : 'warning'"
        variant="subtle"
        :icon="error ? 'i-lucide-circle-x' : 'i-lucide-circle-check'"
        :title="error || notice"
        close
        @update:open="clearMessages"
      />

      <footer :class="$style.footer">
        <UButton label="取消" color="neutral" variant="outline" :disabled="submitting" @click="emit('close')" />
        <UButton
          :label="file ? '导入并创建' : '创建空表'"
          :icon="file ? 'i-lucide-upload' : 'i-lucide-table-2'"
          color="primary"
          :loading="submitting"
          :disabled="submitting || parsing || !hasSource || duplicates.size > 0"
          @click="submit"
        />
      </footer>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
