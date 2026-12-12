<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FlowStrip from '../components/flow-strip/index.vue'
import CuratedView from './components/curated-view/index.vue'
import InsightStrip from './components/insight-strip/index.vue'
import RawView from './components/raw-view/index.vue'
import {
  LAKE_TABS,
  focusDatasetId,
  normalizedTabQuery,
  pipelineQueryValue,
  resolveLakeTab,
  switchTabQuery,
  withPipelineQuery,
  withoutDatasetQuery,
  type LakeTab,
} from './lake-model'

/**
 * 数据资产湖：顶部流程条 + 成品 / 人工标签 + 「总览」开关，下方是 KPI 条和当前标签的内容。
 * 地址参数：?tab=curated|raw（非法值改写为 curated 并删 dataset）、?dataset=id 深链、?pipeline= 成品的流水线筛选（ID 或名称）。
 * 页面不渲染标题，首屏直接是数据流与操作（照参考）。
 */
defineOptions({ name: 'DataStructuredPage' })

const route = useRoute()
const router = useRouter()

/**
 * 本页的地址参数。离开本页时 route 先变、组件后卸载，中间这一拍不能拿别的页面的 ?tab=（如本体详情的 tab=data）
 * 去改写地址或打开弹窗，所以只在本页路由上更新。
 */
const lakeQuery = shallowRef(route.query)
const activeTab = computed<LakeTab>(() => resolveLakeTab(lakeQuery.value))
const focusId = computed(() => focusDatasetId(lakeQuery.value))
const pipelineFilter = computed(() => pipelineQueryValue(lakeQuery.value))
/** 「总览」默认开，只存在组件里，不记忆。 */
const overviewOn = ref(true)
const tabItems = LAKE_TABS.map((tab) => ({ label: tab.label, value: tab.value }))

watch(() => route.query, (query) => {
  if (route.name !== 'data-structured') return
  lakeQuery.value = query
  const next = normalizedTabQuery(query)
  if (next) void router.replace({ query: next })
}, { immediate: true })

function switchTab(value: string | number) {
  const tab: LakeTab = value === 'raw' ? 'raw' : 'curated'
  if (route.name !== 'data-structured' || (tab === activeTab.value && route.query.tab === tab)) return
  void router.replace({ query: switchTabQuery(route.query, tab) })
}

function clearFocus() {
  if (route.name !== 'data-structured' || route.query.dataset === undefined) return
  void router.replace({ query: withoutDatasetQuery(route.query) })
}

function setPipelineFilter(value: string) {
  if (route.name !== 'data-structured' || pipelineQueryValue(route.query) === value) return
  void router.replace({ query: withPipelineQuery(route.query, value) })
}
</script>

<template>
  <main :class="$style.page">
    <section :class="$style.flowCard">
      <FlowStrip current="lake" />
      <div :class="$style.switcher">
        <UTabs
          :model-value="activeTab"
          :items="tabItems"
          :content="false"
          variant="pill"
          color="primary"
          size="sm"
          aria-label="数据集类型"
          :ui="{ root: $style.tabs }"
          @update:model-value="switchTab"
        />
        <span :class="$style.divider" aria-hidden="true" />
        <UTooltip :text="overviewOn ? '隐藏数据总览' : '显示数据总览'">
          <UButton
            label="总览"
            icon="i-lucide-chart-column"
            :color="overviewOn ? 'primary' : 'neutral'"
            :variant="overviewOn ? 'solid' : 'ghost'"
            :aria-pressed="overviewOn"
            @click="overviewOn = !overviewOn"
          />
        </UTooltip>
      </div>
    </section>

    <InsightStrip v-if="overviewOn" />

    <div :class="$style.content">
      <div :key="activeTab" :class="$style.tabPane">
        <CuratedView
          v-if="activeTab === 'curated'"
          :focus-dataset-id="focusId"
          :pipeline-filter="pipelineFilter"
          @focus-closed="clearFocus"
          @update:pipeline-filter="setPipelineFilter"
          @open-raw="switchTab('raw')"
        />
        <RawView v-else :focus-dataset-id="focusId" @focus-closed="clearFocus" />
      </div>
    </div>
  </main>
</template>

<style module src="./index.module.css"></style>
