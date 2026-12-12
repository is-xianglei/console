<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import { ResourcePagination } from '@/components'
import { ApiError } from '@/http'
import * as ontologyApi from '@/http/ontology/ontologies'
import { useListUrlState } from '@/hooks/useListUrlState'
import { useHighlightFromQuery } from '@/hooks/useSaveFeedback'
import type { OntologyDomain, OntologyListItem } from '@/interfaces/ontology/model'
import { formatDateTime } from '../datetime'
import OntologyFormModal from './components/ontology-form-modal/index.vue'
import {
  ONTOLOGY_PAGE_SIZES,
  checkImportFile,
  errorText,
  filterOntologies,
  importErrorMessages,
  isCreatePath,
  ontologyIcon,
  ontologyIconTone,
  parseImportText,
  type ImportNotice,
  sortByCreated,
  sortDomainsByName,
} from './helpers'

defineOptions({ name: 'OntologyListPage' })

/** USelect 不接受空字符串作选项值，「全部领域」用哨兵值占位。 */
const ALL_DOMAINS = '__all__'
/** 列表接口单页上限（后端 page_size 最大 100）；前端过滤分页需要全量，超出时逐页拉取。 */
const FETCH_PAGE_SIZE = 100

const route = useRoute()
const router = useRouter()
const toast = useToast()
const highlight = useHighlightFromQuery()
const gridRef = ref<HTMLElement | null>(null)

const { state, reset: resetFilters } = useListUrlState({
  defaults: { keyword: '', domain: '', page: 1, pageSize: ONTOLOGY_PAGE_SIZES[0] },
  resetPageOn: ['keyword', 'domain', 'pageSize'],
})

const items = ref<OntologyListItem[]>([])
const domains = ref<OntologyDomain[]>([])
const loading = ref(true)
const loadError = ref(false)
let loadRequest = 0

const formOpen = ref(false)
const editTarget = ref<OntologyListItem | null>(null)
const pendingDelete = ref<OntologyListItem | null>(null)
const deleting = ref(false)
const importing = ref(false)
const importFailure = ref<{ title: string; errors: string[] } | null>(null)

const hasActiveFilter = computed(() => state.keyword.trim() !== '' || state.domain !== '')
const filtered = computed(() => filterOntologies(items.value, state.keyword, state.domain))
const total = computed(() => filtered.value.length)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / Math.max(1, state.pageSize))))
const clampedPage = computed(() => Math.min(Math.max(1, state.page), pageCount.value))
const pagedItems = computed(() => {
  const start = (clampedPage.value - 1) * state.pageSize
  return filtered.value.slice(start, start + state.pageSize)
})
const showSkeleton = computed(() => loading.value && !items.value.length && !loadError.value)
const showEmpty = computed(() => !loading.value && !loadError.value && !pagedItems.value.length)
const countText = computed(() => (hasActiveFilter.value
  ? `共 ${filtered.value.length} / ${items.value.length} 个本体`
  : `共 ${items.value.length} 个本体`))

function hasUpdate(item: OntologyListItem): boolean {
  return Boolean(item.updated_at) && item.updated_at !== item.created_at
}

/** 有实质更新时写「更新于」，否则写「创建于」，避免把创建时间读成最近修改。 */
function timeText(item: OntologyListItem): string {
  const updated = hasUpdate(item)
  return `${updated ? '更新于' : '创建于'} ${formatDateTime(updated ? item.updated_at : item.created_at)}`
}

/** 悬停提示，同参考 timeTitle。 */
function timeTitle(item: OntologyListItem): string {
  return hasUpdate(item) ? `最近更新：${formatDateTime(item.updated_at)}` : `创建时间：${formatDateTime(item.created_at)}`
}

function descriptionOf(item: OntologyListItem): string {
  return item.description?.trim().replace(/\s+/g, ' ') ?? ''
}

function metricsOf(item: OntologyListItem) {
  return [
    { label: '对象实体', value: item.entity_count ?? 0 },
    { label: '实体关系', value: item.relation_count ?? 0 },
    { label: '执行动作', value: item.action_count ?? 0 },
    { label: '哨兵引擎', value: item.sentinel_count ?? 0 },
  ]
}

const domainOptions = computed(() => {
  const names = domains.value.map((domain) => domain.name)
  // URL 里带的领域可能已被删除，仍列出来让下拉框能显示当前值
  if (state.domain && !names.includes(state.domain)) names.push(state.domain)
  return [{ value: ALL_DOMAINS, label: '全部领域' }, ...names.map((name) => ({ value: name, label: name }))]
})

