<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/data-integration/datasets'
import type { ExportFormat } from '@/interfaces/data-integration/api'
import { errorText, fieldTypeLabel, splitPrimaryKey } from '../../field-contract'
import {
  EDITOR_DEFAULT_PAGE_SIZE,
  EDITOR_PAGE_SIZES,
  blankInsert,
  buildRowEditPayload,
  changeSummary,
  columnLabel,
  columnMinWidth,
  editorPageText,
  hasRowOperations,
  insertErrorKey,
  reloadOffsetAfterSave,
  rowErrorKey,
  saveSuccessText,
  toEditableRows,
  togglePkDraft,
  validateEdits,
  type CellMap,
  type ColumnMeta,
  type EditableRow,
} from './editor-model'

/**
 * 维护数据：分页查询最新版本、逐格编辑、新增与删除行、声明主键、导出，保存时生成新版本。
 * 只需要数据集 ID：名称、版本、行数取自预览接口；不知道主键时（深链打开）从字段接口的 is_primary_key 取。
 * 点遮罩不关闭；Esc、右上角和「关闭」在有未保存修改时先确认。
 */
defineOptions({ name: 'DatasetEditorModal' })

const props = defineProps<{
  datasetId: number
  /** 列表里已知的名称，预览返回前先显示。 */
  datasetName?: string
  /** 列表里已知的主键；undefined 表示未知，从字段接口取。 */
  primaryKey?: string
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const name = ref(props.datasetName ?? '')
const pk = ref(props.primaryKey ?? '')
const pkResolved = ref(props.primaryKey !== undefined)
const pkCols = computed(() => splitPrimaryKey(pk.value))
const columns = ref<string[]>([])
const schema = ref<Record<string, ColumnMeta>>({})
const rows = ref<EditableRow[]>([])
const inserts = ref<CellMap[]>([])
const versionNo = ref(0)
const totalRows = ref(0)
const offset = ref(0)
const pageSize = ref(EDITOR_DEFAULT_PAGE_SIZE)
const loading = ref(true)
const saving = ref(false)
const exporting = ref<ExportFormat | null>(null)
const error = ref('')
const info = ref('')
const cellErrors = ref<Record<string, string>>({})
const confirmClose = ref(false)
const pkDraft = ref<string[]>([])
const declaring = ref(false)
let loadToken = 0

const summary = computed(() => changeSummary(rows.value, inserts.value, columns.value))
const dirty = computed(() => summary.value.total > 0)
const canEditRows = computed(() => pkCols.value.length > 0)
const showPkPanel = computed(() => pkResolved.value && !pkCols.value.length)
const pageEnd = computed(() => Math.min(offset.value + rows.value.length, totalRows.value))
const pageText = computed(() => editorPageText(offset.value, rows.value.length, totalRows.value, pageSize.value))
const pageSizeItems = EDITOR_PAGE_SIZES.map((size) => ({ value: size, label: String(size) }))
const minWidths = computed<Record<string, number>>(() => Object.fromEntries(columns.value.map((column) => [
  column,
  columnMinWidth([
    columnLabel(schema.value[column], column),
    ...rows.value.map((row) => row.cur[column] ?? ''),
    ...inserts.value.map((row) => row[column] ?? ''),
  ]),
])))

/** 中止弹窗外的点击关闭；输入法组词中按 Esc 只取消候选词。 */
const contentProps = {
  onInteractOutside: (event: Event) => event.preventDefault(),
  onEscapeKeyDown: (event: KeyboardEvent) => {
    if (event.isComposing) event.preventDefault()
  },
}

async function loadPage(nextOffset: number, limit = pageSize.value) {
  const token = ++loadToken
  loading.value = true
  error.value = ''
  cellErrors.value = {}
  try {
    const result = await datasetsApi.previewManualDataset(props.datasetId, { limit, offset: nextOffset })
    if (token !== loadToken) return
    const nextColumns = result.columns ?? []
    columns.value = nextColumns
    rows.value = toEditableRows(result.rows ?? [], nextColumns)
    inserts.value = []
    versionNo.value = result.version_no ?? 0
    totalRows.value = result.total_rows ?? 0
    offset.value = nextOffset
    if (result.dataset_name) name.value = result.dataset_name
  } catch (caught) {
    if (token !== loadToken) return
    error.value = errorText(caught, '数据加载失败，请重试')
  } finally {
    if (token === loadToken) loading.value = false
  }
}

async function loadSchema() {
  try {
    const result = await datasetsApi.getDatasetSchema(props.datasetId)
    const list = result.columns ?? []
    schema.value = Object.fromEntries(list.map((column) => [column.name, column]))
    if (!pkResolved.value) pk.value = list.filter((column) => column.is_primary_key).map((column) => column.name).join(',')
  } catch {
    // 字段契约取不到时静默处理：没有类型徽标，现有行也不做类型校验
    schema.value = {}
  } finally {
    pkResolved.value = true
  }
}

void loadPage(0, EDITOR_DEFAULT_PAGE_SIZE)
void loadSchema()

function requestClose() {
  if (saving.value) return
  if (dirty.value) confirmClose.value = true
  else emit('close')
}

function clearCellError(key: string) {
  if (!cellErrors.value[key]) return
  const next = { ...cellErrors.value }
  delete next[key]
  cellErrors.value = next
}

function setCell(rowIndex: number, column: string, event: Event) {
  rows.value[rowIndex].cur[column] = (event.target as HTMLInputElement).value
  clearCellError(rowErrorKey(rowIndex, column))
}

function setInsertCell(rowIndex: number, column: string, event: Event) {
  inserts.value[rowIndex][column] = (event.target as HTMLInputElement).value
  clearCellError(insertErrorKey(rowIndex, column))
}

function toggleDelete(rowIndex: number) {
  rows.value[rowIndex].deleted = !rows.value[rowIndex].deleted
}

function addInsert() {
  inserts.value = [...inserts.value, blankInsert(columns.value)]
}

function removeInsert(rowIndex: number) {
  inserts.value = inserts.value.filter((_, index) => index !== rowIndex)
}

function isRequired(column: string): boolean {
  return pkCols.value.includes(column) || schema.value[column]?.nullable === false
}

function changePage(nextOffset: number) {
  if (dirty.value) {
    error.value = '有未保存的修改，请先保存或关闭后再翻页'
    return
  }
  void loadPage(Math.max(0, nextOffset), pageSize.value)
}

function changePageSize(size: number) {
  if (dirty.value) {
    error.value = '有未保存的修改，请先保存或关闭后再调整分页大小'
    return
  }
  pageSize.value = size
  void loadPage(0, size)
}

async function declarePrimaryKey() {
  if (!pkDraft.value.length) return
  const draft = [...pkDraft.value]
  declaring.value = true
  error.value = ''
  try {
    const result = await datasetsApi.declareContract(props.datasetId, draft.join(','))
    pk.value = result.primary_key
    schema.value = Object.fromEntries(Object.entries(schema.value).map(([column, meta]) => [
      column,
      { ...meta, is_primary_key: draft.includes(column), nullable: draft.includes(column) ? false : meta.nullable },
    ]))
    info.value = `主键契约已声明：${result.primary_key}（已校验 ${result.rows_validated} 行）`
    emit('saved')
  } catch (caught) {
    error.value = errorText(caught, '主键声明失败')
  } finally {
    declaring.value = false
  }
}

function saveErrorText(caught: unknown): string {
  // 409 版本冲突：显示后端 error.message（「数据已更新到 vN（你正在编辑的是 vM），请刷新后重新修改」）
  if (caught instanceof ApiError && caught.status === 409 && (!caught.message || caught.message === 'HTTP 409')) return '数据已更新，请刷新后重试'
  return errorText(caught, '保存失败')
}

async function save() {
  const { problems, first } = validateEdits({
    rows: rows.value,
    inserts: inserts.value,
    columns: columns.value,
    schema: schema.value,
    pkCols: pkCols.value,
    offset: offset.value,
  })
  cellErrors.value = problems
  if (first) {
    error.value = first
    return
  }
  const payload = buildRowEditPayload({
    rows: rows.value,
    inserts: inserts.value,
    columns: columns.value,
    pkCols: pkCols.value,
    baseVersionNo: versionNo.value,
  })
  if (!hasRowOperations(payload)) {
    info.value = '没有需要保存的修改'
    return
  }
  saving.value = true
  error.value = ''
  info.value = ''
  try {
    const result = await datasetsApi.editRows(props.datasetId, payload)
    info.value = saveSuccessText(result)
    emit('saved')
    await loadPage(reloadOffsetAfterSave(offset.value, result.rowcount, pageSize.value), pageSize.value)
  } catch (caught) {
    // 编辑内容保留，不自动重新加载
    error.value = saveErrorText(caught)
  } finally {
    saving.value = false
  }
}

async function exportAs(format: ExportFormat) {
  exporting.value = format
  error.value = ''
  try {
    const { blob, fileName } = await datasetsApi.exportDataset(props.datasetId, format)
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName || `${name.value || '人工数据集'}.${format}`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    info.value = `已导出全部 ${totalRows.value} 行数据`
  } catch (caught) {
    error.value = errorText(caught, `${format.toUpperCase()} 导出失败`)
  } finally {
    exporting.value = null
  }
}

function clearMessages() {
  error.value = ''
  info.value = ''
}

function cellTitle(rowIndex: number, column: string, value: string): string {
  return cellErrors.value[rowErrorKey(rowIndex, column)] || (pkCols.value.includes(column) ? '主键值不可修改' : value)
}

onBeforeUnmount(() => {
  loadToken += 1
})
</script>

<template>
  <UModal
    :open="true"
    :title="name || '维护数据'"
    :content="contentProps"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) requestClose() }"
  >
    <template #content>
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-pencil" /></span>
        <div :class="$style.headMain">
          <h2 :class="$style.title" :title="name">{{ name }}</h2>
          <span :class="$style.version">v{{ versionNo }} · {{ totalRows }} 行</span>
          <UTooltip v-if="pkCols.length" text="现有行的主键值已锁定">
            <UBadge :label="`主键：${pk}`" icon="i-lucide-lock-keyhole" color="warning" variant="soft" size="xs" />
          </UTooltip>
          <UBadge v-else-if="pkResolved" label="未声明主键" color="neutral" variant="soft" size="xs" />
        </div>
        <div :class="$style.headActions">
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
          <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭数据维护窗口" :disabled="saving" @click="requestClose" />
        </div>
      </header>

      <div v-if="showPkPanel" :class="$style.pkPanel">
        <p :class="$style.pkHint"><UIcon name="i-lucide-key-round" :class="$style.pkHintIcon" />选择一个或多个列作为主键，声明后主键值将锁定。</p>
        <UButton
          v-for="column in columns"
          :key="column"
          :class="$style.pkOption"
          :data-selected="pkDraft.includes(column) || undefined"
          color="neutral"
          variant="outline"
          size="xs"
          :aria-pressed="pkDraft.includes(column)"
          @click="pkDraft = togglePkDraft(pkDraft, column)"
        >
          <b v-if="pkDraft.includes(column)">{{ pkDraft.indexOf(column) + 1 }}.</b>{{ columnLabel(schema[column], column) }}
        </UButton>
        <UButton
          label="声明主键"
          icon="i-lucide-key-round"
          color="primary"
          size="xs"
          :loading="declaring"
          :disabled="declaring || !pkDraft.length"
          @click="declarePrimaryKey"
        />
      </div>

      <UAlert
        v-if="error || info"
        :class="$style.message"
        :color="error ? 'error' : 'success'"
        variant="subtle"
        :icon="error ? 'i-lucide-circle-x' : 'i-lucide-circle-check'"
        :title="error || info"
        close
        @update:open="clearMessages"
      />

      <div :class="$style.gridArea">
        <p v-if="loading" :class="$style.state" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />正在查询数据…
        </p>
        <p v-else-if="!columns.length" :class="$style.state">暂无列结构，请通过“上传新版本”导入表格。</p>
        <div v-else :class="$style.gridScroll">
          <table :class="$style.grid">
            <thead>
              <tr>
                <th :class="$style.indexCol">#</th>
                <th v-for="column in columns" :key="column" :style="{ minWidth: `${minWidths[column]}ch` }">
                  <span :class="$style.colHead">
                    {{ columnLabel(schema[column], column) }}
                    <UBadge v-if="pkCols.includes(column)" label="主键" icon="i-lucide-key-round" color="warning" variant="soft" size="xs" />
                    <UBadge v-else-if="isRequired(column)" label="非空" color="error" variant="soft" size="xs" />
                    <UBadge v-if="schema[column]?.type" :label="fieldTypeLabel(schema[column]?.type)" color="neutral" variant="soft" size="xs" />
                  </span>
                </th>
                <th :class="$style.actionCol"><span class="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rowIndex) in rows" :key="`${offset}-${rowIndex}`" :data-deleted="row.deleted || undefined">
                <td :class="$style.indexCol">{{ offset + rowIndex + 1 }}</td>
                <td
                  v-for="column in columns"
                  :key="column"
                  :class="$style.cell"
                  :data-changed="row.cur[column] !== row.orig[column] || undefined"
                  :data-invalid="Boolean(cellErrors[rowErrorKey(rowIndex, column)]) || undefined"
                  :data-pk="pkCols.includes(column) || undefined"
                >
                  <input
                    :value="row.cur[column]"
                    :disabled="!canEditRows || pkCols.includes(column) || row.deleted"
                    :title="cellTitle(rowIndex, column, row.cur[column])"
                    :aria-invalid="Boolean(cellErrors[rowErrorKey(rowIndex, column)])"
                    :aria-label="`第 ${offset + rowIndex + 1} 行 ${columnLabel(schema[column], column)}`"
                    :style="{ minWidth: `${minWidths[column]}ch` }"
                    @input="setCell(rowIndex, column, $event)"
                  >
                  <span v-if="cellErrors[rowErrorKey(rowIndex, column)]" :class="$style.cellError">{{ cellErrors[rowErrorKey(rowIndex, column)] }}</span>
                </td>
                <td :class="$style.actionCol">
                  <UTooltip v-if="canEditRows" :text="row.deleted ? '撤销删除' : '删除该行'">
                    <UButton
                      :icon="row.deleted ? 'i-lucide-undo-2' : 'i-lucide-trash-2'"
                      :color="row.deleted ? 'neutral' : 'error'"
                      variant="ghost"
                      square
                      size="xs"
                      :aria-label="row.deleted ? `撤销删除第 ${offset + rowIndex + 1} 行` : `删除第 ${offset + rowIndex + 1} 行`"
                      @click="toggleDelete(rowIndex)"
                    />
                  </UTooltip>
                </td>
              </tr>
              <tr v-for="(row, rowIndex) in inserts" :key="`insert-${rowIndex}`" data-insert>
                <td :class="$style.indexCol">新</td>
                <td
                  v-for="column in columns"
                  :key="column"
                  :class="$style.cell"
                  :data-invalid="Boolean(cellErrors[insertErrorKey(rowIndex, column)]) || undefined"
                >
                  <input
                    :value="row[column]"
                    :placeholder="isRequired(column) ? '必填' : ''"
                    :title="cellErrors[insertErrorKey(rowIndex, column)] || row[column]"
                    :aria-invalid="Boolean(cellErrors[insertErrorKey(rowIndex, column)])"
                    :aria-label="`新增行 ${rowIndex + 1} ${columnLabel(schema[column], column)}`"
                    :style="{ minWidth: `${minWidths[column]}ch` }"
                    @input="setInsertCell(rowIndex, column, $event)"
                  >
                  <span v-if="cellErrors[insertErrorKey(rowIndex, column)]" :class="$style.cellError">{{ cellErrors[insertErrorKey(rowIndex, column)] }}</span>
                </td>
                <td :class="$style.actionCol">
                  <UTooltip text="移除新增行">
                    <UButton icon="i-lucide-trash-2" color="error" variant="ghost" square size="xs" :aria-label="`移除新增行 ${rowIndex + 1}`" @click="removeInsert(rowIndex)" />
                  </UTooltip>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <footer :class="$style.footer">
        <UButton label="新增行" icon="i-lucide-plus" color="neutral" variant="outline" :disabled="loading || !columns.length" @click="addInsert" />
        <span :class="$style.pageSize">
          每页
          <USelect
            :model-value="pageSize"
            :items="pageSizeItems"
            aria-label="维护数据每页显示条数"
            :class="$style.pageSizeSelect"
            @update:model-value="changePageSize"
          />
          条
        </span>
        <div :class="$style.pager">
          <UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" square aria-label="上一页" :disabled="!offset || loading" @click="changePage(offset - pageSize)" />
          <span :class="$style.pageText">{{ pageText }}</span>
          <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" square aria-label="下一页" :disabled="pageEnd >= totalRows || loading" @click="changePage(offset + pageSize)" />
        </div>
        <span v-if="dirty" :class="$style.dirty" role="status">
          有未保存的修改 · 共改动 {{ summary.total }} 行<span :class="$style.dirtyDetail">（修改 {{ summary.updated }} · 新增 {{ summary.inserted }} · 删除 {{ summary.deleted }}）</span>
        </span>
        <div :class="$style.footerActions">
          <UButton label="关闭" color="neutral" variant="outline" :disabled="saving" @click="requestClose" />
          <UButton label="保存为新版本" icon="i-lucide-save" color="primary" :loading="saving" :disabled="saving || !dirty" @click="save" />
        </div>
      </footer>
    </template>
  </UModal>

  <UModal
    v-model:open="confirmClose"
    title="放弃未保存的修改？"
    description="当前页面有尚未保存的新增、修改或删除。关闭后这些改动将无法恢复。"
    :ui="{ content: $style.confirm }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="confirmClose = false" />
      <UButton label="放弃修改并关闭" color="error" @click="confirmClose = false; emit('close')" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
