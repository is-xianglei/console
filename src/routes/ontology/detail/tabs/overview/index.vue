<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { ApiError } from '@/http'
import * as overviewApi from '@/http/ontology/overview'
import type { OntologyOverview, OverviewHealthItem } from '@/interfaces/ontology/model'
import type { OntologyTabEmits, OntologyTabProps } from '../../types'
import { formatDateTime } from '@/routes/ontology/datetime'
import { ontologyIcon } from '@/routes/ontology/list/helpers'
import KpiRail from './components/kpi-rail/index.vue'
import RuntimeSummary from './components/runtime-summary/index.vue'
import VersionEvolution from './components/version-evolution/index.vue'
import { pendingHealthItems } from './overview-model'

defineOptions({ name: 'OntologyOverviewTab' })

const props = defineProps<OntologyTabProps>()
const emit = defineEmits<OntologyTabEmits>()

const REFRESH_INTERVAL = 30_000
const MAX_HEALTH_ITEMS = 3

const overview = ref<OntologyOverview | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const unpublished = ref(false)
/** 定时刷新计数：运行汇总的非近 7 天维度跟着重拉。 */
const refreshTick = ref(0)
/** 外壳刷新本体后递增：版本树只在版本真的可能变化时重拉，不跟 30 秒轮询。 */
const versionReloadKey = ref(0)
let requestSeq = 0

async function load(silent = false) {
  const id = props.ontology.id
  const seq = ++requestSeq
  if (!silent) {
    loading.value = true
    loadError.value = null
  }
  try {
    const value = await overviewApi.getOverview(id)
    if (seq !== requestSeq) return
    overview.value = value
    unpublished.value = false
    loadError.value = null
    if (silent) refreshTick.value += 1
  } catch (error) {
    if (seq !== requestSeq) return
    if (error instanceof ApiError && error.code === 'current_release_missing') {
      overview.value = null
      unpublished.value = true
      loadError.value = null
      return
    }
    // 静默刷新失败时保留已有数据，下一轮再取
    if (!silent || !overview.value) loadError.value = error instanceof Error ? error.message : '总览加载失败'
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

void load()

// 外壳用 KeepAlive 缓存标签：定时器只在标签激活期间运行
let timer: ReturnType<typeof setInterval> | null = null
let activatedOnce = false

function stopTimer() {
  if (timer != null) clearInterval(timer)
  timer = null
}

onActivated(() => {
  // 首次激活时 setup 里的加载还在进行；之后每次切回来先补一次，期间别的标签可能改了数据
  if (activatedOnce) void load(true)
  activatedOnce = true
  stopTimer()
  timer = setInterval(() => void load(true), REFRESH_INTERVAL)
})

onDeactivated(stopTimer)
onBeforeUnmount(stopTimer)

// 外壳在发布、建分支、审批后会换一份新的本体对象
watch(() => props.ontology, () => {
  versionReloadKey.value += 1
  void load(true)
})

const health = computed(() => (overview.value ? pendingHealthItems(overview.value.health) : []))
const visibleHealth = computed(() => health.value.slice(0, MAX_HEALTH_ITEMS))
const hiddenHealthCount = computed(() => Math.max(0, health.value.length - MAX_HEALTH_ITEMS))

function healthIcon(item: OverviewHealthItem): string {
  return item.level === 'action' ? 'i-lucide-zap' : 'i-lucide-triangle-alert'
}
</script>

<template>
  <div :class="$style.overview">
    <div v-if="loading && !overview && !unpublished" :class="$style.grid" aria-busy="true">
      <USkeleton :class="[$style.profile, $style.skeletonProfile]" />
      <USkeleton :class="[$style.kpi, $style.skeletonKpi]" />
      <USkeleton :class="[$style.runtime, $style.skeletonRuntime]" />
    </div>

    <UEmpty
      v-else-if="unpublished"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-git-branch"
      title="当前本体还没有发布版本"
    >
      <template #actions>
        <UButton icon="i-lucide-history" label="查看历史版本" color="neutral" variant="outline" @click="emit('openVersions')" />
      </template>
    </UEmpty>

    <UEmpty
      v-else-if="loadError && !overview"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-cloud-off"
      title="总览加载失败"
      :description="loadError"
    >
      <template #actions>
        <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load()" />
      </template>
    </UEmpty>

    <template v-else-if="overview">
      <UCard v-if="visibleHealth.length" variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <ul :class="$style.health" aria-label="待处理事项">
          <li v-for="item in visibleHealth" :key="`${item.level}:${item.message}`" :data-level="item.level">
            <UTooltip :text="item.hint" :disabled="!item.hint" :content="{ side: 'bottom', align: 'start' }">
              <RouterLink v-if="item.target" :to="{ query: { tab: item.target } }" replace :class="$style.healthRow">
                <UIcon :name="healthIcon(item)" :class="$style.healthIcon" />
                <span :class="$style.healthMessage">{{ item.message }}</span>
                <span :class="$style.healthGo">去处理<UIcon name="i-lucide-arrow-right" /></span>
              </RouterLink>
              <div v-else :class="$style.healthRow">
                <UIcon :name="healthIcon(item)" :class="$style.healthIcon" />
                <span :class="$style.healthMessage">{{ item.message }}</span>
              </div>
            </UTooltip>
          </li>
          <li v-if="hiddenHealthCount" :class="$style.healthMore">还有 {{ hiddenHealthCount }} 条</li>
        </ul>
      </UCard>

      <div :class="$style.grid">
        <UCard variant="outline" :class="$style.profile" :ui="{ root: 'flex flex-col', body: 'flex min-h-0 flex-1 flex-col gap-4' }">
          <h2 :class="$style.panelTitle">本体概况</h2>
          <div :class="$style.identity">
            <span :class="$style.mark" aria-hidden="true"><UIcon :name="ontologyIcon(ontology.icon)" /></span>
            <div :class="$style.identityText">
              <p :class="$style.name" :title="ontology.name">{{ ontology.name }}</p>
              <UBadge :label="ontology.domain || '未分类'" color="primary" variant="subtle" size="md" />
            </div>
          </div>
          <p :class="[$style.description, { [$style.placeholder]: !ontology.description }]" :title="ontology.description || undefined">
            {{ ontology.description || '暂无描述' }}
          </p>
          <dl :class="$style.meta">
            <div><dt>当前发布</dt><dd>{{ overview.release.version }}</dd></div>
            <div><dt>更新时间</dt><dd>{{ formatDateTime(ontology.updated_at) }}</dd></div>
          </dl>
          <VersionEvolution :ontology-id="ontology.id" :reload-key="versionReloadKey" @open="(id: string) => emit('openVersions', id)" />
        </UCard>

        <KpiRail :overview="overview" :class="$style.kpi" />
        <RuntimeSummary
          :class="$style.runtime"
          :ontology-id="ontology.id"
          :daily7d="overview.runtime.daily7d"
          :refresh-tick="refreshTick"
        />
      </div>
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
