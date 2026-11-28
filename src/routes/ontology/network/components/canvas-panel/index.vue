<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useChartTheme } from '@/components'
import NetworkCanvas from '../network-canvas/index.vue'
import NodeInspector from '../node-inspector/index.vue'
import { VIOLET_SLOT } from '../../network-graph-option'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkCanvasPanel' })

const ZOOM_STEP = 1.2

const explorer = useNetworkExplorer()
const { graph, graphLoading, graphError, displayGraph, highlight, selectedNodeId, legend, colors } = explorer
const theme = useChartTheme()
const canvasRef = ref<InstanceType<typeof NetworkCanvas> | null>(null)

// 画布组件重建时换新的控制对象；卸载时置空，工具条按钮随之失效。
watch(canvasRef, (canvas) => { explorer.canvas.value = canvas }, { immediate: true })

const hasSelection = computed(() => explorer.orderedSelection.value.length > 0)
const sections = computed(() => graph.value?.ontologies ?? [])
const meta = computed(() => {
  const value = graph.value
  if (!value || !hasSelection.value) return ''
  const parts = [`${value.ontologies.length} 本体`, `${value.meta.nodeCount} 节点 / ${value.meta.edgeCount} 边`]
  if (value.bridges.enabled) parts.push(`${value.bridges.groups.length} 桥接组`)
  return parts.join(' · ')
})
const truncatedText = computed(() => {
  const value = graph.value
  if (!value?.meta.truncated) return ''
  return `已按预算截断：节点 ${value.meta.nodeCount}/${value.meta.nodeBudget} · 边 ${value.meta.edgeCount}/${value.meta.edgeBudget}`
})
const showBridgeLegend = computed(() => displayGraph.value.edges.some((edge) => edge.kind === 'bridge'))
const bridgeColor = computed(() => theme.value.color(VIOLET_SLOT))

const firstLoad = computed(() => graphLoading.value && !graph.value)
const showError = computed(() => Boolean(graphError.value) && hasSelection.value)
const showEmptySelection = computed(() => !hasSelection.value && !explorer.overviewLoading.value)
const showEmptyGraph = computed(() => hasSelection.value && !graphLoading.value && !graphError.value && graph.value !== null && displayGraph.value.nodes.length === 0)
const showCanvas = computed(() => hasSelection.value && displayGraph.value.nodes.length > 0 && !showError.value)

function onSelect(nodeId: string) {
  selectedNodeId.value = nodeId
}

function onClear() {
  selectedNodeId.value = undefined
}
</script>

<template>
  <section :class="$style.panel" aria-labelledby="ontology-network-title">
    <header :class="$style.header">
      <h1 id="ontology-network-title" :class="$style.title">本体网络</h1>
      <span v-if="meta" :class="$style.meta">{{ meta }}</span>
      <div :class="$style.toolbar">
        <UTooltip text="刷新">
          <UButton color="neutral" variant="ghost" icon="i-lucide-refresh-cw" square aria-label="刷新" :loading="graphLoading || explorer.overviewLoading.value" @click="explorer.refresh" />
        </UTooltip>
        <UTooltip text="放大">
          <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-in" square aria-label="放大" :disabled="!showCanvas" @click="explorer.canvas.value?.zoomBy(ZOOM_STEP)" />
        </UTooltip>
        <UTooltip text="缩小">
          <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-out" square aria-label="缩小" :disabled="!showCanvas" @click="explorer.canvas.value?.zoomBy(1 / ZOOM_STEP)" />
        </UTooltip>
        <UTooltip text="适应画布">
          <UButton color="neutral" variant="ghost" icon="i-lucide-maximize" square aria-label="适应画布" :disabled="!showCanvas" @click="explorer.canvas.value?.fit()" />
        </UTooltip>
        <UTooltip text="聚焦当前节点">
          <UButton color="neutral" variant="ghost" icon="i-lucide-locate-fixed" square aria-label="聚焦当前节点" :disabled="!showCanvas || !selectedNodeId" @click="explorer.focusNode(selectedNodeId)" />
        </UTooltip>
      </div>
    </header>

    <UCard variant="outline" :class="$style.card" :ui="{ root: 'flex flex-col overflow-hidden', body: 'relative flex flex-1 min-h-0 flex-col p-0 sm:p-0' }">
      <UAlert
        v-if="truncatedText && showCanvas"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="truncatedText"
        :ui="{ root: 'rounded-none py-2' }"
      />
      <div :class="$style.stage">
        <NetworkCanvas
          v-if="showCanvas"
          ref="canvasRef"
          :nodes="displayGraph.nodes"
          :edges="displayGraph.edges"
          :sections="sections"
          :colors="colors"
          :highlight="highlight"
          :selected-node-id="selectedNodeId"
          @select="onSelect"
          @clear="onClear"
        />

        <div v-if="firstLoad" :class="$style.overlay" role="status" aria-label="本体网络加载中">
          <UIcon name="i-lucide-loader-circle" :class="[$style.spinner, 'animate-spin']" />
        </div>

        <div v-else-if="showError" :class="$style.overlay" role="alert">
          <UEmpty variant="naked" icon="i-lucide-circle-alert" :title="graphError ?? ''">
            <template #actions>
              <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="重试" @click="explorer.loadGraph" />
            </template>
          </UEmpty>
        </div>

        <div v-else-if="showEmptySelection" :class="$style.overlay">
          <UEmpty variant="naked" icon="i-lucide-waypoints" title="选择本体后显示网络" />
        </div>

        <div v-else-if="showEmptyGraph" :class="$style.overlay">
          <UEmpty variant="naked" icon="i-lucide-search-x" title="没有可展示的节点" />
        </div>

        <ul v-if="showCanvas && legend.length" :class="$style.legend" aria-label="图例">
          <li v-for="item in legend" :key="item.id" :class="$style.legendItem">
            <span :class="$style.legendDot" :style="{ background: item.color }" aria-hidden="true"></span>
            <span :class="$style.legendText">{{ item.label }}</span>
          </li>
          <li v-if="showBridgeLegend" :class="$style.legendItem">
            <span :class="$style.legendLine" :style="{ borderTopColor: bridgeColor }" aria-hidden="true"></span>
            <span :class="$style.legendText">同名桥接</span>
          </li>
        </ul>

        <NodeInspector v-if="showCanvas" />
      </div>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
