<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import * as curatedApi from '@/http/data-integration/curated'
import * as datasetsApi from '@/http/data-integration/datasets'
import type { ExportFormat } from '@/interfaces/data-integration/api'
import type { DatasetSchemaColumn, ReviewDiff, ReviewRowEdit } from '@/interfaces/data-integration/model'
import { errorText } from '../../field-contract'
import { curatedStatusBadge, isPendingReview } from '../../lake-model'
import { alertClose } from '../curated-view/curated-model'
import ChangesView from './components/changes-view/index.vue'
import EditableGrid from './components/editable-grid/index.vue'
import ReviewGrid from './components/review-grid/index.vue'
import {
  REVIEW_DEFAULT_PAGE_SIZE,
  REVIEW_PAGE_SIZES,
  SNAPSHOT_CHANGED,
  UNSAVED_LOCK_TITLE,
  canEditCurrentRows,
  decisionBlockedText,
  decisionTitle,
  editsSavedText,
  exportedText,
  initialView,
  mappingDispatchMessage,
  mergeEdit,
  reviewPageText,
  saveBlockedText,
  staleDescription,
  versionSummary,
  viewTabs,
  type ReviewView,
} from './review-model'

/**
 * 成品数据集审核详情（居中弹窗）：待审核时三个视图（审核影响、上一已批准版本全量、本次接受后全量），
 * 本次全量可按主键修正非主键字段并保存；底栏通过或驳回。已决定的只有一张只读全量表，已批准的可导出。
 * review_id 就是数据集版本 ID：首次加载后把 review_id 钉住，之后翻页仍看同一版本，入湖新版本时才会出现过期横幅。
 * 点遮罩、Esc、右上角或「关闭」都先检查未保存的修改。
 */
defineOptions({ name: 'CuratedDetailModal' })

const props = defineProps<{
  datasetId: number
  datasetName: string
  datasetStatus: string
  pipelineName: string
}>()

const emit = defineEmits<{
  close: []
  /** 通过或驳回成功：父组件更新列表、广播数据资产变更并重新加载。 */
  'status-change': [id: number, status: 'approved' | 'rejected']
}>()

interface PendingConfirm {
  title: string
  description: string
  action: () => void
}

const status = ref(props.datasetStatus)
const view = ref<ReviewView>(initialView(props.datasetStatus))
const diff = ref<ReviewDiff | null>(null)
const schema = ref<Record<string, DatasetSchemaColumn>>({})
const schemaError = ref('')
const loading = ref(true)
const loadError = ref('')
const selectedReviewId = ref<number | undefined>()
const pageOffset = ref(0)
const pageSize = ref(REVIEW_DEFAULT_PAGE_SIZE)
const switching = ref(false)
const exporting = ref<ExportFormat | null>(null)
const exportMessage = ref('')
const actionError = ref('')
const editMessage = ref('')
const reviewAction = ref<'approve' | 'reject' | null>(null)
const edits = ref<ReviewRowEdit[]>([])
const saving = ref(false)
const pendingConfirm = ref<PendingConfirm | null>(null)
let loadToken = 0

const reviewPending = computed(() => isPendingReview(status.value))
const dirty = computed(() => edits.value.length > 0)
const pkCols = computed(() => diff.value?.pk ?? [])
const stale = computed(() => Boolean(diff.value?.review?.stale))
const canEdit = computed(() => canEditCurrentRows(status.value, diff.value))
const badge = computed(() => curatedStatusBadge(status.value))
const tabs = computed(() => viewTabs(diff.value))
const totalRows = computed(() => diff.value?.current?.total ?? 0)
const pagedView = computed(() => (view.value === 'current' ? diff.value?.current : view.value === 'previous' ? diff.value?.previous : null))
const pagedTotal = computed(() => pagedView.value?.total ?? 0)
const startIndex = computed(() => pagedView.value?.offset ?? pageOffset.value)
const pageText = computed(() => reviewPageText(pagedView.value, pageOffset.value, pageSize.value))
const pageSizeItems = REVIEW_PAGE_SIZES.map((size) => ({ value: size, label: String(size) }))
const showPager = computed(() => pagedTotal.value > 0 && (!reviewPending.value || view.value !== 'changes'))
// 参考在审核数据加载失败时仍可点通过，会批准一份没看过的数据，这里一并禁用
const decisionDisabled = computed(() => reviewAction.value !== null || stale.value || loading.value || Boolean(loadError.value) || !diff.value || saving.value || dirty.value)
const band = computed(() => {
  if (reviewPending.value) return { tone: 'warning', icon: 'i-lucide-clock', text: '发现新数据，请完成审核' }
  if (status.value === 'rejected') return { tone: 'error', icon: 'i-lucide-triangle-alert', text: '当前版本已拒绝' }
  return { tone: 'success', icon: 'i-lucide-circle-check', text: '当前没有新数据需要审核' }
})

