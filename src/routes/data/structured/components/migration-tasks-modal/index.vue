<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { onBeforeUnmount, ref, useCssModule } from 'vue'
import { notifyDataAssetsChanged } from '@/hooks/useDataAssets'
import * as datasetsApi from '@/http/data-integration/datasets'
import type { DatasetMigrationJob } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { errorText } from '../../field-contract'
import {
  MIGRATION_LIST_LIMIT,
  MIGRATION_POLL_MS,
  isActiveMigration,
  migrationRowCount,
  migrationStatusView,
  settleMigrations,
} from './migration-model'

/**
 * 成品数据集迁移到人工数据集的任务进度。打开期间每 2 秒拉一次，上一次还没回来时跳过本轮；
 * 有任务完成后广播数据资产变更。右上角、「关闭」或 Esc 关闭，点遮罩不关闭。
 */
defineOptions({ name: 'MigrationTasksModal' })

const emit = defineEmits<{
  close: []
  /** 「前往人工数据集」：切到人工数据集标签。 */
  'open-raw': []
}>()

const styles = useCssModule()

const jobs = ref<DatasetMigrationJob[]>([])
const loading = ref(true)
const error = ref('')
let activeIds: Set<string> = new Set()
let inFlight = false
let disposed = false

const columns: TableColumn<DatasetMigrationJob>[] = [
  { id: 'target', header: '目标人工数据集', meta: { class: { th: styles.colTarget, td: styles.colTarget } } },
  { id: 'source', header: '源成品数据集', meta: { class: { th: styles.colSource, td: styles.colSource } } },
  { id: 'status', header: '状态', meta: { class: { th: styles.colCenter, td: styles.colCenter } } },
  { id: 'rows', header: '行数', meta: { class: { th: styles.colRows, td: styles.colRows } } },
  { id: 'created', header: '创建时间', meta: { class: { th: styles.colTime, td: styles.colTime } } },
]

/** 点遮罩不关闭；输入法组词中按 Esc 只取消候选词。 */
const contentProps = {
  onInteractOutside: (event: Event) => event.preventDefault(),
  onEscapeKeyDown: (event: KeyboardEvent) => {
    if (event.isComposing) event.preventDefault()
  },
}

async function load() {
  // 参考没有防重叠：慢网下请求会越堆越多，这里上一次没回来就跳过
  if (inFlight) return
  inFlight = true
  try {
    const list = await datasetsApi.listMigrations(MIGRATION_LIST_LIMIT)
    if (disposed) return
    jobs.value = Array.isArray(list) ? list : []
    error.value = ''
    const settled = settleMigrations(activeIds, jobs.value)
    activeIds = settled.active
    if (settled.assetsChanged) notifyDataAssetsChanged()
  } catch (caught) {
    if (!disposed) error.value = errorText(caught, '迁移任务列表加载失败')
  } finally {
    inFlight = false
    if (!disposed) loading.value = false
  }
}

function reload() {
  loading.value = true
  void load()
}

void load()
const timer = window.setInterval(() => { void load() }, MIGRATION_POLL_MS)

onBeforeUnmount(() => {
  disposed = true
  window.clearInterval(timer)
})
</script>

<template>
  <UModal
    :open="true"
    title="迁移任务"
    :content="contentProps"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #content>
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-folder-input" /></span>
        <h2 :class="$style.title">迁移任务</h2>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭迁移任务" :class="$style.close" @click="emit('close')" />
      </header>

      <UAlert
        v-if="error"
        :class="$style.message"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-x"
        orientation="horizontal"
        :title="error"
        :actions="[{ label: '重试', color: 'neutral', variant: 'outline', size: 'xs', onClick: reload }]"
      />

      <div :class="$style.body">
        <p v-if="loading && !jobs.length" :class="$style.state" role="status">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />加载迁移任务...
        </p>
        <UEmpty v-else-if="!jobs.length" :class="$style.empty" variant="naked" icon="i-lucide-folder-input" title="暂无迁移任务" />
        <div v-else :class="$style.tableWrap">
          <UTable :data="jobs" :columns="columns" :class="$style.table" :get-row-id="(job: DatasetMigrationJob) => job.job_id">
            <template #target-cell="{ row }">
              <div :class="$style.targetLine">
                <span :class="$style.target" :title="row.original.target_name">{{ row.original.target_name || '—' }}</span>
                <UButton
                  v-if="row.original.status === 'completed'"
                  label="前往人工数据集"
                  color="primary"
                  variant="link"
                  size="xs"
                  :class="$style.goRaw"
                  @click="emit('open-raw')"
                />
              </div>
              <p v-if="row.original.status === 'failed' && row.original.error" :class="$style.failure" :title="row.original.error">
                失败原因：{{ row.original.error }}
              </p>
            </template>
            <template #source-cell="{ row }">
              <span :class="$style.source" :title="row.original.source_dataset_name">{{ row.original.source_dataset_name || '—' }}</span>
            </template>
            <template #status-cell="{ row }">
              <UBadge :color="migrationStatusView(row.original).color" variant="soft" size="sm" :label="migrationStatusView(row.original).label">
                <template #leading>
                  <UIcon
                    :name="migrationStatusView(row.original).icon"
                    :class="[$style.statusIcon, migrationStatusView(row.original).spinning ? 'animate-spin' : '']"
                  />
                </template>
              </UBadge>
              <p v-if="isActiveMigration(row.original.status) && row.original.phase" :class="$style.phase">{{ row.original.phase }}</p>
            </template>
            <template #rows-cell="{ row }">
              <span :class="$style.number">{{ migrationRowCount(row.original) }}</span>
            </template>
            <template #created-cell="{ row }">
              <span :class="$style.number">{{ formatDateTime(row.original.created_at) }}</span>
            </template>
          </UTable>
        </div>
      </div>

      <footer :class="$style.footer">
        <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="outline" @click="reload" />
        <UButton label="关闭" color="primary" @click="emit('close')" />
      </footer>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
