<script setup lang="ts">
import { computed } from 'vue'
import type { TabsItem } from '@nuxt/ui'
import type { NetworkOntologySection } from '@/interfaces/ontology/model'
import AnalysisSection from '../analysis-section/index.vue'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkOpsPanel' })

const UNPUBLISHED_HINT = '未发布的本体没有运行数据，发布后才能加入网络'

const explorer = useNetworkExplorer()
const { overview, overviewLoading, overviewError, selectableOverview, colors, level, limitPerType, bridgeSameName, queryInput, graph, graphError, analysisError } = explorer

const selectedSet = computed(() => new Set(explorer.orderedSelection.value))
// 分母用全部本体：未发布的那几行也在列表里，只算可选数会让「已选满」看起来像没选满。
const scopeCount = computed(() => `${explorer.orderedSelection.value.length}/${overview.value.length}`)
const graphErrors = computed(() => new Map((graph.value?.errors ?? []).map((item) => [item.ontology_id, item.message])))
const sectionById = computed(() => new Map((graph.value?.ontologies ?? []).map((item) => [item.id, item])))

/** 同参考：「领域 · 类型 N · 实例 N」，有错误时接在后面；数量优先用本次建图返回的。 */
function scopeMeta(item: NetworkOntologySection): string {
  const section = sectionById.value.get(item.id)
  const text = `${item.domain} · 类型 ${section?.type_count ?? item.type_count} · 实例 ${section?.instance_count ?? item.instance_count}`
  const error = item.error || graphErrors.value.get(item.id)
  return error ? `${text} · ${error}` : text
}

const levelItems: TabsItem[] = [
  { label: 'L1', value: 1 },
  { label: 'L2', value: 2 },
]
const limitItems = [5, 10, 20].map((value) => ({ label: String(value), value }))