/** 输入法组词中按 Esc 只取消候选词；点遮罩与 Esc 都走 requestClose。 */
const contentProps = {
  onEscapeKeyDown: (event: KeyboardEvent) => {
    if (event.isComposing) event.preventDefault()
  },
}

async function loadDiff() {
  const token = ++loadToken
  loading.value = true
  loadError.value = ''
  try {
    const result = await curatedApi.getReviewDiff(props.datasetId, {
      limit: pageSize.value,
      offset: pageOffset.value,
      review_id: selectedReviewId.value,
    })
    if (token !== loadToken) return
    diff.value = result
    // 钉住首次看到的审核版本：之后翻页、换每页条数都看同一版本，新版本入湖时由过期横幅提示切换
    if (selectedReviewId.value === undefined && result.review?.id != null) selectedReviewId.value = result.review.id
  } catch (caught) {
    if (token !== loadToken) return
    loadError.value = errorText(caught, '数据加载失败，请稍后重试')
  } finally {
    if (token === loadToken) loading.value = false
  }
}

async function loadSchema() {
  schemaError.value = ''
  try {
    const result = await datasetsApi.getDatasetSchema(props.datasetId)
    schema.value = Object.fromEntries((result.columns ?? []).map((column) => [column.name, column]))
  } catch {
    schema.value = {}
    schemaError.value = '字段中文名加载失败，当前暂以字段标识展示'
  }
}

void loadDiff()
void loadSchema()

function requestClose() {
  if (dirty.value) {
    pendingConfirm.value = {
      title: '关闭并放弃未保存修改',
      description: '还有未保存的审核修改，关闭后将丢失。确认关闭吗？',
      action: () => emit('close'),
    }
    return
  }
  emit('close')
}

function runConfirm() {
  const confirm = pendingConfirm.value
  pendingConfirm.value = null
  confirm?.action()
}

function selectView(next: ReviewView) {
  if (dirty.value && next !== 'current') return
  view.value = next
  if (next !== 'changes' && pageOffset.value !== 0) {
    pageOffset.value = 0
    void loadDiff()
  }
}

function changePage(nextOffset: number) {
  if (dirty.value) return
  pageOffset.value = Math.max(0, nextOffset)
  void loadDiff()
}

function changePageSize(size: number) {
  if (dirty.value) return
  pageSize.value = size
  pageOffset.value = 0
  void loadDiff()
}

/** 新建审核时再核对一次版本，防止页面加载后恰好入湖新版本、批准了没看过的数据。 */
async function reviewIdForLoadedVersion(): Promise<number> {
  const review = diff.value?.review
  if (review?.id != null && review.status === 'pending') return review.id
  const session = await curatedApi.startReview(props.datasetId)
  const loadedVersionId = diff.value?.current?.dataset_version_id
  if (loadedVersionId && session.dataset_version_id && loadedVersionId !== session.dataset_version_id) throw new Error(SNAPSHOT_CHANGED)
  return session.review_id
}

function onCellChange(rowPk: string, fieldName: string, oldValue: string, newValue: string) {
  editMessage.value = ''
  actionError.value = ''
  edits.value = mergeEdit(edits.value, rowPk, fieldName, oldValue, newValue)
}

