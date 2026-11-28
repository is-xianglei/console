<script setup lang="ts">
import { computed } from 'vue'
import type { TabsItem } from '@nuxt/ui'
import AnalysisSection from '../analysis-section/index.vue'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkOpsPanel' })

const UNPUBLISHED_HINT = '未发布的本体没有运行数据，发布后才能加入网络'

const explorer = useNetworkExplorer()
const { overview, overviewLoading, overviewError, selectableOverview, colors, level, limitPerType, bridgeSameName, query, graph } = explorer

const selectedSet = computed(() => new Set(explorer.orderedSelection.value))
// 分母用全部本体：未发布的那几行也在列表里，只算可选数会让「已选满」看起来像没选满。
const scopeCount = computed(() => `${explorer.orderedSelection.value.length}/${overview.value.length}`)
const graphErrors = computed(() => new Map((graph.value?.errors ?? []).map((item) => [item.ontologyId, item.message])))

const levelItems: TabsItem[] = [
  { label: 'L1', value: 1 },
  { label: 'L2', value: 2 },
]
const limitItems: TabsItem[] = [5, 10, 20].map((value) => ({ label: String(value), value }))

const stats = computed(() => {
  const value = graph.value
  const show = (count: number | undefined) => (value && explorer.orderedSelection.value.length ? String(count ?? 0) : '—')
  return [
    { label: '本体', value: show(value?.ontologies.length) },
    { label: '节点', value: show(value?.meta.nodeCount) },
    { label: '边', value: show(value?.meta.edgeCount) },
    { label: '桥接组', value: show(value?.bridges.groups.length) },
    { label: '对象类型', value: show(value?.ontologies.reduce((sum, item) => sum + item.typeCount, 0)) },
    { label: '实例', value: show(value?.meta.totalInstances) },
  ]
})

function setLevel(value: string | number) {
  level.value = Number(value) === 2 ? 2 : 1
}

function setLimit(value: string | number) {
  const next = Number(value)
  if (next === 5 || next === 10 || next === 20) limitPerType.value = next
}
</script>

<template>
  <div :class="$style.panel">
    <section :class="$style.group" aria-labelledby="network-scope-title">
      <header :class="$style.groupHeader">
        <h2 id="network-scope-title" :class="$style.groupTitle">数据范围<span :class="$style.count">{{ scopeCount }}</span></h2>
        <div :class="$style.groupActions">
          <UButton color="neutral" variant="link" label="全选" :disabled="!selectableOverview.length" @click="explorer.selectAll" />
          <span :class="$style.divider" aria-hidden="true">|</span>
          <UButton color="neutral" variant="link" label="清空" :disabled="!explorer.orderedSelection.value.length" @click="explorer.clearSelection" />
        </div>
      </header>
      <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <div v-if="overviewLoading && !overview.length" :class="$style.skeletons" aria-busy="true">
          <USkeleton v-for="n in 3" :key="n" :class="$style.skeleton" />
        </div>
        <div v-else-if="overviewError && !overview.length" :class="$style.loadError" role="alert">
          <span>{{ overviewError }}</span>
          <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="重试" @click="explorer.loadOverview" />
        </div>
        <p v-else-if="!overview.length" :class="$style.emptyText">还没有本体</p>
        <ul v-else :class="$style.rows">
          <template v-for="item in overview" :key="item.id">
            <li v-if="item.published" :class="$style.row">
              <UCheckbox
                :model-value="selectedSet.has(item.id)"
                :class="$style.check"
                :ui="{ wrapper: 'min-w-0', label: 'flex items-center gap-1.5 min-w-0' }"
                @update:model-value="(value: boolean | 'indeterminate') => explorer.toggleOntology(item.id, value === true)"
              >
                <template #label>
                  <span :class="$style.dot" :style="{ background: colors.get(item.id) ?? explorer.otherColor.value }" aria-hidden="true"></span>
                  <span :class="$style.name">{{ item.name }}</span>
                </template>
              </UCheckbox>
              <UTooltip v-if="item.error || graphErrors.get(item.id)" :text="item.error || graphErrors.get(item.id)">
                <UIcon name="i-lucide-circle-alert" :class="$style.errorIcon" tabindex="0" :aria-label="item.error || graphErrors.get(item.id)" />
              </UTooltip>
              <span :class="$style.version">{{ item.version }}</span>
            </li>
            <UTooltip v-else :text="UNPUBLISHED_HINT">
              <li :class="[$style.row, $style.rowDisabled]" tabindex="0">
                <UCheckbox :model-value="false" disabled :class="$style.check" :ui="{ wrapper: 'min-w-0', label: 'flex items-center gap-1.5 min-w-0' }">
                  <template #label>
                    <span :class="[$style.dot, $style.dotEmpty]" aria-hidden="true"></span>
                    <span :class="$style.name">{{ item.name }}</span>
                  </template>
                </UCheckbox>
                <span :class="$style.version">未发布</span>
                <span class="sr-only">{{ UNPUBLISHED_HINT }}</span>
              </li>
            </UTooltip>
          </template>
        </ul>
      </UCard>
    </section>

    <section :class="$style.group" aria-labelledby="network-display-title">
      <header :class="$style.groupHeader">
        <h2 id="network-display-title" :class="$style.groupTitle">展示</h2>
      </header>
      <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <ul :class="$style.rows">
          <li :class="$style.row">
            <span :class="$style.rowLabel">层级</span>
            <UTabs :model-value="level" :items="levelItems" :content="false" size="xs" aria-label="层级" :class="$style.segment" @update:model-value="setLevel" />
          </li>
          <li :class="$style.row">
            <span :class="[$style.rowLabel, level === 1 && $style.muted]">每类实例</span>
            <UTabs :model-value="limitPerType" :items="limitItems" :content="false" size="xs" aria-label="每类实例数" :class="$style.segment" @update:model-value="setLimit" />
          </li>
          <li :class="$style.row">
            <span :class="$style.rowLabel">同名桥接</span>
            <USwitch v-model="bridgeSameName" aria-label="同名桥接" />
          </li>
          <li :class="$style.row">
            <UInput
              v-model="query"
              :class="$style.search"
              icon="i-lucide-search"
              placeholder="搜索实例"
              :disabled="level === 1"
              aria-label="搜索实例"
            >
              <template v-if="query && level === 2" #trailing>
                <UButton color="neutral" variant="link" icon="i-lucide-x" size="xs" aria-label="清空搜索" @click="query = ''" />
              </template>
            </UInput>
          </li>
        </ul>
      </UCard>
    </section>

    <AnalysisSection />

    <section :class="$style.group" aria-labelledby="network-stats-title">
      <header :class="$style.groupHeader">
        <h2 id="network-stats-title" :class="$style.groupTitle">统计</h2>
      </header>
      <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <dl :class="$style.stats">
          <div v-for="item in stats" :key="item.label" :class="$style.stat">
            <dt>{{ item.label }}</dt>
            <dd>{{ item.value }}</dd>
          </div>
        </dl>
      </UCard>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
