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
import { isWorkspaceManager } from '@/routes/settings/sections'
import { useAuthStore } from '@/stores/auth'
import type { OntologyTabProps } from '../../types'
import { emptyCatalog, emptyOverview, isReleaseMissing } from '../../empty-release'
import OverviewSection from './components/overview-section/index.vue'
import TypeCatalog from './components/type-catalog/index.vue'
import DatasetPopover from './components/dataset-popover/index.vue'
import InstanceTable from './components/instance-table/index.vue'
import TypeProfile from './components/type-profile/index.vue'
import InstanceDrawer from './components/instance-drawer/index.vue'
import SummaryBar from './components/summary-bar/index.vue'
import {
  PAGE_SIZES,
  buildDataColumns,
  buildFilterChips,
  clampPageInput,
  compactFilters,
  findSelectedType,
  formatTypeParam,
  pageCount,
  pageRange,
  parseTypeParam,
  resolveLegacyAction,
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
const authStore = useAuthStore()
/** 照参考只有管理员能归属历史实例；后端 adopt-legacy 同样校验，非管理员 403。 */
const canManage = computed(() => isWorkspaceManager(authStore.currentWorkspace?.membership_role))

const ontologyId = computed(() => props.ontology.id)

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

// ---------- 目录与概览 ----------

const catalog = shallowRef<InstanceCatalog | null>(null)
const catalogLoading = ref(false)
const catalogError = ref<string | null>(null)
/** 本体还没有发布版本（只有改动前建的旧本体会这样）：目录按空的发布版本展示。 */
const releaseMissing = ref(false)
const overview = shallowRef<OntologyOverview | null>(null)
let catalogToken = 0
let overviewToken = 0

// ---------- 浏览状态 ----------

const selection = ref<TypeSelection | null>(null)
const draftKeyword = ref('')
const keyword = ref('')
const filters = ref<ActiveFilters>({})
/** 来源过滤只对对象类型生效；看关系类型时请求不带来源，但筛选标签照样显示（照参考）。 */
const sourceFilter = ref<string | null>(null)
const page = ref(1)
const pageSize = ref<number>(PAGE_SIZES[0])
/** 页码输入框的草稿：回车或失焦才跳转。 */
const pageDraft = ref('1')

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
/** 归属失败的原因：照参考留在确认框和横幅里，不关确认框。 */
const adoptError = ref<string | null>(null)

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
const pages = computed(() => pageCount(total.value, pageSize.value))
const currentStats = computed(() => (stats.value?.selectionKey === selectionKey.value ? stats.value.data : null))

const columns = computed(() => buildDataColumns(
  selectedType.value?.properties ?? [],
  selectedObjectType.value?.primary_key,
  rows.value,
  selection.value?.kind ?? 'object',
))
const activeSource = computed(() => (selection.value?.kind === 'object' ? sourceFilter.value : null))
const chips = computed(() => buildFilterChips(filters.value, sourceFilter.value, columns.value))
const legacy = computed(() => catalog.value?.legacy_projection ?? null)
const legacyActions = computed(() => {
  const action = resolveLegacyAction(legacy.value, canManage.value)
  if (action === 'adopt') {
    return [{
      label: adopting.value ? '正在修复…' : `安全归属到 ${catalog.value?.release.version ?? ''}`,
      color: 'warning' as const,
      variant: 'solid' as const,
      disabled: adopting.value,
      onClick: openAdopt,
    }]
  }
  if (action === 'open-mapping') return [{ label: '查看数据映射', color: 'info' as const, variant: 'outline' as const, onClick: () => goTab('data-mapping') }]
  return []
})
/** 历史实例横幅：能归属用警告色，不能归属用信息色；正文写对象和关系各多少条（照参考）。 */
const legacyBanner = computed(() => {
  const value = legacy.value
  if (!value || value.total <= 0) return null
  const counts = `共 ${formatNumber(value.object_instances)} 个对象实例、${formatNumber(value.link_instances)} 条关系实例。`
  const reasons = value.can_adopt ? '' : value.blocking_reasons.map((item) => item.message).join('；')
  return {
    color: value.can_adopt ? 'warning' as const : 'info' as const,
    title: value.can_adopt ? '检测到可安全归属的历史实例' : '检测到尚未进入当前发布版本的运行数据',
    description: [counts, reasons].filter(Boolean).join('\n'),
  }
})
/** 目录为空时的空态。没有发布版本时照参考给「查看版本演进」，打开历史版本弹窗（不切标签）。 */
const catalogEmptyState = computed(() => (releaseMissing.value
  ? {
      title: '当前本体还没有发布版本',
      description: '实例数据展示已发布版本的当前态投影。请先在「本体结构」完成建模、在「数据映射」配置灌入，发布后再来验收实例数据。',
      actions: [{ label: '查看版本演进', color: 'primary' as const, onClick: () => emit('openVersions') }],
    }
  : {
      title: '当前发布版本还没有对象实体或实体关系',
      description: '可先在「本体结构」查看发布快照的建模内容',
      actions: [{ label: '查看本体结构', color: 'neutral' as const, variant: 'outline' as const, onClick: () => goTab('design') }],
    }))
const pageSizeItems: { label: string; value: number }[] = PAGE_SIZES.map((size) => ({ label: `${size} 条`, value: size }))
const searchPlaceholder = computed(() => (selection.value?.kind === 'link' ? '搜索关系端点或属性值' : '搜索外部 ID 或属性值'))

/** 表格请求的全部条件；任一变化即重新取数，同一 tick 内多处改动只触发一次。 */
const queryKey = computed(() => (selection.value
  ? JSON.stringify([selectionKey.value, page.value, pageSize.value, keyword.value, serializeFilters(filters.value), activeSource.value])
  : ''))

// ---------- 取数 ----------

async function loadCatalog(options: { silent?: boolean } = {}) {
  const id = ontologyId.value
  const token = ++catalogToken
  catalogError.value = null
  // 还没有发布版本：按空的发布版本展示，目录为空，表格区给出引导
  if (props.ontology.current_release_id == null) {
    showEmptyCatalog()
    catalogLoading.value = false
    return
  }
  if (!options.silent) catalogLoading.value = true
  try {
    const result = await instancesApi.getCatalog(id)
    if (token !== catalogToken) return
    catalog.value = result
    releaseMissing.value = false
    const next = resolveSelection(result, selection.value, parseTypeParam(route.query.type))
    if (!sameSelection(next, selection.value)) applySelection(next)
  } catch (error) {
    if (token !== catalogToken) return
    if (isReleaseMissing(error)) {
      showEmptyCatalog()
      return
    }
    catalogError.value = errorMessage(error, '实例目录加载失败')
  } finally {
    if (token === catalogToken) catalogLoading.value = false
  }
}

function goTab(tab: 'design' | 'data-mapping') {
  void router.replace({ query: { tab } })
}

function showEmptyCatalog() {
  catalog.value = emptyCatalog()
  releaseMissing.value = true
  applySelection(null)
}

async function loadOverview() {
  const token = ++overviewToken
  if (props.ontology.current_release_id == null) {
    overview.value = emptyOverview()
    return
  }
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

/** 照参考：再点当前已选的类型也重置页码、搜索和过滤。 */
function selectType(next: TypeSelection) {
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

// 照参考只切换来源过滤，不切类型
function onFilterSource(source: string) {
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

// 顺着关系看下去：切到端点所在的对象类型，用端点名称搜索，通常正好定位到那一行
function jumpToEndpoint(endpoint: EndpointSummary) {
  if (!catalog.value?.object_types.some((item) => item.id === endpoint.object_type_id)) return
  applySelection({ kind: 'object', id: endpoint.object_type_id }, endpoint.label)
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

function goPage(next: number) {
  page.value = Math.min(Math.max(1, next), pages.value)
}

/** 页码输入：回车或失焦时跳转，夹到合法范围；不是数字时退回当前页。 */
function commitPageJump() {
  const next = clampPageInput(pageDraft.value, pages.value)
  if (next !== null && next !== page.value) page.value = next
  else pageDraft.value = String(page.value)
}

watch(page, (value) => {
  pageDraft.value = String(value)
})

// ---------- 历史实例归属 ----------

const adoptDescription = computed(() => {
  const value = legacy.value
  if (!value || !catalog.value) return ''
  return `系统将把 ${formatNumber(value.object_instances)} 个对象实例和 ${formatNumber(value.link_instances)} 条关系实例连同可验证事实归属到当前发布版本 ${catalog.value.release.version}。操作会写入审计日志；若数据在确认期间变化，服务端将拒绝提交。`
})
/** 刷新后已经没有可归属的历史实例时，确认按钮不再可点，免得再提交一次必然被拒。 */
const canConfirmAdopt = computed(() => Boolean(legacy.value?.can_adopt && legacy.value.total > 0 && canManage.value))

function openAdopt() {
  adoptOpen.value = true
}

async function confirmAdopt() {
  const current = catalog.value
  if (!current || adopting.value || !canConfirmAdopt.value) return
  adopting.value = true
  adoptError.value = null
  try {
    await instancesApi.adoptLegacy(ontologyId.value, {
      expected_release_id: current.release.id,
      expected_object_instances: current.legacy_projection.object_instances,
      expected_link_instances: current.legacy_projection.link_instances,
    })
    adoptOpen.value = false
    toast.add({
      title: '历史实例已安全归属',
      description: `已归属到当前发布版本 ${current.release.version}，实例目录已刷新。`,
      color: 'success',
      icon: 'i-lucide-circle-check',
    })
    emit('refresh')
    await reloadAll()
  } catch (error) {
    // 照参考：错误留在确认框和横幅里，确认框不关
    adoptError.value = errorMessage(error, '数据加载失败，请稍后重试')
    // 服务端状态已变（数量变化、已被归属、发布切换）：确认框开着，后台按最新目录刷新数量
    if (error instanceof ApiError && ['legacy_projection_changed', 'legacy_projection_empty', 'release_context_changed'].includes(error.code)) {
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
  // 本标签自己回写 ?type= 时也会走到这里，同一类型不能重置搜索和过滤
  if (requested && selectionExists(catalog.value, requested) && !sameSelection(requested, selection.value)) selectType(requested)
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
    <div v-if="!catalog && !catalogError" :class="$style.skeletons" aria-busy="true">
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
      <OverviewSection
        :catalog="catalog"
        :overview="overview"
        @select-type="onChartSelectType"
        @filter-source="onFilterSource"
        @scroll-to-browser="scrollToBrowser"
      />

      <div :class="$style.browser">
        <section :class="$style.catalogGroup">
          <div :class="$style.groupHeader">
            <h2 :class="$style.groupTitle">实体模型目录</h2>
            <UBadge
              :label="releaseMissing ? '未发布' : '已发布'"
              :color="releaseMissing ? 'neutral' : 'primary'"
              variant="subtle"
              size="sm"
            />
          </div>
          <!-- 目录卡与右侧表格等高：内容绝对定位、在卡内滚动，不撑高这一行 -->
          <UCard variant="outline" :class="$style.catalogCard" :ui="{ body: 'p-2 sm:p-2 absolute inset-0 overflow-y-auto' }">
            <TypeCatalog :catalog="catalog" :selection="selection" @select="selectType" />
          </UCard>
        </section>

        <section ref="browserRef" :class="$style.tableGroup">
          <div :class="$style.tableHeader">
            <div :class="$style.groupHeader">
              <div :class="$style.typeTitle">
                <h2 :class="$style.groupTitle">{{ selectedType ? typeLabel(selectedType) : '实例数据' }}</h2>
                <span v-if="selectedType" :class="$style.code">{{ selectedType.name }}</span>
                <span :class="$style.kindTag" :data-kind="selection?.kind === 'link' ? 'link' : 'object'">
                  {{ selection?.kind === 'link' ? '关系数据集' : '对象数据集' }}
                </span>
                <DatasetPopover v-if="selectedType" :key="selectionKey" :datasets="selectedType.associated_datasets" />
              </div>
              <form :class="$style.search" role="search" @submit.prevent="applySearch">
                <UInput v-model="draftKeyword" icon="i-lucide-search" :placeholder="searchPlaceholder" aria-label="搜索实例" :class="$style.searchInput">
                  <template v-if="draftKeyword" #trailing>
                    <UButton type="button" icon="i-lucide-x" color="neutral" variant="link" size="xs" aria-label="清除搜索" title="清除搜索条件" @click="clearSearch" />
                  </template>
                </UInput>
                <UButton type="submit" label="查询" icon="i-lucide-search" />
              </form>
            </div>
            <div v-if="chips.length" :class="$style.chips">
              <span :class="$style.chipsLabel">当前过滤</span>
              <UButton
                v-for="chip in chips"
                :key="chip.key"
                :label="chip.label"
                trailing-icon="i-lucide-x"
                color="primary"
                variant="soft"
                size="xs"
                :aria-label="`移除过滤 ${chip.label}`"
                @click="removeChip(chip)"
              />
              <UButton label="全部清除" color="neutral" variant="ghost" size="xs" @click="clearFilters" />
            </div>
          </div>

          <UCard variant="outline" :class="$style.tableCard" :ui="{ root: 'flex flex-col', body: 'p-0 sm:p-0 flex flex-1 flex-col' }">
            <SummaryBar v-if="!releaseMissing" :catalog="catalog" :overview="overview" />

            <!-- 历史实例横幅在表格区（照参考）：能归属用警告色，不能归属用信息色 -->
            <UAlert
              v-if="legacyBanner"
              :class="$style.inlineAlert"
              :color="legacyBanner.color"
              variant="subtle"
              icon="i-lucide-circle-alert"
              orientation="horizontal"
              role="status"
              :title="legacyBanner.title"
              :actions="legacyActions"
            >
              <template #description>
                <span :class="$style.legacyText">{{ legacyBanner.description }}</span>
                <span v-if="adoptError" :class="$style.legacyError" role="alert">{{ adoptError }}</span>
              </template>
            </UAlert>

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

            <UEmpty
              v-if="!selection"
              :class="$style.tableEmpty"
              variant="naked"
              icon="i-lucide-boxes"
              :title="catalogEmptyState.title"
              :description="catalogEmptyState.description"
              :actions="catalogEmptyState.actions"
            />
            <div v-else-if="!currentRows && (rowsLoading || !rowsError)" :class="$style.tableSkeleton" aria-busy="true">
              <USkeleton v-for="index in 6" :key="index" :class="$style.rowSkeleton" />
            </div>
            <!-- 照参考只看搜索词：只有过滤时空表仍是「该类型还没有实例数据」，清除也只清搜索词 -->
            <UEmpty
              v-else-if="currentRows && !rows.length"
              :class="$style.tableEmpty"
              variant="naked"
              size="sm"
              :icon="selection?.kind === 'link' ? 'i-lucide-link-2' : 'i-lucide-box'"
              :title="keyword ? '没有匹配的实例数据' : '该类型还没有实例数据'"
              :description="keyword ? '请调整查询条件后重试' : '这里展示数据映射、采集或动作写入后的当前态投影'"
              :actions="keyword
                ? [{ label: '清除查询条件', color: 'primary', onClick: clearSearch }]
                : [{ label: '前往数据映射', color: 'neutral', variant: 'outline', onClick: () => goTab('data-mapping') }]"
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

            <!-- 照参考空表也显示页脚：「暂无记录」和分页；取数时禁用翻页 -->
            <footer :class="$style.footer">
              <span :class="$style.range">
                {{ total ? `显示 ${formatNumber(range.start)}–${formatNumber(range.end)} / ${formatNumber(total)} 条` : '暂无记录' }}
              </span>
              <div :class="$style.pager">
                <span :class="$style.pageSizeLabel">
                  每页
                  <USelect
                    :model-value="pageSize"
                    :items="pageSizeItems"
                    aria-label="每页显示条数"
                    :class="$style.pageSize"
                    @update:model-value="onPageSize"
                  />
                </span>
                <UButton
                  icon="i-lucide-chevron-left"
                  color="neutral"
                  variant="outline"
                  square
                  aria-label="上一页"
                  :disabled="page <= 1 || rowsLoading"
                  @click="goPage(page - 1)"
                />
                <span :class="$style.pageJump">
                  <UInput
                    v-model="pageDraft"
                    inputmode="numeric"
                    aria-label="跳转至指定页"
                    :class="$style.pageInput"
                    :ui="{ base: 'text-center' }"
                    @keydown.enter.prevent="commitPageJump"
                    @blur="commitPageJump"
                  />
                  / {{ formatNumber(pages) }}
                </span>
                <UButton
                  icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="outline"
                  square
                  aria-label="下一页"
                  :disabled="page >= pages || rowsLoading"
                  @click="goPage(page + 1)"
                />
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

      <UModal v-model:open="adoptOpen" title="确认归属历史实例" :description="adoptDescription">
        <template v-if="adoptError" #body>
          <UAlert color="error" variant="subtle" icon="i-lucide-circle-alert" role="alert" :title="adoptError" />
        </template>
        <template #footer>
          <UButton label="取消" color="neutral" variant="outline" :disabled="adopting" @click="adoptOpen = false" />
          <UButton label="确认安全归属" :loading="adopting" :disabled="!canConfirmAdopt" @click="confirmAdopt" />
        </template>
      </UModal>
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
