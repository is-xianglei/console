<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import * as overviewApi from '@/http/ontology/overview'
import type { OntologyOverview, OverviewHealthItem } from '@/interfaces/ontology/model'
import type { OntologyTabEmits, OntologyTabProps } from '../../types'
import { emptyOverview, isReleaseMissing } from '../../empty-release'
import { formatDateTime } from '@/routes/ontology/datetime'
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
const loadError = ref(false)
/** 还没有发布版本：按空的发布版本展示，各区块显示自己的空态。 */
const unpublished = ref(false)
/** 定时刷新计数：运行汇总的非近 7 天维度跟着重拉。 */
const refreshTick = ref(0)
/** 外壳刷新本体后递增：版本树只在版本真的可能变化时重拉，不跟 30 秒轮询。 */
const versionReloadKey = ref(0)
let requestSeq = 0

function showUnpublished() {
  overview.value = emptyOverview()
  unpublished.value = true
  loadError.value = false
}

async function load(silent = false) {
  const id = props.ontology.id
  const seq = ++requestSeq
  if (props.ontology.current_release_id == null) {
    showUnpublished()
    loading.value = false
    return
  }
  if (!silent) {
    loading.value = true
    loadError.value = false
  }
  try {
    const value = await overviewApi.getOverview(id)
    if (seq !== requestSeq) return
    overview.value = value
    unpublished.value = false
    loadError.value = false
    if (silent) refreshTick.value += 1
  } catch (error) {
    if (seq !== requestSeq) return
    if (isReleaseMissing(error)) {
      showUnpublished()
      return
    }
    // 静默刷新失败时保留已有数据，下一轮再取
    if (!silent || !overview.value) loadError.value = true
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
  return item.level === 'action' ? 'i-lucide-zap' : 'i-lucide-circle-alert'
}
</script>

<template>
  <div :class="$style.overview">
    <div v-if="loading && !overview" :class="$style.grid" aria-busy="true">
      <USkeleton :class="[$style.profile, $style.skeletonProfile]" />
      <USkeleton :class="[$style.kpi, $style.skeletonKpi]" />
      <USkeleton :class="[$style.runtime, $style.skeletonRuntime]" />
    </div>

    <UEmpty
      v-else-if="loadError && !overview"
      :class="$style.empty"
      variant="naked"
      icon="i-lucide-circle-alert"
      title="当前发布投影读取失败，请稍后重试。"
      role="alert"
    >
      <template #actions>
        <UButton icon="i-lucide-refresh-cw" label="重新加载" color="neutral" variant="outline" @click="load()" />
      </template>
    </UEmpty>

    <template v-else-if="overview">
      <!-- 待处理事项：同参考一条一块横排，warn 琥珀、action 红色，点了去对应标签 -->
      <section v-if="visibleHealth.length" :class="$style.health" aria-label="待处理事项">
        <UTooltip
          v-for="item in visibleHealth"
          :key="`${item.level}:${item.message}`"
          :text="item.hint || item.message"
          :content="{ side: 'bottom', align: 'start' }"
        >
          <RouterLink v-if="item.target" :to="{ query: { tab: item.target } }" replace :class="$style.healthItem" :data-level="item.level">
            <UIcon :name="healthIcon(item)" :class="$style.healthIcon" />
            <span :class="$style.healthMessage">{{ item.message }}</span>
            <span v-if="item.hint" :class="$style.healthHint">{{ item.hint }}</span>
            <UIcon name="i-lucide-chevron-right" :class="$style.healthGo" aria-hidden="true" />
          </RouterLink>
          <div v-else :class="$style.healthItem" :data-level="item.level">
            <UIcon :name="healthIcon(item)" :class="$style.healthIcon" />
            <span :class="$style.healthMessage">{{ item.message }}</span>
            <span v-if="item.hint" :class="$style.healthHint">{{ item.hint }}</span>
          </div>
        </UTooltip>
        <span v-if="hiddenHealthCount" :class="$style.healthMore">还有 {{ hiddenHealthCount }} 条待处理</span>
      </section>

      <div :class="$style.grid">
        <UCard variant="outline" :class="$style.profile" :ui="{ root: 'flex flex-col', body: `flex min-h-0 flex-1 flex-col ${$style.profileBody}` }">
          <h2 :class="$style.panelTitle">本体概况</h2>
          <div :class="$style.identity">
            <!-- 同参考：概况头像固定是本体网络图形，不跟本体自己的图标 -->
            <span :class="$style.mark" aria-hidden="true"><UIcon name="i-lucide-network" /></span>
            <div :class="$style.identityText">
              <p :class="$style.name" :title="ontology.name">{{ ontology.name }}</p>
              <UBadge :label="ontology.domain || '未分类'" color="primary" variant="subtle" size="md" />
            </div>
          </div>
          <p :class="[$style.description, { [$style.placeholder]: !ontology.description }]" :title="ontology.description || undefined">
            {{ ontology.description || '暂无本体描述。可在本体管理中补充业务范围与使用说明。' }}
          </p>
          <dl :class="$style.meta">
            <div><dt>当前发布</dt><dd>{{ unpublished ? '未发布' : overview.release.version }}</dd></div>
            <div><dt>更新时间</dt><dd>{{ formatDateTime(ontology.updated_at) }}</dd></div>
          </dl>
          <VersionEvolution :ontology-id="ontology.id" :reload-key="versionReloadKey" @open="(id: number) => emit('openVersions', id)" />
        </UCard>

        <KpiRail :overview="overview" :class="$style.kpi" />
        <RuntimeSummary
          :class="$style.runtime"
          :ontology-id="ontology.id"
          :released="!unpublished"
          :daily7d="overview.runtime.daily_7d"
          :refresh-tick="refreshTick"
        />
      </div>
    </template>
  </div>
</template>

<style module src="./index.module.css"></style>
