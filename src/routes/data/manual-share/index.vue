<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import * as publicApi from '@/http/data-integration/public-sharing'
import type { PublicManualDataset } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { errorText, splitPrimaryKey } from '../structured/field-contract'
import { blankInsert, toEditableRows, type CellMap, type EditableRow } from '../structured/components/dataset-editor-modal/editor-model'
import {
  PUBLIC_DEFAULT_PAGE_SIZE,
  PUBLIC_PAGE_SIZES,
  buildPublicPayload,
  isPublicDirty,
  isPublicNonNull,
  publicChangeStatusText,
  publicChangeSummaryText,
  publicColumnLabel,
  publicRangeText,
  validatePublicEdits,
} from './public-model'

/**
 * 人工数据集公开分享页：免登录、不套外壳。view 链接只读翻页；edit 链接可改行、增删行，
 * 校验通过后提交为待审批变更，审批完成前锁定编辑。
 */
defineOptions({ name: 'ManualSharePage' })

const route = useRoute()
const token = computed(() => String(route.params.token ?? ''))

const data = ref<PublicManualDataset | null>(null)
const rows = ref<EditableRow[]>([])
const inserts = ref<CellMap[]>([])
const offset = ref(0)
const pageSize = ref(PUBLIC_DEFAULT_PAGE_SIZE)
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const success = ref('')
const pendingConfirm = ref<{ title: string; description: string; action: () => void } | null>(null)
let loadToken = 0

const columns = computed(() => data.value?.dataset.columns ?? [])
const pkCols = computed(() => splitPrimaryKey(data.value?.dataset.primary_key))
const canEdit = computed(() => data.value?.share.permission === 'edit')
const pending = computed(() => canEdit.value && Boolean(data.value?.changes.some((change) => change.status === 'pending')))
const editable = computed(() => canEdit.value && !pending.value)
const dirty = computed(() => isPublicDirty(columns.value, rows.value, inserts.value))
const pageSizeItems = PUBLIC_PAGE_SIZES.map((size) => ({ value: size, label: String(size) }))
const homeHref = import.meta.env.BASE_URL

async function load(nextOffset: number) {
  const current = ++loadToken
  loading.value = true
  error.value = ''
  try {
    const result = await publicApi.getPublicManualDataset(token.value, { offset: nextOffset, limit: pageSize.value })
    if (current !== loadToken) return
    rows.value = toEditableRows(result.dataset.rows ?? [], result.dataset.columns ?? [])
    inserts.value = []
    data.value = result
    offset.value = nextOffset
  } catch (caught) {
    if (current !== loadToken) return
    error.value = errorText(caught, '分享数据加载失败')
  } finally {
    if (current === loadToken) loading.value = false
  }
}

// 打开时和切换每页条数后从第 1 页加载
watch([token, pageSize], () => { void load(0) }, { immediate: true })

function label(column: string): string {
  return data.value ? publicColumnLabel(data.value.dataset, column) : column
}

function nonNull(column: string): boolean {
  return data.value ? isPublicNonNull(data.value.dataset, pkCols.value, column) : false
}

function columnType(column: string): string {
  return data.value?.dataset.column_types?.[column] ?? ''
}

function switchPage(next: number) {
  if (dirty.value) {
    error.value = '当前页有未提交修改，请先保存或刷新放弃后再翻页'
    return
  }
  void load(Math.max(0, next))
}

function refresh() {
  if (!dirty.value) {
    void load(offset.value)
    return
  }
  pendingConfirm.value = {
    title: '刷新并放弃修改',
    description: '放弃当前未提交的修改并刷新？',
    action: () => { void load(offset.value) },
  }
}

function changePageSize(size: number) {
  if (!dirty.value) {
    pageSize.value = size
    return
  }
  pendingConfirm.value = {
    title: '切换分页大小并放弃修改',
    description: '切换分页大小将放弃当前未提交的修改，是否继续？',
    action: () => { pageSize.value = size },
  }
}

function confirmPending() {
  const action = pendingConfirm.value?.action
  pendingConfirm.value = null
  action?.()
}

function setCell(rowIndex: number, column: string, event: Event) {
  rows.value[rowIndex].cur[column] = (event.target as HTMLInputElement).value
}