// 同参考：没有数据时也显示 0。
const stats = computed(() => {
  const value = graph.value
  return [
    { label: '平台本体', value: String(overview.value.length) },
    { label: '本次加载', value: `${value?.ontologies.length ?? 0} 个` },
    { label: '对象类型', value: String(value?.ontologies.reduce((sum, item) => sum + item.type_count, 0) ?? 0) },
    { label: '实例总量', value: String(value?.meta.total_instances ?? 0) },
    { label: '桥接组', value: String(value?.bridges.groups.length ?? 0) },
    { label: '已加载节点', value: String(value?.meta.node_count ?? 0) },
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
    <header :class="$style.opsHeader">
      <h2 id="network-ops-title" :class="$style.opsTitle">操作区</h2>
    </header>

    <!-- 同参考：建图失败和分析错误都放在操作区顶部；分析错误可关闭。 -->
    <div v-if="graphError || analysisError" :class="$style.alerts">
      <UAlert
        v-if="graphError"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="graphError"
        :actions="[{ label: '重试', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: () => void explorer.loadGraph() }]"
        orientation="horizontal"
        role="alert"
      />
      <UAlert
        v-if="analysisError"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="analysisError.message"
        :actions="analysisError.retry ? [{ label: '重试', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: analysisError.retry }] : undefined"
        orientation="horizontal"
        close
        role="alert"
        @update:open="(open: boolean) => { if (!open) explorer.dismissAnalysisError() }"
      />
    </div>

    <section :class="$style.group" aria-labelledby="network-scope-title">
      <header :class="$style.groupHeader">
        <h3 id="network-scope-title" :class="$style.groupTitle">数据范围（{{ scopeCount }}）</h3>
        <div :class="$style.groupActions">
          <UButton color="neutral" variant="link" label="全选" :disabled="!selectableOverview.length" @click="explorer.selectAll" />
          <span :class="$style.divider" aria-hidden="true">|</span>
          <UButton color="neutral" variant="link" label="清空" :disabled="!explorer.orderedSelection.value.length" @click="explorer.clearSelection" />
        </div>
      </header>
      <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <p v-if="overviewLoading && !overview.length" :class="$style.emptyText" role="status">正在加载本体清单…</p>
        <div v-else-if="overviewError && !overview.length" :class="$style.loadError" role="alert">
          <span>{{ overviewError }}</span>
          <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="重试" @click="explorer.loadOverview" />
        </div>
        <p v-else-if="!overview.length" :class="$style.emptyText">平台还没有任何本体。</p>
        <ul v-else :class="$style.rows">
          <template v-for="item in overview" :key="item.id">
            <li v-if="item.published" :class="[$style.row, $style.scopeRow]">
              <UCheckbox
                :model-value="selectedSet.has(item.id)"
                :class="$style.check"
                :ui="{ wrapper: 'min-w-0 flex-1', label: 'block min-w-0' }"
                @update:model-value="(value: boolean | 'indeterminate') => explorer.toggleOntology(item.id, value === true)"
              >
                <template #label>
                  <span :class="$style.scopeName">
                    <span v-if="colors.get(item.id)" :class="$style.dot" :style="{ background: colors.get(item.id) }" aria-hidden="true"></span>
                    <span v-else :class="[$style.dot, $style.dotEmpty]" aria-hidden="true"></span>
                    <span :class="$style.name">{{ item.name }}</span>
                    <UBadge :label="item.version ? `已发布 ${item.version}` : '已发布'" color="primary" variant="soft" size="sm" :class="$style.scopeBadge" />
                  </span>
                  <span :class="[$style.scopeMeta, { [$style.scopeError]: item.error || graphErrors.get(item.id) }]">{{ scopeMeta(item) }}</span>
                </template>
              </UCheckbox>
            </li>
            <UTooltip v-else :text="UNPUBLISHED_HINT">
              <li :class="[$style.row, $style.scopeRow, $style.rowDisabled]" tabindex="0">
                <UCheckbox :model-value="false" disabled :class="$style.check" :ui="{ wrapper: 'min-w-0 flex-1', label: 'block min-w-0' }">
                  <template #label>
                    <span :class="$style.scopeName">
                      <span :class="[$style.dot, $style.dotEmpty]" aria-hidden="true"></span>
                      <span :class="$style.name">{{ item.name }}</span>
                      <UBadge label="未发布" color="neutral" variant="soft" size="sm" :class="$style.scopeBadge" />
                    </span>
                    <span :class="[$style.scopeMeta, { [$style.scopeError]: item.error }]">{{ scopeMeta(item) }}</span>
                  </template>
                </UCheckbox>
                <span class="sr-only">{{ UNPUBLISHED_HINT }}</span>
              </li>
            </UTooltip>
          </template>
        </ul>
      </UCard>
    </section>

    <section :class="$style.group" aria-labelledby="network-display-title">
      <header :class="$style.groupHeader">
        <h3 id="network-display-title" :class="$style.groupTitle">展示</h3>
      </header>
      <UCard variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
        <ul :class="$style.rows">
          <li :class="$style.row">
            <UTabs :model-value="level" :items="levelItems" :content="false" size="xs" aria-label="图谱展开层级" :class="$style.segment" @update:model-value="setLevel" />
            <label :class="$style.limit">
              <span :class="$style.rowLabel">每类限量</span>
              <USelect :model-value="limitPerType" :items="limitItems" size="sm" aria-label="每类限量" :class="$style.limitSelect" @update:model-value="setLimit" />
            </label>
          </li>
          <li :class="$style.row">
            <span :class="$style.rowLabel">同名类型桥接</span>
            <USwitch v-model="bridgeSameName" aria-label="启用同名类型桥接" />
          </li>
          <li :class="$style.row">
            <!-- 同参考：回车提交才查，L1 也能输入。 -->
            <form role="search" :class="$style.search" @submit.prevent="explorer.submitSearch">
              <UInput
                v-model="queryInput"
                :class="$style.search"
                icon="i-lucide-search"
                placeholder="搜索实例、主键或字段值"
                aria-label="搜索实例"
              >
                <template v-if="queryInput" #trailing>
                  <UButton color="neutral" variant="link" icon="i-lucide-x" size="xs" aria-label="清空搜索" @click="explorer.clearSearch" />
                </template>
              </UInput>
            </form>
          </li>
        </ul>
      </UCard>
    </section>

    <AnalysisSection />

    <dl :class="$style.stats" aria-label="统计">
      <div v-for="item in stats" :key="item.label" :class="$style.stat">
        <dt>{{ item.label }}</dt>
        <dd>{{ item.value }}</dd>
      </div>
    </dl>
  </div>
</template>

<style module src="./index.module.css"></style>
