<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import * as sharingApi from '@/http/data-integration/sharing'
import type { ShareChangeItem } from '@/interfaces/data-integration/model'
import { errorText } from '../../field-contract'
import {
  APPROVAL_PAGE_SIZES,
  APPROVAL_STATUS_ITEMS,
  approvalRangeText,
  changeDetailLines,
  changeStatusView,
  changeSubmittedText,
  changeSummaryText,
  reviewValidationError,
  type ApprovalFilter,
} from '../share-modal/sharing-model'

/**
 * 人工数据集审批任务：按状态与关键词分页查询外部提交的修改，逐条批准或驳回。
 * 右上角或 Esc 关闭，点遮罩不关闭；有审批结果后通知父组件更新角标与列表。
 */
defineOptions({ name: 'ManualApprovalModal' })

const emit = defineEmits<{
  close: []
  changed: []
}>()

const items = ref<ShareChangeItem[]>([])
const total = ref(0)
const loading = ref(true)
const busyId = ref<number | null>(null)
const notes = ref<Record<number, string>>({})
const error = ref('')
const statusFilter = ref<ApprovalFilter>('pending')
const search = ref('')
const searchQuery = ref('')
const page = ref(1)
const pageSize = ref(10)
let requestId = 0

const statusItems = [...APPROVAL_STATUS_ITEMS]
const pageSizeItems = APPROVAL_PAGE_SIZES.map((size) => ({ value: size, label: String(size) }))
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const rangeText = computed(() => approvalRangeText(page.value, pageSize.value, total.value))