async function saveEdits() {
  if (!edits.value.length || saving.value) return
  if (!canEdit.value) {
    actionError.value = saveBlockedText(stale.value)
    return
  }
  saving.value = true
  actionError.value = ''
  editMessage.value = ''
  const toSave = [...edits.value]
  try {
    const reviewId = await reviewIdForLoadedVersion()
    const result = await curatedApi.saveReviewEdits(reviewId, toSave)
    edits.value = []
    selectedReviewId.value = reviewId
    editMessage.value = editsSavedText(result.saved)
    // 重新读同一审核版本，让类型归一后的值、审核影响与快照一致；刷新失败单独提示
    const token = ++loadToken
    try {
      const next = await curatedApi.getReviewDiff(props.datasetId, { limit: pageSize.value, offset: pageOffset.value, review_id: reviewId })
      if (token === loadToken) diff.value = next
    } catch (caught) {
      if (token === loadToken) actionError.value = `修改已保存，但快照刷新失败：${errorText(caught, '请点击重新加载')}`
    } finally {
      if (token === loadToken) loading.value = false
    }
  } catch (caught) {
    actionError.value = `保存修改失败：${errorText(caught, '请核对字段类型后重试')}`
  } finally {
    saving.value = false
  }
}

async function decide(decision: 'approve' | 'reject') {
  if (!reviewPending.value) return
  const blocked = decisionBlockedText(decision, { dirty: dirty.value, stale: stale.value })
  if (blocked) {
    actionError.value = blocked
    return
  }
  reviewAction.value = decision
  actionError.value = ''
  if (decision === 'approve') editMessage.value = ''
  try {
    const reviewId = await reviewIdForLoadedVersion()
    const result = decision === 'approve' ? await curatedApi.approveReview(reviewId) : await curatedApi.rejectReview(reviewId)
    const next = decision === 'approve' ? 'approved' : 'rejected'
    status.value = next
    view.value = 'current'
    if (diff.value?.review) diff.value = { ...diff.value, review: { ...diff.value.review, status: next } }
    // 在深页码上决定后切回第一页，避免越界的空分页
    if (pageOffset.value !== 0) {
      pageOffset.value = 0
      void loadDiff()
    }
    emit('status-change', props.datasetId, next)
    if (decision === 'approve') {
      const message = mappingDispatchMessage(result.mapping_dispatch)
      if (message?.type === 'error') actionError.value = message.text
      else if (message) editMessage.value = message.text
    }
  } catch (caught) {
    actionError.value = `${decision === 'approve' ? '批准' : '拒绝'}失败：${errorText(caught, '请稍后重试')}`
  } finally {
    reviewAction.value = null
  }
}

async function doSwitchToLatest() {
  switching.value = true
  actionError.value = ''
  try {
    const session = await curatedApi.startReview(props.datasetId)
    edits.value = []
    editMessage.value = ''
    pageOffset.value = 0
    selectedReviewId.value = session.review_id
    void loadDiff()
  } catch (caught) {
    actionError.value = `切换最新版本失败：${errorText(caught, '请稍后重试')}`
  } finally {
    switching.value = false
  }
}

function switchToLatest() {
  if (dirty.value) {
    pendingConfirm.value = {
      title: '切换版本并放弃修改',
      description: '切换版本会丢弃当前未保存的修改，确认继续吗？',
      action: () => { void doSwitchToLatest() },
    }
    return
  }
  void doSwitchToLatest()
}

async function exportAs(format: ExportFormat) {
  if (status.value !== 'approved') return
  exporting.value = format
  exportMessage.value = ''
  actionError.value = ''
  try {
    const { blob, fileName } = await curatedApi.exportCurated(props.datasetId, format)
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName || `${props.datasetName}.${format}`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    exportMessage.value = exportedText(totalRows.value)
  } catch (caught) {
    actionError.value = `${format.toUpperCase()} 导出失败：${errorText(caught, '请稍后重试')}`
  } finally {
    exporting.value = null
  }
}

onBeforeUnmount(() => {
  loadToken += 1
})
</script>

