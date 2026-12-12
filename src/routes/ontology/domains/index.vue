<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { computed, onBeforeUnmount, ref, useCssModule, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { FilterPanel, ListCard, ResourcePagination, ResourceTable } from '@/components'
import * as ontologyApi from '@/http/ontology/ontologies'
import type { OntologyDomain } from '@/interfaces/ontology/model'
import { formatDateTime } from '../datetime'
import DomainFormModal from './components/domain-form-modal/index.vue'
import { DOMAIN_PAGE_SIZE, deleteFailureText, errorText, filterDomains, successNotice } from './helpers'

/** 领域管理：接口一次返回全部领域，筛选和分页都在前端做。被本体引用的领域由后端拒绝删除（409 domain_in_use）。 */
defineOptions({ name: 'OntologyDomainsPage' })

const styles = useCssModule()
const toast = useToast()

const domains = ref<OntologyDomain[]>([])
const loading = ref(true)
const loadError = ref('')
const keyword = ref('')
const page = ref(1)
const pageSize = ref(DOMAIN_PAGE_SIZE)
let loadRequest = 0

const filtered = computed(() => filterDomains(domains.value, keyword.value))
const total = computed(() => filtered.value.length)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / Math.max(1, pageSize.value))))
const currentPage = computed(() => Math.min(Math.max(1, page.value), pageCount.value))
const pagedItems = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filtered.value.slice(start, start + pageSize.value)
})
const searching = computed(() => keyword.value.trim() !== '')

watch([keyword, pageSize], () => { page.value = 1 })

const columns: TableColumn<OntologyDomain>[] = [
  { accessorKey: 'name', header: '名称', meta: { class: { th: styles['col-name'], td: styles['col-name'] } } },
  { accessorKey: 'description', header: '描述' },
  { accessorKey: 'ontology_count', header: '本体数', meta: { class: { th: styles.colCount, td: styles.colCount } } },
  { accessorKey: 'updated_at', header: '更新时间', meta: { class: { th: styles['col-time'], td: styles['col-time'] } } },
  { id: 'actions', header: '操作', meta: { class: { th: styles['col-actions'], td: styles['col-actions'] } } },
]

async function load() {
  const request = ++loadRequest
  loading.value = true
  loadError.value = ''
  try {
    const list = await ontologyApi.listDomains()
    if (request === loadRequest) domains.value = list
  } catch (error) {
    if (request === loadRequest) loadError.value = errorText(error, '领域列表加载失败')
  } finally {
    if (request === loadRequest) loading.value = false
  }
}

void load()

onBeforeUnmount(() => {
  loadRequest += 1
})

function onReset() {
  keyword.value = ''
  void load()
}

const formOpen = ref(false)
const editTarget = ref<OntologyDomain | null>(null)

function openCreate() {
  editTarget.value = null
  formOpen.value = true
}

function openEdit(domain: OntologyDomain) {
  editTarget.value = domain
  formOpen.value = true
}

const pendingDelete = ref<OntologyDomain | null>(null)
const deleting = ref(false)

function cancelDelete() {
  if (!deleting.value) pendingDelete.value = null
}

async function confirmDelete() {
  const target = pendingDelete.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    await ontologyApi.removeDomain(target.id)
    pendingDelete.value = null
    toast.add({ ...successNotice('delete', target.name), color: 'success', icon: 'i-lucide-check' })
    void load()
  } catch (error) {
    toast.add({
      title: '操作失败',
      description: deleteFailureText(errorText(error, '删除失败'), target.name),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <main :class="styles.page">
    <FilterPanel title="筛选条件" :collapsible="true" storage-key="ontology-domains" @search="load" @reset="onReset">
      <UFormField label="领域名称">
        <UInput v-model="keyword" icon="i-lucide-search" placeholder="按名称搜索" aria-label="按名称搜索领域">
          <template v-if="keyword" #trailing>
            <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清除搜索" @click="keyword = ''" />
          </template>
        </UInput>
      </UFormField>
    </FilterPanel>

    <ListCard title="领域列表">
      <template #toolbar>
        <UButton label="新增领域" icon="i-lucide-plus" color="primary" @click="openCreate" />
      </template>

      <UAlert
        v-if="loadError"
        :class="styles.alert"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="loadError"
        :actions="[{ label: '重试', color: 'neutral', variant: 'outline', onClick: load }]"
      />

      <ResourceTable
        :columns="columns"
        :data="pagedItems"
        :loading="loading"
        :row-key="(item: OntologyDomain) => String(item.id)"
        :table-class="styles.table"
      >
        <template #name-cell="{ row }">
          <span :class="styles.name" :title="row.original.name">{{ row.original.name }}</span>
        </template>
        <template #description-cell="{ row }">
          <span v-if="row.original.description" :class="styles.description" :title="row.original.description">{{ row.original.description }}</span>
          <span v-else :class="styles.dim">—</span>
        </template>
        <template #ontology_count-cell="{ row }">
          <span class="mono">{{ row.original.ontology_count }}</span>
        </template>
        <template #updated_at-cell="{ row }">
          <span :class="styles.dim">{{ formatDateTime(row.original.updated_at) }}</span>
        </template>
        <template #actions-cell="{ row }">
          <div :class="styles.rowActions">
            <UTooltip text="编辑">
              <UButton icon="i-lucide-pencil" color="neutral" variant="ghost" square :aria-label="`编辑领域 ${row.original.name}`" @click.stop="openEdit(row.original)" />
            </UTooltip>
            <UTooltip text="删除">
              <UButton icon="i-lucide-trash-2" color="error" variant="ghost" square :aria-label="`删除领域 ${row.original.name}`" @click.stop="pendingDelete = row.original" />
            </UTooltip>
          </div>
        </template>
        <template #loading>
          <p :class="styles.loadingText" role="status">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            正在加载领域...
          </p>
        </template>
        <template #empty>
          <UEmpty
            variant="naked"
            :icon="searching ? 'i-lucide-search-x' : 'i-lucide-tags'"
            :title="searching ? '未找到匹配的领域' : '暂无领域'"
          >
            <template v-if="!searching" #actions>
              <UButton label="新增领域" icon="i-lucide-plus" color="primary" @click="openCreate" />
            </template>
          </UEmpty>
        </template>
      </ResourceTable>

      <template #footer>
        <ResourcePagination
          :shown="pagedItems.length"
          :total="total"
          :page="currentPage"
          :items-per-page="pageSize"
          @update:page="(value: number) => { page = value }"
          @update:items-per-page="(value: number) => { pageSize = value }"
        />
      </template>
    </ListCard>

    <DomainFormModal v-model:open="formOpen" :domain="editTarget" @saved="load" />

    <UModal
      :open="pendingDelete !== null"
      title="确认删除"
      :description="pendingDelete ? `确定要删除领域「${pendingDelete.name}」吗？若仍有本体使用该领域，系统会阻止删除；删除后不可撤销。` : undefined"
      :dismissible="!deleting"
      :close="!deleting"
      @update:open="(open: boolean) => { if (!open) cancelDelete() }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="deleting" @click="cancelDelete" />
        <UButton label="确认删除" icon="i-lucide-trash-2" color="error" :loading="deleting" :disabled="deleting" @click="confirmDelete" />
      </template>
    </UModal>
  </main>
</template>

<style module src="./index.module.css"></style>
