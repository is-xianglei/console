<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { watchDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, useCssModule, watch } from 'vue'
import { ResourcePagination, ResourceTable } from '@/components'
import { notifyDataAssetsChanged } from '@/hooks/useDataAssets'
import * as datasetsApi from '@/http/data-integration/datasets'
import * as sharingApi from '@/http/data-integration/sharing'
import type { CreateTableResult, DatasetOverviewItem } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { errorText } from '../../field-contract'
import { formatRowCount } from '../../lake-model'
import ApprovalModal from '../approval-modal/index.vue'
import CreateTableModal from '../create-table-modal/index.vue'
import DatasetEditorModal from '../dataset-editor-modal/index.vue'
import ShareModal from '../share-modal/index.vue'
import { pendingBadgeText } from '../share-modal/sharing-model'
import {
  RAW_DEFAULT_PAGE_SIZE,
  RAW_PAGE_SIZES,
  VERSION_FILE_ACCEPT,
  blockedLines,
  createdText,
  deleteBlockedFrom,
  deleteFailureText,
  uploadFailureText,
  uploadVersionText,
  type Banner,
  type DeleteBlocked,
} from './raw-model'

/**
 * 人工数据集：服务端分页列表、搜索、在线新建表格、审批任务，行操作有分享、维护数据、上传新版本、删除。
 * ?dataset= 深链不管在不在当前页都直接打开维护数据弹窗，关闭时通知页面删掉参数。
 */
defineOptions({ name: 'LakeRawView' })

const props = defineProps<{
  focusDatasetId: number | null
}>()

const emit = defineEmits<{
  /** 深链打开的维护数据弹窗已关闭，页面从地址里删掉 dataset。 */
  'focus-closed': []
}>()

const styles = useCssModule()

interface EditorTarget {
  id: number
  name?: string
  primaryKey?: string
}

const items = ref<DatasetOverviewItem[]>([])
const total = ref(0)
const loading = ref(true)
const loadError = ref('')
const banner = ref<Banner | null>(null)
const page = ref(1)
const pageSize = ref(RAW_DEFAULT_PAGE_SIZE)
const search = ref('')
const searchQuery = ref('')
const pendingApprovals = ref(0)
let requestId = 0

const versionInput = ref<HTMLInputElement | null>(null)
let versionTarget: DatasetOverviewItem | null = null
const uploadingId = ref<number | null>(null)

const deleteTarget = ref<DatasetOverviewItem | null>(null)
const deleteBlocked = ref<{ item: DatasetOverviewItem; blocked: DeleteBlocked } | null>(null)
const deleting = ref(false)

const editorTarget = ref<EditorTarget | null>(null)
const createOpen = ref(false)
const shareTarget = ref<DatasetOverviewItem | null>(null)
const approvalOpen = ref(false)

const badgeText = computed(() => pendingBadgeText(pendingApprovals.value))
const showPagination = computed(() => !loading.value && !loadError.value && total.value > 0)

const columns: TableColumn<DatasetOverviewItem>[] = [
  { accessorKey: 'name', header: '名称', meta: { class: { th: styles.colName, td: styles.colName } } },
  { id: 'version', header: '版本号', meta: { class: { th: styles.colCenter, td: styles.colCenter } } },
  { id: 'rows', header: '有效数据', meta: { class: { th: styles.colCenter, td: styles.colCenter } } },
  { id: 'created', header: '创建时间', meta: { class: { th: `${styles['col-time']} ${styles.center}`, td: `${styles['col-time']} ${styles.center}` } } },
  { id: 'updated', header: '更新时间', meta: { class: { th: `${styles['col-time']} ${styles.center}`, td: `${styles['col-time']} ${styles.center}` } } },
  { id: 'actions', header: '操作', meta: { class: { th: styles.colActions, td: styles.colActions } } },
]

