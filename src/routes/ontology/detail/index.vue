<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useResizeObserver } from '@vueuse/core'
import { useToast } from '@nuxt/ui/composables'
import type { TabsItem } from '@nuxt/ui'
import { ApiError } from '@/http'
import * as ontologyApi from '@/http/ontology/ontologies'
import * as governanceApi from '@/http/ontology/governance'
import type { OntologyDetail } from '@/interfaces/ontology/model'
import VersionsModal from './components/versions-modal/index.vue'
import {
  ONTOLOGY_TABS,
  VIEWPORT_TABS,
  exportFileName,
  headerVersionLabel,
  isOntologyTab,
  takeVersionsLink,
  type OntologyTabKey,
} from './types'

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

/** 路由里的本体 ID 是字符串，接口要 number。 */
const ontologyId = computed(() => Number(route.params.id))
const ontology = ref<OntologyDetail | null>(null)
const loading = ref(false)
const notFound = ref(false)
const loadError = ref<string | null>(null)
const pendingCount = ref(0)
const exporting = ref(false)

const activeTab = computed<OntologyTabKey>(() => (isOntologyTab(route.query.tab) ? route.query.tab : 'overview'))
/** 总览、结构固定视口；其余标签整页滚动、头部吸顶。 */
const viewportMode = computed(() => VIEWPORT_TABS.has(activeTab.value))

// 吸顶时整页滚动的上沿要让出头部高度，否则 scrollIntoView 定位的区块会被头部盖住
const headerRef = ref<HTMLElement | null>(null)
const headerHeight = ref(0)
useResizeObserver(headerRef, () => {
  headerHeight.value = headerRef.value?.offsetHeight ?? 0
})
const pageStyle = computed(() => (viewportMode.value ? undefined : { scrollPaddingTop: `${headerHeight.value}px` }))

// 历史版本弹窗是外壳状态，不进地址：打开时背后的标签保持不动，关掉后还在原标签
const versionsOpen = ref(false)
/** 打开时定位到的版本（从版本演化图跳过来时带上）。 */
const focusVersionId = ref<number | null>(null)

function openVersions(versionId?: number) {
  focusVersionId.value = versionId ?? null
  versionsOpen.value = true
}

// 外部入口（图谱页「返回版本演进」等）带 ?tab=versions 过来：打开弹窗后去掉 tab 和 version，背后按其余参数显示（没有 tab 即总览）
watch(() => route.query, (query) => {
  const link = takeVersionsLink(query)
  if (!link) return
  openVersions(link.focusVersionId ?? undefined)
  void router.replace({ query: link.rest })
}, { immediate: true })

const tabItems = computed<TabsItem[]>(() => ONTOLOGY_TABS.map((tab) => ({ label: tab.label, value: tab.key })))

/** 治理推演的待审批角标：同参考用危险色，标签选中时换成卡片底色。 */
const pendingHint = computed(() => `${pendingCount.value} 条动作待人工审批`)

const versionLabel = computed(() => (ontology.value ? headerVersionLabel(ontology.value) : ''))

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
    link.download = exportFileName(value.name, value.version)
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    // 同参考：等下载开始后再回收地址，立即回收在部分浏览器里会取消下载
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    toast.add({ title: '本体结构 JSON 已下载', color: 'success', icon: 'i-lucide-circle-check' })
  } catch (error) {
    toast.add({
      title: '本体结构导出失败',
      description: error instanceof Error && error.message ? error.message : '导出失败，请稍后重试',
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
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
  const previous = window.history.state?.back
  if (typeof previous === 'string' && previous.includes('/ontology/ontologies')) {
    void router.back()
    return
  }
  void router.push({ name: 'ontology-list' })
}

watch(ontologyId, () => {
  if (route.params.id) void load()
}, { immediate: true })
</script>

<template>
  <main :class="[$style.page, viewportMode ? $style.viewport : $style.flow]" :style="pageStyle">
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
        <div ref="headerRef" :class="$style.headerBar">
          <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
            <div :class="$style.headerInner">
              <div :class="$style.nav">
                <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" :class="$style.back" @click="goToList" />
                <span :class="$style.divider" aria-hidden="true"></span>
                <UTooltip :text="`${ontology.name} · 点击返回本体总览`" :content="{ side: 'bottom', align: 'start' }">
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
                >
                  <template #trailing="{ item }">
                    <UBadge
                      v-if="item.value === 'governance' && pendingCount > 0"
                      :label="String(pendingCount)"
                      color="error"
                      variant="soft"
                      size="sm"
                      :class="[$style.pendingBadge, { [$style.pendingOnActive]: activeTab === 'governance' }]"
                      :title="pendingHint"
                      :aria-label="pendingHint"
                    />
                  </template>
                </UTabs>
              </div>
              <!-- 操作组（偏离参考的纯图标）：外观和左边标签栏同一个胶囊，里面是带文字的普通按钮、没有选中态；
                   版本号与历史版本合成一个按钮 -->
              <div :class="$style.toolbar" role="group" aria-label="本体操作">
                <UButton icon="i-lucide-history" color="neutral" variant="ghost" :class="$style.tool" @click="openVersions()">
                  版本 <span :class="$style.versionNo">{{ versionLabel }}</span>
                </UButton>
                <span :class="$style.toolDivider" aria-hidden="true"></span>
                <UButton icon="i-lucide-network" label="图谱" color="neutral" variant="ghost" :class="$style.tool" @click="openGraph" />
                <UButton icon="i-lucide-workflow" label="映射工作台" color="neutral" variant="ghost" :class="$style.tool" @click="openMapping" />
                <UButton icon="i-lucide-download" label="导出" color="neutral" variant="ghost" :class="$style.tool" :loading="exporting" @click="onExport" />
              </div>
            </div>
          </UCard>
        </div>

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
                @pending-count="(count: number) => (pendingCount = count)"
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
