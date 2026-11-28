<script setup lang="ts">
import { computed, nextTick, onActivated, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import { ApiError } from '@/http'
import * as instancesApi from '@/http/ontology/instances'
import * as overviewApi from '@/http/ontology/overview'
import type {
  CatalogLinkType,
  CatalogObjectType,
  EndpointSummary,
  FilterValue,
  InstanceCatalog,
  InstancePage,
  InstanceTypeStats,
  LinkRow,
  ObjectRow,
  OntologyOverview,
} from '@/interfaces/ontology/model'
import type { OntologyTabProps } from '../../types'
import OverviewSection from './components/overview-section/index.vue'
import TypeCatalog from './components/type-catalog/index.vue'
import DatasetPopover from './components/dataset-popover/index.vue'
import InstanceTable from './components/instance-table/index.vue'
import TypeProfile from './components/type-profile/index.vue'
import InstanceDrawer from './components/instance-drawer/index.vue'
import {
  PAGE_SIZES,
  buildDataColumns,
  buildFilterChips,
  compactFilters,
  findSelectedType,
  formatTypeParam,
  pageRange,
  parseTypeParam,
  resolveSelection,
  sameSelection,
  selectionExists,
  serializeFilters,
  toggleFilterValue,
  typeLabel,
  type ActiveFilters,
  type FilterChip,
  type TypeSelection,
} from './instance-browser'
import { formatNumber } from './instance-format'

defineOptions({ name: 'OntologyDataTab' })

const props = defineProps<OntologyTabProps>()
const emit = defineEmits<{ openVersions: []; refresh: [] }>()

const route = useRoute()
const router = useRouter()
const toast = useToast()

const ontologyId = computed(() => props.ontology.id)

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

// ---------- 目录与概览 ----------

const catalog = shallowRef<InstanceCatalog | null>(null)
const catalogLoading = ref(false)
const catalogError = ref<string | null>(null)
const releaseMissing = ref(false)
const overview = shallowRef<OntologyOverview | null>(null)
let catalogToken = 0
let overviewToken = 0

// ---------- 浏览状态 ----------

const selection = ref<TypeSelection | null>(null)
const draftKeyword = ref('')
const keyword = ref('')
const filters = ref<ActiveFilters>({})
/** 来源过滤只对对象类型有意义，切到关系类型时随其他条件一起清空。 */
const sourceFilter = ref<string | null>(null)
const page = ref(1)
const pageSize = ref<number>(PAGE_SIZES[0])

const rowsPage = shallowRef<{ selectionKey: string; data: InstancePage<ObjectRow | LinkRow> } | null>(null)
const rowsLoading = ref(false)
const rowsError = ref<string | null>(null)
let rowsToken = 0

const stats = shallowRef<{ selectionKey: string; data: InstanceTypeStats } | null>(null)
const statsLoading = ref(false)
const statsError = ref<string | null>(null)
let statsToken = 0

const drawerOpen = ref(false)
const drawerRow = shallowRef<ObjectRow | null>(null)

const adoptOpen = ref(false)
const adopting = ref(false)

const browserRef = ref<HTMLElement | null>(null)

const selectionKey = computed(() => (selection.value ? formatTypeParam(selection.value) : ''))
const selectedType = computed(() => findSelectedType(catalog.value, selection.value))
const selectedObjectType = computed(() => (selection.value?.kind === 'object' ? (selectedType.value as CatalogObjectType | null) : null))
const selectedLinkType = computed(() => (selection.value?.kind === 'link' ? (selectedType.value as CatalogLinkType | null) : null))

// 旧类型的数据不拿来顶替：切类型时显示骨架，同类型翻页/过滤时保留旧行只显示加载条
const currentRows = computed(() => (rowsPage.value?.selectionKey === selectionKey.value ? rowsPage.value.data : null))
const rows = computed(() => currentRows.value?.items ?? [])
const total = computed(() => currentRows.value?.total ?? 0)
const range = computed(() => pageRange(page.value, pageSize.value, total.value))
const currentStats = computed(() => (stats.value?.selectionKey === selectionKey.value ? stats.value.data : null))

const columns = computed(() => buildDataColumns(
  selectedType.value?.properties ?? [],
  selectedObjectType.value?.primaryKey,
  rows.value,
  selection.value?.kind ?? 'object',
))
const activeSource = computed(() => (selection.value?.kind === 'object' ? sourceFilter.value : null))
const chips = computed(() => buildFilterChips(filters.value, activeSource.value, columns.value))
const hasQuery = computed(() => Boolean(keyword.value) || chips.value.length > 0)
const legacy = computed(() => catalog.value?.legacyProjection ?? null)
const pageSizeItems: { label: string; value: number }[] = PAGE_SIZES.map((size) => ({ label: `${size} 条/页`, value: size }))
const searchPlaceholder = computed(() => (selection.value?.kind === 'link' ? '搜索端点或属性值' : '搜索实例 ID 或属性值'))

/** 表格请求的全部条件；任一变化即重新取数，同一 tick 内多处改动只触发一次。 */
const queryKey = computed(() => (selection.value
  ? JSON.stringify([selectionKey.value, page.value, pageSize.value, keyword.value, serializeFilters(filters.value), activeSource.value])
  : ''))

// ---------- 取数 ----------

async function loadCatalog(options: { silent?: boolean } = {}) {
  const id = ontologyId.value
  const token = ++catalogToken
  if (!options.silent) catalogLoading.value = true
  catalogError.value = null
  try {
    const result = await instancesApi.getCatalog(id)
    if (token !== catalogToken) return
    releaseMissing.value = false
    catalog.value = result
    const next = resolveSelection(result, selection.value, parseTypeParam(route.query.type))
    if (!sameSelection(next, selection.value)) applySelection(next)
  } catch (error) {
    if (token !== catalogToken) return
    if (error instanceof ApiError && error.code === 'current_release_missing') {
      releaseMissing.value = true
      catalog.value = null
      applySelection(null)
      return
    }
    catalogError.value = errorMessage(error, '实例目录加载失败')
  } finally {
    if (token === catalogToken) catalogLoading.value = false
  }
}

async function loadOverview() {
  const token = ++overviewToken
  try {
    const result = await overviewApi.getOverview(ontologyId.value)
    if (token === overviewToken) overview.value = result
  } catch {
    // 概览只给 KPI 和两张图补数据，失败时它们显示空态，不拦整页
    if (token === overviewToken) overview.value = null
  }
}

async function loadRows() {
  const current = selection.value
  if (!current) return
  const key = selectionKey.value
  const token = ++rowsToken
  rowsLoading.value = true
  rowsError.value = null
  const base = {
    page: page.value,
    page_size: pageSize.value,
    keyword: keyword.value || undefined,
    filters: compactFilters(filters.value),
  }
  try {
    const data = current.kind === 'object'
      ? await instancesApi.listObjects(ontologyId.value, { ...base, object_type_id: current.id, source: activeSource.value ?? undefined })
      : await instancesApi.listLinks(ontologyId.value, { ...base, link_type_id: current.id })
    if (token !== rowsToken) return
    // 数据变少后当前页可能越界（如归属后刷新），退到最后一页再取
    if (!data.items.length && data.total > 0 && page.value > 1) {
      page.value = Math.max(1, Math.ceil(data.total / pageSize.value))
      return
    }
    rowsPage.value = { selectionKey: key, data }
  } catch (error) {
    if (token !== rowsToken) return
    rowsError.value = errorMessage(error, '实例数据加载失败')
  } finally {
    if (token === rowsToken) rowsLoading.value = false
  }
}

async function loadStats() {
  const current = selection.value
  if (!current) return
  const key = selectionKey.value
  const token = ++statsToken
  statsLoading.value = true
  statsError.value = null
  try {
    const data = await instancesApi.getStats(ontologyId.value, current.kind === 'object' ? { object_type_id: current.id } : { link_type_id: current.id })
    if (token !== statsToken) return
    stats.value = { selectionKey: key, data }
  } catch (error) {
    if (token !== statsToken) return
    statsError.value = errorMessage(error, '数据画像加载失败')
  } finally {
    if (token === statsToken) statsLoading.value = false
  }
}

function loadAll() {
  void loadCatalog()
  void loadOverview()
}

/** 写操作或发布变化后静默刷新：保留页面内容，选中类型仍存在就不动。 */
async function reloadAll() {
  await Promise.all([loadCatalog({ silent: Boolean(catalog.value) }), loadOverview()])
  void loadRows()
  void loadStats()
}

// ---------- 选择、搜索、过滤 ----------

function applySelection(next: TypeSelection | null, searchText = '') {
  selection.value = next
  page.value = 1
  draftKeyword.value = searchText
  keyword.value = searchText
  filters.value = {}
  sourceFilter.value = null
  drawerOpen.value = false
}

function selectType(next: TypeSelection) {
  if (sameSelection(next, selection.value)) return
  applySelection(next)
}

// 锚到表格上方的标题行：联动后当前类型、搜索框和过滤条件都要在视口里，用户才知道表格为什么变了
function scrollToBrowser() {
  void nextTick(() => browserRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}

function onChartSelectType(next: TypeSelection) {
  selectType(next)
  scrollToBrowser()
}

function onFilterSource(source: string) {
  // 来源构成统计的是对象实例；正在看关系时先切到第一个有实例的对象类型
  if (selection.value?.kind !== 'object') {
    const target = catalog.value?.objectTypes.find((item) => item.instanceCount > 0) ?? catalog.value?.objectTypes[0]
    if (!target) return
    applySelection({ kind: 'object', id: target.id })
  }
  sourceFilter.value = sourceFilter.value === source ? null : source
  page.value = 1
  scrollToBrowser()
}

function onFilterValue(name: string, value: FilterValue) {
  filters.value = toggleFilterValue(filters.value, name, value)
  page.value = 1
  scrollToBrowser()
}

function removeChip(chip: FilterChip) {
  if (chip.kind === 'source') sourceFilter.value = null
  else if (chip.name !== undefined && chip.value !== undefined) filters.value = toggleFilterValue(filters.value, chip.name, chip.value)
  page.value = 1
}

function clearFilters() {
  filters.value = {}
  sourceFilter.value = null
  page.value = 1
}

function applySearch() {
  draftKeyword.value = draftKeyword.value.trim()
  keyword.value = draftKeyword.value
  page.value = 1
}

function clearSearch() {
  draftKeyword.value = ''
  keyword.value = ''
  page.value = 1
}

function clearQuery() {
  clearSearch()
  clearFilters()
}

// 顺着关系看下去：切到端点所在的对象类型，用端点名称搜索，通常正好定位到那一行
function jumpToEndpoint(endpoint: EndpointSummary) {
  if (!catalog.value?.objectTypes.some((item) => item.id === endpoint.objectTypeId)) return
  applySelection({ kind: 'object', id: endpoint.objectTypeId }, endpoint.label)
  scrollToBrowser()
}

function openRow(row: ObjectRow) {
  drawerRow.value = row
  drawerOpen.value = true
}

function onPageSize(size: number) {
  pageSize.value = size
  page.value = 1
}

// ---------- 历史实例归属 ----------

const adoptDescription = computed(() => {
  const value = legacy.value
  if (!value || !catalog.value) return ''
  return `将 ${formatNumber(value.objectInstances)} 个对象实例和 ${formatNumber(value.linkInstances)} 条关系实例归属到当前发布 ${catalog.value.release.version}。确认期间数据若有变化会被拒绝。`
})

async function confirmAdopt() {
  const current = catalog.value
  if (!current || adopting.value) return
  adopting.value = true
  try {
    const result = await instancesApi.adoptLegacy(ontologyId.value, {
      expectedReleaseId: current.release.id,
      expectedObjectInstances: current.legacyProjection.objectInstances,
      expectedLinkInstances: current.legacyProjection.linkInstances,
    })
    adoptOpen.value = false
    toast.add({
      title: '历史实例已归属',
      description: `${formatNumber(result.adoptedObjectInstances)} 个对象实例、${formatNumber(result.adoptedLinkInstances)} 条关系实例`,
      color: 'success',
      icon: 'i-lucide-circle-check',
    })
    emit('refresh')
    await reloadAll()
  } catch (error) {
    toast.add({ title: '归属失败', description: errorMessage(error, '请稍后重试'), color: 'error', icon: 'i-lucide-circle-alert' })
    // 服务端状态已变（数量变化、已被归属、发布切换），按最新目录重来
    if (error instanceof ApiError && ['legacy_projection_changed', 'legacy_projection_empty', 'release_context_changed'].includes(error.code)) {
      adoptOpen.value = false
      void reloadAll()
    }
  } finally {
    adopting.value = false
  }
}

// ---------- 地址同步 ----------

/** 选中类型写回 ?type=，刷新或分享链接时停在同一类型；只在本标签可见时写。 */
function syncTypeQuery() {
  const current = selection.value
  if (!current || route.name !== 'ontology-detail' || route.query.tab !== 'data') return
  const param = formatTypeParam(current)
  if (route.query.type === param) return
  void router.replace({ query: { ...route.query, type: param } })
}

watch(selectionKey, (key) => {
  if (!key) return
  syncTypeQuery()
  void loadStats()
})

watch(queryKey, (key) => {
  if (key) void loadRows()
})

// 数据映射标签「查看实例」会带着 type 切过来；标签被 KeepAlive 缓存时靠这里接住
watch(() => route.query.type, (value) => {
  if (route.name !== 'ontology-detail' || route.query.tab !== 'data' || !catalog.value) return
  const requested = parseTypeParam(value)
  if (requested && selectionExists(catalog.value, requested)) selectType(requested)
})

// 外壳切标签时只保留 tab，回到本标签补回 type
onActivated(syncTypeQuery)

// 在历史版本里发布了新版本：目录、实例都跟着当前发布走
watch(() => props.ontology.current_release_id, (next, previous) => {
  if (next !== previous) void reloadAll()
})

loadAll()
</script>

<template>
  <div :class="$style.root">
    <UEmpty
      v-if="releaseMissing"
      :class="$style.state"
      variant="naked"
      icon="i-lucide-package-open"
      title="当前本体还没有发布版本"
      :actions="[{ label: '查看历史版本', icon: 'i-lucide-git-branch', color: 'neutral', variant: 'outline', onClick: () => emit('openVersions') }]"
    />

    <div v-else-if="!catalog && !catalogError" :class="$style.skeletons" aria-busy="true">
      <div :class="$style.skeletonKpis">
        <USkeleton v-for="index in 4" :key="index" :class="$style.skeletonKpi" />
      </div>
      <div :class="$style.skeletonCharts">
        <USkeleton v-for="index in 3" :key="index" :class="$style.skeletonChart" />
      </div>
      <div :class="$style.skeletonBrowser">
        <USkeleton :class="$style.skeletonCatalog" />
        <USkeleton :class="$style.skeletonTable" />
      </div>
    </div>

    <UEmpty
      v-else-if="!catalog"
      :class="$style.state"
      variant="naked"
      icon="i-lucide-cloud-off"
      title="实例目录加载失败"
      :description="catalogError ?? undefined"
      :actions="[{ label: '重试', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: catalogLoading, onClick: loadAll }]"
    />

    <template v-else>
      <UAlert
        v-if="legacy && legacy.total > 0"
        color="warning"
        variant="subtle"
        icon="i-lucide-history"
        orientation="horizontal"
        :title="`${formatNumber(legacy.total)} 条历史实例未归属当前发布`"
        :description="legacy.blockingReasons.map((item) => item.message).join('；') || undefined"
        :actions="legacy.canAdopt ? [{ label: '归属到当前发布', color: 'warning', variant: 'solid', onClick: () => { adoptOpen = true } }] : []"
      />

      <OverviewSection :catalog="catalog" :overview="overview" @select-type="onChartSelectType" @filter-source="onFilterSource" />

      <UEmpty
        v-if="!catalog.objectTypes.length && !catalog.linkTypes.length"
        :class="$style.state"
        variant="naked"
        icon="i-lucide-boxes"
        title="当前发布版本还没有对象或关系类型"
      />

      <div v-else :class="$style.browser">
        <section :class="$style.catalogGroup">
          <div :class="$style.groupHeader">
            <h2 :class="$style.groupTitle">目录</h2>
            <UBadge :label="`当前发布 ${catalog.release.version}`" color="primary" variant="subtle" size="sm" />
          </div>
          <UCard variant="outline" :class="$style.catalogCard" :ui="{ body: 'p-2 sm:p-2' }">
            <TypeCatalog :catalog="catalog" :selection="selection" @select="selectType" />
          </UCard>
        </section>

        <section ref="browserRef" :class="$style.tableGroup">
          <div :class="$style.groupHeader">
            <div :class="$style.typeTitle">
              <h2 :class="$style.groupTitle">{{ selectedType ? typeLabel(selectedType) : '实例数据' }}</h2>
              <span v-if="selectedType" :class="$style.code">{{ selectedType.name }}</span>
              <DatasetPopover v-if="selectedType" :key="selectionKey" :datasets="selectedType.associatedDatasets" />
            </div>
            <form :class="$style.search" role="search" @submit.prevent="applySearch">
              <UInput v-model="draftKeyword" icon="i-lucide-search" :placeholder="searchPlaceholder" aria-label="搜索实例" :class="$style.searchInput">
                <template v-if="draftKeyword" #trailing>
                  <UButton type="button" icon="i-lucide-x" color="neutral" variant="link" size="xs" aria-label="清除搜索" @click="clearSearch" />
                </template>
              </UInput>
              <UButton type="submit" label="查询" color="neutral" variant="outline" />
            </form>
          </div>

          <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
            <div v-if="chips.length" :class="$style.chips">
              <UButton
                v-for="chip in chips"
                :key="chip.key"
                :label="chip.label"
                trailing-icon="i-lucide-x"
                color="primary"
                variant="soft"
                size="xs"
                :aria-label="`移除过滤：${chip.label}`"
                @click="removeChip(chip)"
              />
              <UButton label="全部清除" color="neutral" variant="ghost" size="xs" @click="clearFilters" />
            </div>

            <UAlert
              v-if="rowsError"
              :class="$style.inlineAlert"
              color="error"
              variant="subtle"
              icon="i-lucide-circle-alert"
              orientation="horizontal"
              :title="rowsError"
              :actions="[{ label: '重试', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: loadRows }]"
            />

            <div v-if="!currentRows && (rowsLoading || !rowsError)" :class="$style.tableSkeleton" aria-busy="true">
              <USkeleton v-for="index in 6" :key="index" :class="$style.rowSkeleton" />
            </div>
            <UEmpty
              v-else-if="currentRows && !rows.length"
              :class="$style.tableEmpty"
              variant="naked"
              size="sm"
              :icon="selection?.kind === 'link' ? 'i-lucide-link-2' : 'i-lucide-box'"
              :title="hasQuery ? '没有匹配的实例数据' : '该类型还没有实例数据'"
              :actions="hasQuery ? [{ label: '清除条件', color: 'neutral', variant: 'outline', onClick: clearQuery }] : undefined"
            />
            <InstanceTable
              v-else-if="currentRows && selection"
              :kind="selection.kind"
              :rows="rows"
              :columns="columns"
              :catalog="catalog"
              :link-type="selectedLinkType"
              :class="{ [$style.refreshing]: rowsLoading }"
              @open="openRow"
              @jump="jumpToEndpoint"
            />

            <footer v-if="total > 0" :class="$style.footer">
              <span :class="$style.range">显示 {{ formatNumber(range.start) }}–{{ formatNumber(range.end) }} / {{ formatNumber(total) }} 条</span>
              <div :class="$style.pager">
                <USelect
                  :model-value="pageSize"
                  :items="pageSizeItems"
                  aria-label="每页条数"
                  :class="$style.pageSize"
                  @update:model-value="onPageSize"
                />
                <UPagination v-model:page="page" :items-per-page="pageSize" :total="total" :sibling-count="1" />
              </div>
            </footer>
          </UCard>
        </section>
      </div>

      <TypeProfile
        v-if="selection && selectedType"
        :kind="selection.kind"
        :type-node="selectedType"
        :stats="currentStats"
        :loading="statsLoading"
        :error="statsError"
        :active-filters="filters"
        @filter="onFilterValue"
        @retry="loadStats"
      />

      <InstanceDrawer
        v-model:open="drawerOpen"
        :ontology-id="ontologyId"
        :object-type="selectedObjectType"
        :columns="columns"
        :row="drawerRow"
      />

      <UModal v-model:open="adoptOpen" title="归属历史实例" :description="adoptDescription">
        <template #footer>
          <UButton label="取消" color="neutral" variant="outline" @click="adoptOpen = false" />
          <UButton label="确认归属" :loading="adopting" @click="confirmAdopt" />
        </template>
      </UModal>
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
