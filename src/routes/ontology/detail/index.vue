<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import type { TabsItem } from '@nuxt/ui'
import { ApiError } from '@/http'
import * as ontologyApi from '@/http/ontology/ontologies'
import * as governanceApi from '@/http/ontology/governance'
import type { OntologyDetail } from '@/interfaces/ontology/model'
import VersionsModal from './components/versions-modal/index.vue'
import { FILL_TABS, ONTOLOGY_TABS, isOntologyTab, type OntologyTabKey } from './types'

defineOptions({ name: 'OntologyDetailPage' })

// 标签按需加载：图表与画布依赖较重，只在切到对应标签时才拉代码
const TAB_COMPONENTS = {
  overview: defineAsyncComponent(() => import('./tabs/overview/index.vue')),
  design: defineAsyncComponent(() => import('./tabs/design/index.vue')),
  'data-mapping': defineAsyncComponent(() => import('./tabs/data-mapping/index.vue')),
  data: defineAsyncComponent(() => import('./tabs/data/index.vue')),
  governance: defineAsyncComponent(() => import('./tabs/governance/index.vue')),
} as const

const route = useRoute()
const router = useRouter()
const toast = useToast()

const ontologyId = computed(() => String(route.params.id ?? ''))
const ontology = ref<OntologyDetail | null>(null)
const loading = ref(false)
const notFound = ref(false)
const loadError = ref<string | null>(null)
const pendingCount = ref(0)
const exporting = ref(false)

const activeTab = computed<OntologyTabKey>(() => (isOntologyTab(route.query.tab) ? route.query.tab : 'overview'))
const versionsOpen = computed({
  get: () => route.query.tab === 'versions',
  set: (open: boolean) => {
    if (open) {
      openVersions()
      return
    }
    const rest = { ...route.query }
    delete rest.tab
    delete rest.version
    void router.replace({ query: rest })
  },
})
/** 从版本演化图跳过来时带上版本 id，弹窗打开后定位到那一行。 */
const focusVersionId = computed(() => (typeof route.query.version === 'string' ? route.query.version : null))

function openVersions(versionId?: string) {
  const query: Record<string, string> = { tab: 'versions' }
  if (versionId) query.version = versionId
  void router.replace({ query })
}

// ?tab=versions 时背后仍显示总览，弹窗盖在上面
const tabItems = computed<TabsItem[]>(() => ONTOLOGY_TABS.map((tab) => ({
  label: tab.label,
  value: tab.key,
  badge: tab.key === 'governance' && pendingCount.value > 0
    ? { label: String(pendingCount.value), color: 'warning' as const, variant: 'subtle' as const }
    : undefined,
})))

const versionLabel = computed(() => {
  const value = ontology.value
  if (!value) return ''
  return value.current_release_version ?? '未发布'
})

/** 切标签只保留 tab 本身：type、element 等是各标签私有的参数，换标签后不再有意义。 */
function selectTab(value: string | number) {
  const key = String(value) as OntologyTabKey
  void router.replace({ query: key === 'overview' ? {} : { tab: key } })
}

async function loadPendingCount() {
  const value = ontology.value
  if (!value?.current_release_id) {
    pendingCount.value = 0
    return
  }
  try {
    pendingCount.value = (await governanceApi.listPendingActions(value.id, value.current_release_id)).length
  } catch {
    // 角标只是提示，失败时不打扰页面
    pendingCount.value = 0
  }
}

async function load() {
  const id = ontologyId.value
  loading.value = true
  loadError.value = null
  notFound.value = false
  try {
    const detail = await ontologyApi.get(id)
    if (id !== ontologyId.value) return
    ontology.value = detail
    void loadPendingCount()
  } catch (error) {
    if (id !== ontologyId.value) return
    ontology.value = null
    if (error instanceof ApiError && error.status === 404) notFound.value = true
    else loadError.value = error instanceof Error ? error.message : '本体加载失败'
  } finally {
    if (id === ontologyId.value) loading.value = false
  }
}

/** 标签内的写操作（审批、发布等）可能改了版本和待审批数，静默刷新，不清空页面。 */
async function refresh() {
  try {
    ontology.value = await ontologyApi.get(ontologyId.value)
  } catch {
    // 保留现有数据，下次进入页面再取
  }
  void loadPendingCount()
}