async function fetchAllOntologies(): Promise<OntologyListItem[]> {
  const first = await ontologyApi.list({ page: 1, page_size: FETCH_PAGE_SIZE })
  const all = [...first.items]
  for (let page = 2; all.length < first.total; page += 1) {
    const next = await ontologyApi.list({ page, page_size: FETCH_PAGE_SIZE })
    if (!next.items.length) break
    all.push(...next.items)
  }
  return all
}

/** 同参考：领域单独读取，失败不影响本体列表，下拉里只剩「全部领域」。 */
async function loadDomains() {
  try {
    domains.value = sortDomainsByName(await ontologyApi.listDomains())
  } catch {
    // 保留上一次的领域列表
  }
}

async function load() {
  const request = ++loadRequest
  loading.value = true
  loadError.value = false
  void loadDomains()
  try {
    const list = await fetchAllOntologies()
    if (request !== loadRequest) return
    items.value = sortByCreated(list)
  } catch {
    if (request === loadRequest) loadError.value = true
  } finally {
    if (request === loadRequest) loading.value = false
  }
}

void load()

onBeforeUnmount(() => {
  loadRequest += 1
})

function onDomainChange(value: unknown) {
  state.domain = value === ALL_DOMAINS ? '' : String(value ?? '')
}

function goToDetail(item: OntologyListItem) {
  void router.push({ name: 'ontology-detail', params: { id: item.id } })
}

function onCardKeydown(event: KeyboardEvent, item: OntologyListItem) {
  if (event.target !== event.currentTarget) return
  goToDetail(item)
}

function openCreate() {
  editTarget.value = null
  formOpen.value = true
}

function openEdit(item: OntologyListItem) {
  editTarget.value = item
  formOpen.value = true
}

// ===== /new 深链（同参考 OntologyListPage defaultCreateOpen）=====
const createLink = computed(() => isCreatePath(route.path))

/** 关掉新建弹窗或建好后回到列表地址；筛选条件留在 query 里，一并带回。 */
function leaveCreateLink() {
  if (createLink.value) void router.replace({ name: 'ontology-list', query: route.query })
}

watch(createLink, (active) => {
  if (active) openCreate()
  // 从深链后退离开时，同参考一并收起新建弹窗
  else if (formOpen.value && !editTarget.value) formOpen.value = false
}, { immediate: true })

watch(formOpen, (open) => {
  if (!open) leaveCreateLink()
})

/**
 * 保存后原地刷新并高亮：列表按创建时间倒序，新建的排在最前、编辑的留在原位，翻到它所在的页；
 * 被当前筛选挡住时清掉关键字和领域，否则用户看不到刚保存的本体。
 * 先落地 ?highlight，再改筛选和页码，useListUrlState 合并 query 时才会带上它。
 */
async function onSaved(saved: OntologyListItem) {
  await load()
  if (!items.value.some((item) => item.id === saved.id)) return
  // 带上路由名：从 /new 深链新建时，即使回列表地址的导航还没落地，也不会把高亮写回 /new 再打开弹窗
  await router.replace({ name: 'ontology-list', query: { ...route.query, highlight: saved.id } })
  if (!filtered.value.some((item) => item.id === saved.id)) {
    state.keyword = ''
    state.domain = ''
  }
  const index = filtered.value.findIndex((item) => item.id === saved.id)
  if (index >= 0) state.page = Math.floor(index / state.pageSize) + 1
}