/** 点遮罩不关闭；输入法组词中按 Esc 只取消候选词。下拉展开时 Esc 先收起下拉（嵌套弹层自己处理）。 */
const contentProps = {
  onInteractOutside: (event: Event) => event.preventDefault(),
  onEscapeKeyDown: (event: KeyboardEvent) => {
    if (event.isComposing) event.preventDefault()
  },
}

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const result = await sharingApi.listShareChanges({
      status: statusFilter.value === 'all' ? undefined : statusFilter.value,
      search: searchQuery.value || undefined,
      page: page.value,
      page_size: pageSize.value,
    })
    if (current !== requestId) return
    items.value = result.items
    total.value = result.total
    // 当前页变空（如审批后）时退回上一页
    if (page.value > 1 && !result.items.length && result.total > 0) page.value = Math.max(1, page.value - 1)
  } catch (caught) {
    if (current !== requestId) return
    items.value = []
    total.value = 0
    error.value = errorText(caught, '审批任务加载失败')
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch([page, pageSize, searchQuery, statusFilter], () => { void load() }, { immediate: true })

// 搜索防抖 250ms，去首尾空格，回到第 1 页
watchDebounced(search, (value) => {
  searchQuery.value = value.trim()
  page.value = 1
}, { debounce: 250 })

function changeStatus(value: ApprovalFilter) {
  statusFilter.value = value
  page.value = 1
}

function changePageSize(size: number) {
  pageSize.value = size
  page.value = 1
}

function setNote(id: number, value: string) {
  notes.value = { ...notes.value, [id]: value }
}

async function review(item: ShareChangeItem, decision: 'approve' | 'reject') {
  const comment = notes.value[item.id] ?? ''
  const invalid = reviewValidationError(decision, comment)
  if (invalid) {
    error.value = invalid
    return
  }
  busyId.value = item.id
  error.value = ''
  try {
    await sharingApi.reviewShareChange(item.id, { decision, comment })
    const next = { ...notes.value }
    delete next[item.id]
    notes.value = next
    await load()
    emit('changed')
  } catch (caught) {
    error.value = errorText(caught, '审批失败')
  } finally {
    busyId.value = null
  }
}

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <UModal
    :open="true"
    title="人工数据集审批任务"
    :content="contentProps"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #content>
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-shield-check" /></span>
        <h2 :class="$style.title">人工数据集审批任务</h2>
        <UBadge :label="`${total} 项`" color="neutral" variant="soft" size="xs" />
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭审批任务" :class="$style.close" @click="emit('close')" />
      </header>

      <div :class="$style.filters">
        <span :class="$style.filterLabel">
          审批状态
          <USelect :model-value="statusFilter" :items="statusItems" aria-label="审批状态筛选" :class="$style.statusSelect" @update:model-value="changeStatus" />
        </span>
        <UInput v-model="search" icon="i-lucide-search" placeholder="按数据集或分享备注筛选" aria-label="筛选审批任务" :class="$style.search">
          <template v-if="search" #trailing>
            <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清除审批任务筛选" @click="search = ''" />
          </template>
        </UInput>
        <span :class="$style.range">{{ rangeText }}</span>
      </div>

      <UAlert
        v-if="error"
        :class="$style.message"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-x"
        :title="error"
        close
        @update:open="error = ''"
      />

      <div :class="$style.list">
        <p v-if="loading" :class="$style.state" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />正在分页查询审批任务…
        </p>
        <UEmpty v-else-if="!items.length" :class="$style.empty" variant="naked" icon="i-lucide-shield-check" title="当前筛选条件下暂无审批任务" />
        <template v-else>
          <article
            v-for="item in items"
            :key="item.id"
            :class="$style.card"
            :data-tone="item.status === 'pending' ? 'warning' : undefined"
          >
            <div :class="$style.cardMain">
              <span :class="$style.statusIcon" :data-tone="changeStatusView(item.status).tone">
                <UIcon :name="changeStatusView(item.status).icon" />
              </span>
              <div :class="$style.cardBody">
                <div :class="$style.cardHead">
                  <b :class="$style.datasetName">{{ item.dataset_name }}</b>
                  <span :class="$style.base">基于 v{{ item.base_version_no }}</span>
                  <UBadge :label="item.share_label || '外部维护链接'" color="neutral" variant="outline" size="xs" />
                  <UBadge
                    :class="$style.statusBadge"
                    :label="changeStatusView(item.status).label"
                    :color="changeStatusView(item.status).tone"
                    variant="soft"
                    size="xs"
                  />
                </div>
                <p :class="$style.summary">{{ changeSummaryText(item.summary) }}</p>
                <p :class="$style.submitted">{{ changeSubmittedText(item) }}</p>
                <details :class="$style.details">
                  <summary>查看逐行修改明细</summary>
                  <div :class="$style.detailLines">
                    <p v-for="(line, index) in changeDetailLines(item.edits)" :key="`${line.kind}-${index}`" :data-kind="line.kind">{{ line.text }}</p>
                  </div>
                </details>
                <p v-if="item.review_comment" :class="$style.comment">审批意见：{{ item.review_comment }}</p>
              </div>
            </div>
            <div v-if="item.status === 'pending'" :class="$style.reviewRow">
              <UInput
                :model-value="notes[item.id] ?? ''"
                placeholder="审批意见（驳回时必填）"
                :aria-label="`${item.dataset_name} 的审批意见`"
                :class="$style.note"
                @update:model-value="(value: string) => setNote(item.id, value)"
              />
              <UButton label="驳回" color="error" variant="outline" :disabled="busyId === item.id" @click="review(item, 'reject')" />
              <UButton label="批准生效" color="success" :loading="busyId === item.id" :disabled="busyId === item.id" @click="review(item, 'approve')" />
            </div>
          </article>
        </template>
      </div>

      <footer :class="$style.footer">
        <span :class="$style.pageSize">
          每页
          <USelect :model-value="pageSize" :items="pageSizeItems" aria-label="审批任务每页显示条数" :class="$style.pageSizeSelect" @update:model-value="changePageSize" />
          条
        </span>
        <span :class="$style.pageText">第 {{ page }} / {{ totalPages }} 页</span>
        <UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" square aria-label="审批任务上一页" :disabled="page <= 1 || loading" @click="page = Math.max(1, page - 1)" />
        <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" square aria-label="审批任务下一页" :disabled="page >= totalPages || loading" @click="page = Math.min(totalPages, page + 1)" />
      </footer>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