async function onExport() {
  const value = ontology.value
  if (!value || exporting.value) return
  exporting.value = true
  try {
    const pkg = await ontologyApi.exportOntology(value.id)
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${value.name}_${value.current_release_version ?? value.version}.json`
    link.click()
    URL.revokeObjectURL(url)
  } catch (error) {
    toast.add({ title: '导出失败', description: error instanceof Error ? error.message : undefined, color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    exporting.value = false
  }
}

function openGraph() {
  void router.push({ name: 'ontology-graph', params: { id: ontologyId.value } })
}

function openMapping() {
  void router.push({ name: 'ontology-mapping', params: { id: ontologyId.value } })
}

function goToList() {
  void router.push({ name: 'ontology-list' })
}

const HEADER_ACTIONS = [
  { key: 'graph', icon: 'i-lucide-waypoints', label: '查看当前发布图谱' },
  { key: 'mapping', icon: 'i-lucide-cable', label: '打开数据映射工作台' },
  { key: 'versions', icon: 'i-lucide-history', label: '查看历史版本' },
] as const

function onHeaderAction(key: (typeof HEADER_ACTIONS)[number]['key']) {
  if (key === 'graph') openGraph()
  else if (key === 'mapping') openMapping()
  else openVersions()
}

watch(ontologyId, (id) => {
  if (id) void load()
}, { immediate: true })
</script>

<template>
  <main :class="[$style.page, { [$style.fill]: FILL_TABS.has(activeTab) }]">
    <div :class="$style.inner">
      <div v-if="loading && !ontology" :class="$style.skeletons" aria-busy="true">
        <USkeleton :class="$style.skeletonTitle" />
        <USkeleton :class="$style.skeletonBody" />
      </div>

      <UEmpty v-else-if="notFound" :class="$style.empty" variant="naked" icon="i-lucide-network" title="本体不存在">
        <template #actions>
          <UButton icon="i-lucide-arrow-left" label="返回本体管理" color="neutral" variant="outline" @click="goToList" />
        </template>
      </UEmpty>

      <UEmpty v-else-if="loadError" :class="$style.empty" variant="naked" icon="i-lucide-cloud-off" title="本体加载失败" :description="loadError">
        <template #actions>
          <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load" />
        </template>
      </UEmpty>

      <template v-else-if="ontology">
        <UCard variant="outline" :class="$style.header" :ui="{ body: 'p-0 sm:p-0' }">
          <div :class="$style.headerInner">
            <div :class="$style.nav">
              <UTooltip text="回到本体总览" :content="{ side: 'bottom', align: 'start' }">
                <button type="button" :class="$style.name" @click="selectTab('overview')">{{ ontology.name }}</button>
              </UTooltip>
              <span :class="$style.divider" aria-hidden="true"></span>
              <UTabs
                :model-value="activeTab"
                :items="tabItems"
                :content="false"
                variant="pill"
                color="primary"
                :class="$style.tabs"
                :ui="{ list: 'w-auto bg-default ring ring-default', trigger: 'grow-0 px-4' }"
                aria-label="本体详情"
                @update:model-value="selectTab"
              />
            </div>
            <div :class="$style.actions">
              <UTooltip text="当前发布版本" :content="{ side: 'bottom' }">
                <span :class="[$style.version, { [$style.unreleased]: !ontology.current_release_version }]">{{ versionLabel }}</span>
              </UTooltip>
              <UTooltip v-for="action in HEADER_ACTIONS" :key="action.key" :text="action.label" :content="{ side: 'bottom' }">
                <UButton :icon="action.icon" color="primary" size="lg" square :aria-label="action.label" @click="onHeaderAction(action.key)" />
              </UTooltip>
              <UTooltip :text="exporting ? '正在导出本体结构' : '导出本体结构'" :content="{ side: 'bottom' }">
                <UButton icon="i-lucide-download" color="primary" size="lg" square :loading="exporting" aria-label="导出本体结构" @click="onExport" />
              </UTooltip>
            </div>
          </div>
        </UCard>

        <section :class="$style.content">
          <!-- 标签是异步组件：内容区自己接住 Suspense，否则第一次切到某标签时
               会冒泡到 Loader 的 Suspense，把标题和标签栏一起换成整页加载态。 -->
          <Suspense>
            <KeepAlive>
              <component
                :is="TAB_COMPONENTS[activeTab]"
                :key="`${ontology.id}:${activeTab}`"
                :ontology="ontology"
                @open-versions="openVersions"
                @refresh="refresh"
              />
            </KeepAlive>
            <template #fallback>
              <USkeleton :class="$style.tabSkeleton" />
            </template>
          </Suspense>
        </section>

        <VersionsModal v-model:open="versionsOpen" :ontology-id="ontology.id" :focus-version-id="focusVersionId" @changed="refresh" />
      </template>
    </div>
  </main>
</template>

<style module src="./index.module.css"></style>