<template>
  <UModal
    :open="true"
    :title="datasetName"
    :content="contentProps"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) requestClose() }"
  >
    <template #content>
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-table-2" /></span>
        <div :class="$style.headMain">
          <div :class="$style.headLine">
            <h2 :class="$style.title" :title="datasetName">{{ datasetName }}</h2>
            <UBadge :label="badge.label" :color="badge.color" :icon="badge.icon" variant="soft" size="xs" />
            <span :class="$style.version">{{ versionSummary(diff?.current?.version_no, totalRows) }}</span>
            <UTooltip v-if="pkCols.length" text="主键列已校验非空">
              <UBadge :label="`主键：${pkCols.join('、')}`" icon="i-lucide-lock-keyhole" color="warning" variant="soft" size="xs" />
            </UTooltip>
          </div>
          <p :class="$style.subtitle">来源流水线：{{ pipelineName }}</p>
        </div>
        <div :class="$style.headActions">
          <template v-if="status === 'approved'">
            <UButton
              label="导出 CSV"
              icon="i-lucide-download"
              color="neutral"
              variant="outline"
              :loading="exporting === 'csv'"
              :disabled="exporting !== null"
              @click="exportAs('csv')"
            />
            <UButton
              label="导出 Excel"
              icon="i-lucide-file-spreadsheet"
              color="neutral"
              variant="outline"
              :loading="exporting === 'xlsx'"
              :disabled="exporting !== null"
              @click="exportAs('xlsx')"
            />
          </template>
          <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭审核详情" @click="requestClose" />
        </div>
      </header>

      <div :class="$style.band" :data-tone="band.tone">
        <UIcon :name="band.icon" :class="$style.bandIcon" />
        <b>{{ band.text }}</b>
      </div>

      <div v-if="stale || actionError || editMessage || exportMessage || schemaError" :class="$style.messages">
        <UAlert
          v-if="stale"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          orientation="horizontal"
          title="审核版本已过期，所有审核写操作已禁用"
          :description="staleDescription(diff?.current?.version_no, diff?.review?.latest_version_no)"
          :actions="[{
            label: '切换到最新版本',
            icon: 'i-lucide-refresh-cw',
            color: 'warning',
            variant: 'outline',
            loading: switching,
            disabled: switching,
            onClick: switchToLatest,
          }]"
        />
        <UAlert
          v-if="actionError"
          role="alert"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="actionError"
          :close="alertClose('关闭错误提示')"
          @update:open="actionError = ''"
        />
        <UAlert
          v-if="editMessage"
          role="status"
          color="success"
          variant="subtle"
          icon="i-lucide-circle-check"
          :title="editMessage"
          :close="alertClose('关闭保存提示')"
          @update:open="editMessage = ''"
        />
        <UAlert
          v-if="exportMessage"
          role="status"
          color="success"
          variant="subtle"
          icon="i-lucide-circle-check"
          :title="exportMessage"
          :close="alertClose('关闭导出提示')"
          @update:open="exportMessage = ''"
        />
        <UAlert v-if="schemaError" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="schemaError" />
      </div>

      <nav v-if="!loading && !loadError" :class="$style.views" aria-label="审核视图">
        <template v-if="reviewPending">
          <UButton
            v-for="tab in tabs"
            :key="tab.value"
            :color="view === tab.value ? 'primary' : 'neutral'"
            :variant="view === tab.value ? 'solid' : 'outline'"
            size="sm"
            :class="$style.viewTab"
            :aria-pressed="view === tab.value"
            :disabled="dirty && tab.value !== 'current'"
            :title="dirty && tab.value !== 'current' ? UNSAVED_LOCK_TITLE : undefined"
            @click="selectView(tab.value)"
          >
            {{ tab.label }}<span v-if="tab.count !== null" :class="$style.viewCount">{{ tab.count.toLocaleString('zh-CN') }}</span>
          </UButton>
        </template>
        <span v-else :class="$style.viewLabel">
          <UIcon name="i-lucide-table-2" :class="$style.viewLabelIcon" :data-tone="status === 'rejected' ? 'error' : undefined" />
          {{ status === 'rejected' ? '已拒绝版本快照' : '已批准全量数据' }}
        </span>
      </nav>

      <div :class="$style.body" :data-flush="reviewPending && view === 'changes' && !loading && !loadError ? true : undefined">
        <p v-if="loading" :class="$style.state" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />加载中...
        </p>
        <UEmpty
          v-else-if="loadError"
          variant="naked"
          icon="i-lucide-triangle-alert"
          title="审核数据加载失败"
          :description="loadError"
          :ui="{ root: $style.failed, title: $style.failedText, description: $style.failedText }"
        >
          <template #actions>
            <UButton label="重新加载" icon="i-lucide-refresh-cw" color="neutral" variant="outline" @click="loadDiff" />
          </template>
        </UEmpty>
        <ReviewGrid
          v-else-if="!reviewPending"
          :rows="diff?.current?.rows ?? []"
          :pk-cols="pkCols"
          :schema="schema"
          :start-index="startIndex"
          fill
        />
        <ChangesView
          v-else-if="view === 'changes'"
          :delta="diff?.delta ?? null"
          :previous-no="diff?.previous?.version_no ?? null"
          :current-no="diff?.current?.version_no ?? null"
          :pk-cols="pkCols"
          :schema="schema"
        />
        <template v-else-if="view === 'previous'">
          <p v-if="diff?.previous?.version_no == null" :class="$style.placeholder">此前没有已批准的版本可对照。</p>
          <ReviewGrid v-else :rows="diff.previous.rows" :pk-cols="pkCols" :schema="schema" :start-index="startIndex" fill />
        </template>
        <EditableGrid
          v-else-if="canEdit"
          :rows="diff?.current?.rows ?? []"
          :row-pks="diff?.current_row_pks ?? []"
          :pk-cols="pkCols"
          :schema="schema"
          :start-index="startIndex"
          :edits="edits"
          :disabled="saving || reviewAction !== null"
          @cell-change="onCellChange"
        />
        <ReviewGrid v-else :rows="diff?.current?.rows ?? []" :pk-cols="pkCols" :schema="schema" :start-index="startIndex" fill />
      </div>

      <footer :class="$style.footer">
        <div :class="$style.footerMain">
          <template v-if="showPager">
            <span :class="$style.pageSize" :title="dirty ? UNSAVED_LOCK_TITLE : undefined">
              每页
              <USelect
                :model-value="pageSize"
                :items="pageSizeItems"
                :aria-label="reviewPending ? '待审核数据每页显示条数' : status === 'rejected' ? '已拒绝快照每页显示条数' : '已批准数据每页显示条数'"
                :disabled="dirty"
                :class="$style.pageSizeSelect"
                @update:model-value="changePageSize"
              />
              条
            </span>
            <div :class="$style.pager">
              <UButton
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="outline"
                square
                aria-label="上一页"
                :disabled="pageOffset <= 0 || loading || dirty"
                @click="changePage(pageOffset - pageSize)"
              />
              <span :class="$style.pageText">{{ pageText }}</span>
              <UButton
                icon="i-lucide-chevron-right"
                color="neutral"
                variant="outline"
                square
                aria-label="下一页"
                :disabled="!pagedView?.has_more || loading || dirty"
                @click="changePage(pageOffset + pageSize)"
              />
            </div>
          </template>
          <template v-if="reviewPending && view === 'current' && canEdit && dirty">
            <span :class="$style.dirty" role="status">{{ edits.length }} 处修改尚未保存</span>
            <UButton
              :label="`保存 ${edits.length} 处修改`"
              icon="i-lucide-save"
              color="warning"
              variant="outline"
              :loading="saving"
              :disabled="saving || reviewAction !== null"
              @click="saveEdits"
            />
          </template>
        </div>
        <div :class="$style.decision">
          <UButton label="关闭" color="neutral" variant="outline" @click="requestClose" />
          <template v-if="reviewPending">
            <UButton
              label="拒绝本次数据"
              icon="i-lucide-triangle-alert"
              color="error"
              variant="outline"
              :loading="reviewAction === 'reject'"
              :disabled="decisionDisabled"
              :title="decisionTitle('reject', { dirty, stale })"
              @click="decide('reject')"
            />
            <UButton
              label="通过审核"
              icon="i-lucide-circle-check"
              color="success"
              :loading="reviewAction === 'approve'"
              :disabled="decisionDisabled"
              :title="decisionTitle('approve', { dirty, stale })"
              @click="decide('approve')"
            />
          </template>
        </div>
      </footer>
    </template>
  </UModal>

  <UModal
    :open="pendingConfirm !== null"
    :title="pendingConfirm?.title"
    :description="pendingConfirm?.description"
    :ui="{ content: $style.confirm }"
    @update:open="(open: boolean) => { if (!open) pendingConfirm = null }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="pendingConfirm = null" />
      <UButton label="确认" color="warning" @click="runConfirm" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