/** 带 ?highlight 时等卡片渲染出来再滚入视口。 */
watch(
  () => [highlight.value, pagedItems.value] as const,
  ([id]) => {
    if (!id) return
    void nextTick(() => {
      gridRef.value
        ?.querySelector<HTMLElement>(`[data-ontology-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
  },
)

function cancelDelete() {
  if (!deleting.value) pendingDelete.value = null
}

async function confirmDelete() {
  const target = pendingDelete.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    await ontologyApi.remove(target.id)
    pendingDelete.value = null
    items.value = items.value.filter((item) => item.id !== target.id)
    // 删掉当前页最后一张卡时退回上一页
    if (state.page > pageCount.value) state.page = pageCount.value
    toast.add({ title: '本体已删除', description: '相关结构、映射与版本数据已一并移除。', color: 'success', icon: 'i-lucide-trash-2' })
  } catch (error) {
    toast.add({ title: '本体删除失败', description: errorText(error, '请稍后重试。'), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    deleting.value = false
  }
}

function importFailed(notice: ImportNotice) {
  toast.add({ ...notice, color: 'error', icon: 'i-lucide-circle-alert' })
}

async function onImportFile(value: unknown) {
  if (!(value instanceof File) || importing.value) return
  const fileIssue = checkImportFile(value)
  if (fileIssue) {
    importFailed(fileIssue)
    return
  }
  importFailure.value = null
  importing.value = true
  try {
    const parsed = parseImportText(await value.text())
    if ('error' in parsed) {
      importFailed(parsed.error)
      return
    }
    const result = await ontologyApi.importStructure(parsed.body)
    toast.add({ title: '本体导入完成', description: `已导入「${result.ontology.name}」，即将打开详情。`, color: 'success', icon: 'i-lucide-check' })
    await router.push({ name: 'ontology-detail', params: { id: result.ontology.id } })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'ontology_import_validation_failed') {
      importFailure.value = { title: error.message, errors: importErrorMessages(error.details) }
    } else {
      importFailed({ title: '本体导入失败', description: errorText(error, '请确认文件来自本体结构 JSON 导出。') })
    }
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <main :class="$style.page">
    <div :class="$style.inner">
      <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <section :class="$style.filterBar" aria-label="本体筛选">
          <UInput v-model="state.keyword" :class="$style.search" size="lg" icon="i-lucide-search" placeholder="搜索本体名称或描述" aria-label="按本体名称或描述筛选">
            <template v-if="state.keyword" #trailing>
              <UButton icon="i-lucide-x" color="neutral" variant="link" size="xs" aria-label="清除名称筛选" @click="state.keyword = ''" />
            </template>
          </UInput>
          <USelect
            :model-value="state.domain || ALL_DOMAINS"
            :class="$style.domain"
            size="lg"
            :items="domainOptions"
            aria-label="按所属领域筛选"
            @update:model-value="onDomainChange"
          />
          <UButton v-if="hasActiveFilter" icon="i-lucide-x" label="清除筛选" color="neutral" variant="ghost" size="lg" @click="resetFilters" />
          <span :class="$style.count" aria-live="polite">{{ countText }}</span>
          <UButton icon="i-lucide-plus" label="立即创建" color="primary" size="lg" @click="openCreate" />
        </section>
      </UCard>

      <UAlert
        v-if="importFailure"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="importFailure.title"
        close
        role="alert"
        @update:open="importFailure = null"
      >
        <template v-if="importFailure.errors.length" #description>
          <ul :class="$style.importErrors">
            <li v-for="(message, index) in importFailure.errors" :key="index">{{ message }}</li>
          </ul>
        </template>
      </UAlert>

      <div ref="gridRef" :class="$style.grid" :aria-busy="showSkeleton">
        <article :class="$style.createCard">
          <span :class="$style.createIcon" aria-hidden="true"><UIcon name="i-lucide-plus" /></span>
          <div :class="$style.createText">
            <h2 :class="$style.createTitle">新建本体</h2>
            <p :class="$style.createHint">快速创建本体模型</p>
          </div>
          <div :class="$style.createActions">
            <UButton label="立即创建" color="primary" variant="outline" @click="openCreate" />
            <UFileUpload
              v-slot="{ open }"
              :model-value="null"
              accept=".json,application/json"
              reset
              :dropzone="false"
              :interactive="false"
              :preview="false"
              :disabled="importing"
              aria-label="选择本体结构 JSON 文件"
              @update:model-value="onImportFile"
            >
              <UButton :label="importing ? '正在导入' : '本地导入'" color="primary" variant="outline" :loading="importing" @click="open()" />
            </UFileUpload>
          </div>
        </article>

        <template v-if="showSkeleton">
          <USkeleton v-for="n in 3" :key="n" :class="$style.skeleton" />
        </template>

        <div v-else-if="loadError" :class="[$style.emptyCell, $style.errorCell]" role="alert">
          <UEmpty variant="naked" icon="i-lucide-circle-alert" title="本体列表加载失败，请检查网络连接后重试。">
            <template #actions>
              <UButton icon="i-lucide-refresh-cw" label="重新加载" color="error" variant="outline" @click="load" />
            </template>
          </UEmpty>
        </div>

        <div v-else-if="showEmpty" :class="$style.emptyCell">
          <UEmpty
            variant="naked"
            :icon="hasActiveFilter ? 'i-lucide-search-x' : 'i-lucide-network'"
            :title="hasActiveFilter ? '没有符合条件的本体' : '还没有创建本体'"
          >
            <template v-if="hasActiveFilter" #actions>
              <UButton icon="i-lucide-rotate-ccw" label="清除筛选" color="neutral" variant="outline" @click="resetFilters" />
            </template>
          </UEmpty>
        </div>

        <template v-else>
          <article
            v-for="item in pagedItems"
            :key="item.id"
            :data-ontology-id="item.id"
            :class="[$style.card, highlight === String(item.id) && $style.highlighted]"
            role="link"
            tabindex="0"
            :aria-label="`查看本体 ${item.name} 详情`"
            @click="goToDetail(item)"
            @keydown.enter.space.prevent="onCardKeydown($event, item)"
          >
            <div :class="$style.cardBody">
              <div :class="$style.cardHead">
                <span :class="$style.avatar" :data-tone="ontologyIconTone(item.icon)" aria-hidden="true"><UIcon :name="ontologyIcon(item.icon)" /></span>
                <div :class="$style.cardTitle">
                  <button type="button" :class="$style.cardName" :title="item.name" @click.stop="goToDetail(item)">{{ item.name }}</button>
                  <div :class="$style.badges">
                    <span :class="$style.domainBadge" :title="item.domain || undefined">{{ item.domain || '未设置领域' }}</span>
                    <span v-if="item.current_release_version" :class="$style.versionBadge">{{ item.current_release_version }}</span>
                    <span v-else :class="$style.unreleasedBadge">未发布</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                :class="[$style.cardDesc, { [$style.placeholder]: !descriptionOf(item) }]"
                :title="descriptionOf(item) || '暂无描述'"
                @click.stop="goToDetail(item)"
              >
                {{ descriptionOf(item) || '暂无描述' }}
              </button>
              <dl :class="$style.metrics">
                <div v-for="metric in metricsOf(item)" :key="metric.label">
                  <dt>{{ metric.label }}</dt>
                  <dd>{{ metric.value }}</dd>
                </div>
              </dl>
            </div>
            <footer :class="$style.cardFoot">
              <UButton icon="i-lucide-eye" label="查看" color="neutral" variant="soft" size="xs" :class="$style.footButton" :aria-label="`查看本体 ${item.name} 详情`" @click.stop="goToDetail(item)" />
              <UButton icon="i-lucide-pencil" label="编辑" color="neutral" variant="soft" size="xs" :class="$style.footButton" :aria-label="`编辑本体 ${item.name}`" @click.stop="openEdit(item)" />
              <UTooltip :text="timeTitle(item)">
                <span :class="$style.time">{{ timeText(item) }}</span>
              </UTooltip>
              <UTooltip text="删除本体">
                <UButton
                  icon="i-lucide-trash-2"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  square
                  :class="$style.delete"
                  :aria-label="`删除本体 ${item.name}`"
                  @click.stop="pendingDelete = item"
                />
              </UTooltip>
            </footer>
          </article>
        </template>
      </div>

      <ResourcePagination
        v-if="!loadError && total > state.pageSize"
        :class="$style.pagination"
        :shown="pagedItems.length"
        :total="total"
        :page="clampedPage"
        :items-per-page="state.pageSize"
        :page-sizes="ONTOLOGY_PAGE_SIZES"
        @update:page="(page: number) => { state.page = page }"
        @update:items-per-page="(size: number) => { state.pageSize = size }"
      />
    </div>

    <OntologyFormModal
      v-model:open="formOpen"
      :ontology="editTarget"
      :domains="domains"
      :default-domain="state.domain"
      @saved="onSaved"
    />

    <UModal
      :open="pendingDelete !== null"
      :title="pendingDelete ? `删除「${pendingDelete.name}」？` : '删除本体？'"
      description="本体结构、数据映射与版本记录将被永久移除。此操作无法撤销，请确认你不再需要这些内容。"
      :dismissible="!deleting"
      :close="!deleting"
      @update:open="(open: boolean) => { if (!open) cancelDelete() }"
    >
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="deleting" @click="cancelDelete" />
        <UButton label="删除本体" color="error" :loading="deleting" :disabled="deleting" @click="confirmDelete" />
      </template>
    </UModal>
  </main>
</template>

<style module src="./index.module.css"></style>