async function load() {
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  try {
    const result = await datasetsApi.listManualDatasets({
      search: searchQuery.value || undefined,
      sort_by: 'created_at',
      page: page.value,
      page_size: pageSize.value,
    })
    if (current !== requestId) return
    items.value = result.items
    total.value = result.total
    // 当前页被删空时退回上一页
    if (page.value > 1 && !result.items.length && result.total > 0) page.value -= 1
  } catch (caught) {
    if (current !== requestId) return
    items.value = []
    total.value = 0
    loadError.value = errorText(caught, '人工数据集加载失败，请检查网络后重试')
  } finally {
    if (current === requestId) loading.value = false
  }
}

/** 角标只在挂载和审批之后更新，点「刷新」不更新（照参考）；失败按 0 处理。 */
async function loadPendingApprovals() {
  try {
    pendingApprovals.value = await sharingApi.countPendingChanges()
  } catch {
    pendingApprovals.value = 0
  }
}

watch([page, pageSize, searchQuery], () => { void load() }, { immediate: true })
void loadPendingApprovals()

watchDebounced(search, (value) => {
  searchQuery.value = value.trim()
  page.value = 1
}, { debounce: 250 })

function refreshFirstPage() {
  if (page.value === 1) void load()
  else page.value = 1
}

function afterChange() {
  void load()
  notifyDataAssetsChanged()
}

// ===== 深链：按 ID 直接打开维护数据，不要求在当前页 =====
watch(() => props.focusDatasetId, (id) => {
  if (id == null || editorTarget.value?.id === id) return
  const known = items.value.find((item) => item.id === id)
  editorTarget.value = known ? { id, name: known.name, primaryKey: known.primary_key } : { id }
}, { immediate: true })

function openEditor(item: DatasetOverviewItem) {
  editorTarget.value = { id: item.id, name: item.name, primaryKey: item.primary_key }
}

function closeEditor() {
  const closedId = editorTarget.value?.id
  editorTarget.value = null
  if (closedId != null && closedId === props.focusDatasetId) emit('focus-closed')
}

// ===== 在线新建表格 =====
function onCreated(result: CreateTableResult) {
  createOpen.value = false
  banner.value = { type: 'success', text: createdText(result) }
  refreshFirstPage()
  notifyDataAssetsChanged()
  // 空表直接进入维护数据开始录入；导入文件停留在列表
  if (result.source !== 'upload') editorTarget.value = { id: result.id, name: result.name, primaryKey: result.primary_key }
}

// ===== 上传新版本：选完文件直接上传，没有确认框 =====
function pickVersionFile(item: DatasetOverviewItem) {
  versionTarget = item
  versionInput.value?.click()
}

async function onVersionFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const target = versionTarget
  input.value = ''
  versionTarget = null
  if (!file || !target) return
  uploadingId.value = target.id
  banner.value = null
  try {
    const result = await datasetsApi.uploadVersion(target.id, file)
    banner.value = { type: 'success', text: uploadVersionText(result) }
    afterChange()
  } catch (caught) {
    banner.value = { type: 'error', text: uploadFailureText(caught) }
  } finally {
    uploadingId.value = null
  }
}

// ===== 删除 =====
function cancelDelete() {
  if (!deleting.value) deleteTarget.value = null
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    await datasetsApi.deleteDataset(target.id)
    deleteTarget.value = null
    banner.value = { type: 'success', text: `数据集「${target.name}」已删除` }
    afterChange()
  } catch (caught) {
    deleteTarget.value = null
    const blocked = deleteBlockedFrom(caught)
    if (blocked) deleteBlocked.value = { item: target, blocked }
    else banner.value = { type: 'error', text: deleteFailureText(caught) }
  } finally {
    deleting.value = false
  }
}