function setInsertCell(rowIndex: number, column: string, event: Event) {
  inserts.value[rowIndex][column] = (event.target as HTMLInputElement).value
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

async function save() {
  if (!data.value) return
  const issue = validatePublicEdits(data.value.dataset, columns.value, pkCols.value, rows.value, inserts.value)
  if (issue) {
    error.value = issue
    return
  }
  const payload = buildPublicPayload(data.value.dataset.version_no, columns.value, pkCols.value, rows.value, inserts.value)
  if (!payload.updates.length && !payload.deletes.length && !payload.inserts.length) {
    error.value = '没有需要提交的修改'
    return
  }
  saving.value = true
  error.value = ''
  success.value = ''
  try {
    await publicApi.submitPublicChanges(token.value, payload)
    success.value = '修改已通过数据合法性校验并提交审批。平台批准后才会正式生效。'
    await load(offset.value)
  } catch (caught) {
    error.value = errorText(caught, '提交失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div :class="$style.screen">
    <div v-if="loading && !data" :class="$style.center">
      <span :class="$style.opening"><UIcon name="i-lucide-loader-circle" class="animate-spin" />正在打开分享数据...</span>
    </div>

    <div v-else-if="!data" :class="$style.center">
      <div :class="$style.failCard">
        <UIcon name="i-lucide-circle-x" :class="$style.failIcon" />
        <h1 :class="$style.failTitle">无法访问该分享</h1>
        <p :class="$style.failText">{{ error || '链接不存在或已失效' }}</p>
        <a :href="homeHref" :class="$style.homeLink">访问平台主页<UIcon name="i-lucide-external-link" /></a>
      </div>
    </div>

    <template v-else>
      <header :class="$style.header">
        <div :class="$style.headerInner">
          <span :class="$style.brand" aria-hidden="true"><UIcon name="i-lucide-database" /></span>
          <div :class="$style.headText">
            <h1 :class="$style.name" :title="data.dataset.name">{{ data.dataset.name }}</h1>
            <p :class="$style.subtitle">人工数据集在线{{ canEdit ? '维护' : '查看' }} · v{{ data.dataset.version_no }} · {{ data.dataset.total_rows }} 行</p>
          </div>
          <UBadge
            :label="canEdit ? '可编辑，审批后生效' : '仅查看'"
            :icon="canEdit ? 'i-lucide-save' : 'i-lucide-eye'"
            :color="canEdit ? 'warning' : 'info'"
            variant="soft"
          />
          <a :href="homeHref" :class="$style.homeLink">访问平台主页<UIcon name="i-lucide-external-link" /></a>
        </div>
      </header>

      <main :class="$style.main">
        <UAlert v-if="data.share.label" color="success" variant="subtle" :title="`分享说明：${data.share.label}`" />
        <UAlert v-if="pending" color="warning" variant="subtle" icon="i-lucide-clock-3" title="本次修改正在审批中，审批完成前暂不可继续编辑。可在下方查看进度与意见。" />
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" close @update:open="error = ''" />
        <UAlert v-if="success" color="success" variant="subtle" icon="i-lucide-circle-check" :title="success" />

        <section :class="$style.tableCard">
          <div :class="$style.toolbar">
            <div :class="$style.pkInfo">
              <UBadge v-if="pkCols.length" :label="`主键：${pkCols.join(' + ')}`" icon="i-lucide-key-round" color="warning" variant="soft" size="xs" />
              <span v-else>未声明主键：仅支持新增行</span>
            </div>
            <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="sm" @click="refresh" />
          </div>

          <div :class="$style.tableArea">
            <table :class="$style.grid">
              <thead>
                <tr>
                  <th :class="$style.indexCol">#</th>
                  <th v-for="column in columns" :key="column">
                    <span :class="$style.colHead">
                      <span>{{ label(column) }}</span>
                      <UBadge v-if="pkCols.includes(column)" label="主键" icon="i-lucide-key-round" color="warning" variant="soft" size="xs" />
                      <UBadge v-if="nonNull(column)" label="非空" color="error" variant="soft" size="xs" />
                      <small v-if="columnType(column) && columnType(column) !== 'string'" :class="$style.type">{{ columnType(column) }}</small>
                    </span>
                  </th>
                  <th v-if="canEdit" :class="$style.actionCol"><span class="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rowIndex) in rows" :key="`${offset}-${rowIndex}`" :data-deleted="row.deleted || undefined">
                  <td :class="$style.indexCol">{{ offset + rowIndex + 1 }}</td>
                  <td v-for="column in columns" :key="column" :class="$style.cell" :data-changed="row.cur[column] !== row.orig[column] || undefined">
                    <input
                      v-if="canEdit"
                      :value="row.cur[column]"
                      :disabled="!editable || row.deleted || !pkCols.length"
                      :aria-label="`第 ${offset + rowIndex + 1} 行 ${label(column)}`"
                      @input="setCell(rowIndex, column, $event)"
                    >
                    <div v-else :class="$style.readonly">{{ row.cur[column] || '—' }}</div>
                  </td>
                  <td v-if="canEdit" :class="$style.actionCol">
                    <UButton
                      v-if="editable && pkCols.length"
                      :icon="row.deleted ? 'i-lucide-undo-2' : 'i-lucide-trash-2'"
                      :color="row.deleted ? 'neutral' : 'error'"
                      variant="ghost"
                      square
                      size="xs"
                      :aria-label="row.deleted ? `撤销删除第 ${offset + rowIndex + 1} 行` : `删除第 ${offset + rowIndex + 1} 行`"
                      @click="toggleDelete(rowIndex)"
                    />
                  </td>
                </tr>
                <template v-if="canEdit">
                  <tr v-for="(row, rowIndex) in inserts" :key="`new-${rowIndex}`" data-insert>
                    <td :class="$style.indexCol">新</td>
                    <td v-for="column in columns" :key="column" :class="$style.cell">
                      <input
                        :value="row[column]"
                        :placeholder="nonNull(column) ? '必填' : ''"
                        :aria-label="`新增行 ${rowIndex + 1} ${label(column)}`"
                        @input="setInsertCell(rowIndex, column, $event)"
                      >
                    </td>
                    <td :class="$style.actionCol">
                      <UButton icon="i-lucide-trash-2" color="error" variant="ghost" square size="xs" :aria-label="`移除新增行 ${rowIndex + 1}`" @click="removeInsert(rowIndex)" />
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>

          <div :class="$style.footer">
            <UButton v-if="canEdit" label="新增行" icon="i-lucide-plus" color="neutral" variant="outline" size="sm" :disabled="!editable" @click="addInsert" />
            <div :class="$style.pager">
              <UButton icon="i-lucide-chevron-left" color="neutral" variant="ghost" square size="sm" aria-label="上一页" :disabled="offset === 0" @click="switchPage(offset - pageSize)" />
              <span :class="$style.range">{{ publicRangeText(offset, rows.length, data.dataset.total_rows) }}</span>
              <UButton icon="i-lucide-chevron-right" color="neutral" variant="ghost" square size="sm" aria-label="下一页" :disabled="offset + rows.length >= data.dataset.total_rows" @click="switchPage(offset + pageSize)" />
            </div>
            <span :class="$style.pageSize">
              每页
              <USelect :model-value="pageSize" :items="pageSizeItems" size="sm" aria-label="公开数据集每页显示条数" :class="$style.pageSizeSelect" @update:model-value="changePageSize" />
              行
            </span>
            <span v-if="canEdit && dirty" :class="$style.dirty">有未提交修改</span>
            <UButton
              v-if="canEdit"
              label="保存并提交审批"
              icon="i-lucide-save"
              color="success"
              :class="$style.submit"
              :loading="saving"
              :disabled="!editable || !dirty || saving"
              @click="save"
            />
          </div>
        </section>

        <section v-if="canEdit" :class="$style.progressCard">
          <h2 :class="$style.progressTitle">审批进度</h2>
          <p v-if="!data.changes.length" :class="$style.muted">尚未提交过修改</p>
          <ul v-else :class="$style.changes">
            <li v-for="change in data.changes" :key="change.id" :class="$style.change">
              <span :class="$style.changeIcon" :data-status="change.status">
                <UIcon :name="change.status === 'pending' ? 'i-lucide-clock-3' : change.status === 'approved' ? 'i-lucide-circle-check' : 'i-lucide-circle-x'" />
              </span>
              <div>
                <p :class="$style.changeStatus">{{ publicChangeStatusText(change) }}</p>
                <p :class="$style.changeMeta">{{ formatDateTime(change.submitted_at) }} · {{ publicChangeSummaryText(change) }}</p>
                <p v-if="change.review_comment" :class="$style.changeComment">审批意见：{{ change.review_comment }}</p>
              </div>
            </li>
          </ul>
        </section>
      </main>
    </template>

    <UModal
      :open="pendingConfirm !== null"
      :title="pendingConfirm?.title"
      :description="pendingConfirm?.description"
      :ui="{ content: $style.confirm }"
      @update:open="(open: boolean) => { if (!open) pendingConfirm = null }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="pendingConfirm = null" />
        <UButton label="确认" color="warning" @click="confirmPending" />
      </template>
    </UModal>
  </div>
</template>

<style module src="./index.module.css"></style>