function onApprovalChanged() {
  void loadPendingApprovals()
  afterChange()
}

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <UCard :ui="{ root: $style.card, header: $style.head, body: $style.body, footer: $style.footer }">
    <template #header>
      <div :class="$style.toolbar">
        <UInput v-model="search" icon="i-lucide-search" placeholder="搜索数据集名称" aria-label="按数据集名称搜索" :class="$style.search">
          <template v-if="search" #trailing>
            <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清除数据集搜索" @click="search = ''" />
          </template>
        </UInput>
        <div :class="$style.actions">
          <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" @click="load" />
          <UButton label="在线新建表格" icon="i-lucide-table-2" color="primary" variant="outline" @click="createOpen = true" />
          <UChip :text="badgeText" :show="Boolean(badgeText)" color="warning" size="3xl" :ui="{ base: $style.chip }">
            <UButton label="审批任务" icon="i-lucide-shield-check" color="success" variant="soft" @click="approvalOpen = true" />
          </UChip>
        </div>
      </div>

      <UAlert
        v-if="banner"
        :color="banner.type === 'success' ? 'success' : 'error'"
        variant="subtle"
        :icon="banner.type === 'success' ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
        :title="banner.text"
        close
        @update:open="banner = null"
      />
      <UAlert
        v-if="loadError"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-x"
        :title="`加载失败：${loadError}`"
        :actions="[{ label: '重试', color: 'neutral', variant: 'outline', onClick: load }]"
      />
    </template>

    <input ref="versionInput" type="file" hidden :accept="VERSION_FILE_ACCEPT" @change="onVersionFile">

    <ResourceTable
      :columns="columns"
      :data="items"
      :loading="loading"
      :row-key="(item: DatasetOverviewItem) => String(item.id)"
      :table-class="$style.table"
    >
      <template #name-cell="{ row }">
        <div :class="$style.nameCell">
          <span :class="$style.nameLine">
            <b :class="$style.name" :title="row.original.name">{{ row.original.name }}</b>
            <UTooltip v-if="row.original.primary_key" :text="`主键契约：${row.original.primary_key}（可直接被本体映射灌入）`">
              <UBadge :label="row.original.primary_key" icon="i-lucide-key-round" color="warning" variant="soft" size="xs" :class="$style.pk" />
            </UTooltip>
          </span>
          <small :class="$style.id">{{ row.original.id }}</small>
        </div>
      </template>
      <template #version-cell="{ row }">
        <UTooltip v-if="row.original.version_count > 0" :text="`共 ${row.original.version_count} 个版本`">
          <UBadge :label="`v${row.original.latest_version_no}`" icon="i-lucide-database" color="primary" variant="soft" size="xs" />
        </UTooltip>
        <span v-else :class="$style.dim">暂无版本</span>
      </template>
      <template #rows-cell="{ row }">
        <span :class="$style.rows">{{ formatRowCount(row.original.rowcount) }}</span>
      </template>
      <template #created-cell="{ row }">
        <span :class="$style.time">{{ formatDateTime(row.original.created_at) }}</span>
      </template>
      <template #updated-cell="{ row }">
        <span :class="$style.time">{{ formatDateTime(row.original.updated_at) }}</span>
      </template>
      <template #actions-cell="{ row }">
        <div :class="$style.rowActions" :aria-label="`数据集 ${row.original.name} 的操作`">
          <UTooltip text="分享">
            <UButton icon="i-lucide-share-2" color="neutral" variant="ghost" square :aria-label="`分享数据集 ${row.original.name}`" @click="shareTarget = row.original" />
          </UTooltip>
          <UTooltip text="维护数据">
            <UButton icon="i-lucide-pencil" color="neutral" variant="ghost" square :aria-label="`维护数据集 ${row.original.name}`" @click="openEditor(row.original)" />
          </UTooltip>
          <UTooltip text="上传新版本">
            <UButton
              icon="i-lucide-upload"
              color="neutral"
              variant="ghost"
              square
              :loading="uploadingId === row.original.id"
              :disabled="uploadingId === row.original.id"
              :aria-label="`为数据集 ${row.original.name} 上传新版本`"
              @click="pickVersionFile(row.original)"
            />
          </UTooltip>
          <UTooltip text="删除">
            <UButton icon="i-lucide-trash-2" color="error" variant="ghost" square :aria-label="`删除数据集 ${row.original.name}`" @click="deleteTarget = row.original" />
          </UTooltip>
        </div>
      </template>
      <template #loading>
        <p :class="$style.loadingText" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />
          加载中...
        </p>
      </template>
      <template #empty>
        <UEmpty
          v-if="loadError"
          variant="naked"
          icon="i-lucide-circle-x"
          title="无法加载人工数据集"
          :description="loadError"
          :ui="{ title: $style.errorTitle, description: $style.errorTitle }"
        >
          <template #actions>
            <UButton label="重新加载" color="neutral" variant="outline" @click="load" />
          </template>
        </UEmpty>
        <UEmpty
          v-else
          variant="naked"
          :icon="searchQuery ? 'i-lucide-search-x' : 'i-lucide-database'"
          :title="searchQuery ? '没有匹配的人工数据集' : '暂无人工数据集'"
        >
          <template v-if="!searchQuery" #actions>
            <UButton label="在线新建表格" icon="i-lucide-table-2" color="primary" @click="createOpen = true" />
          </template>
        </UEmpty>
      </template>
    </ResourceTable>

    <template v-if="showPagination" #footer>
      <ResourcePagination
        :shown="items.length"
        :total="total"
        :page="page"
        :items-per-page="pageSize"
        :page-sizes="RAW_PAGE_SIZES"
        @update:page="(value: number) => { page = value }"
        @update:items-per-page="(value: number) => { pageSize = value; page = 1 }"
      />
    </template>
  </UCard>

  <CreateTableModal v-if="createOpen" @close="createOpen = false" @created="onCreated" />

  <DatasetEditorModal
    v-if="editorTarget"
    :key="editorTarget.id"
    :dataset-id="editorTarget.id"
    :dataset-name="editorTarget.name"
    :primary-key="editorTarget.primaryKey"
    @close="closeEditor"
    @saved="afterChange"
  />

  <ShareModal v-if="shareTarget" :dataset-id="shareTarget.id" :dataset-name="shareTarget.name" @close="shareTarget = null" />

  <ApprovalModal v-if="approvalOpen" @close="approvalOpen = false" @changed="onApprovalChanged" />

  <UModal
    :open="deleteTarget !== null"
    title="删除人工数据集"
    :description="deleteTarget ? `确认删除「${deleteTarget.name}」及其全部 ${deleteTarget.version_count} 个版本？此操作不可撤销。` : undefined"
    :dismissible="!deleting"
    :close="!deleting"
    :ui="{ content: $style.confirm }"
    @update:open="(open: boolean) => { if (!open) cancelDelete() }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="deleting" @click="cancelDelete" />
      <UButton :label="deleting ? '删除中...' : '确认删除'" icon="i-lucide-trash-2" color="error" :loading="deleting" :disabled="deleting" @click="confirmDelete" />
    </template>
  </UModal>

  <UModal
    :open="deleteBlocked !== null"
    title="数据集正在被使用"
    :description="deleteBlocked ? `「${deleteBlocked.item.name}」被以下对象引用。为保护流水线与本体血缘，请先解除这些依赖：` : undefined"
    :ui="{ content: $style.blocked }"
    @update:open="(open: boolean) => { if (!open) deleteBlocked = null }"
  >
    <template #body>
      <ul v-if="deleteBlocked" :class="$style.blockedList">
        <li v-for="line in blockedLines(deleteBlocked.blocked)" :key="line.key">
          <UIcon name="i-lucide-git-branch" :class="$style.blockedIcon" />
          <b>{{ line.name }}</b>
          <span>{{ line.meta }}</span>
        </li>
      </ul>
    </template>
    <template #footer>
      <UButton label="我知道了" color="neutral" variant="outline" :class="$style.blockedOk" @click="deleteBlocked = null" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
