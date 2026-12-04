<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useChartTheme } from '@/components'
import AnalysisSummary from '../analysis-summary/index.vue'
import NetworkCanvas from '../network-canvas/index.vue'
import NodeInspector from '../node-inspector/index.vue'
import { VIOLET_SLOT } from '../../network-graph-option'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkCanvasPanel' })

/** 工具条缩放步长（同参考）。 */
const ZOOM_STEP = 1.18

const explorer = useNetworkExplorer()
const { graph, graphLoading, displayGraph, highlight, selectedNodeId, legend, colors } = explorer
const theme = useChartTheme()
const canvasRef = ref<InstanceType<typeof NetworkCanvas> | null>(null)

// 画布组件重建时换新的控制对象；卸载时置空，工具条按钮随之失效。
watch(canvasRef, (canvas) => { explorer.canvas.value = canvas }, { immediate: true })

const hasSelection = computed(() => explorer.orderedSelection.value.length > 0)
const sections = computed(() => graph.value?.ontologies ?? [])
// 同参考：没有数据时也显示数字（0）；开了桥接且确有桥接组才带上桥接数。
const meta = computed(() => {
  const value = graph.value
  const bridges = value?.bridges.enabled ? value.bridges.groups.length : 0
  const text = `跨本体全局图 · ${value?.ontologies.length ?? 0} 个本体 · ${value?.meta.node_count ?? 0} 节点 / ${value?.meta.edge_count ?? 0} 边`
  return bridges > 0 ? `${text} · ${bridges} 组同名桥接` : text
})
const truncatedText = computed(() => {
  const value = graph.value
  if (!value?.meta.truncated) return ''
  return `已按预算截断（节点 ${value.meta.node_count}/${value.meta.node_budget} · 边 ${value.meta.edge_count}/${value.meta.edge_budget}）`
})
// 同参考：开了桥接就显示桥接图例，不看图里有没有桥接边。
const showBridgeLegend = computed(() => Boolean(graph.value?.bridges.enabled))
const bridgeColor = computed(() => theme.value.color(VIOLET_SLOT))

// 同参考：每次请求清单或图都盖上整块遮罩。
const loading = computed(() => graphLoading.value || explorer.overviewLoading.value)
const showCanvas = computed(() => displayGraph.value.nodes.length > 0)
const showEmptySelection = computed(() => !hasSelection.value && !loading.value)
const showEmptyGraph = computed(() => hasSelection.value && !loading.value && !showCanvas.value)

function onSelect(nodeId: string) {
  selectedNodeId.value = nodeId
}

function onClear() {
  selectedNodeId.value = undefined
}
</script>

<template>
  <UCard
    variant="outline"
    :class="$style.panel"
    :ui="{ root: 'flex flex-col overflow-hidden', header: 'p-0 sm:px-0', body: 'relative flex flex-1 min-h-0 flex-col p-0 sm:p-0' }"
    aria-labelledby="ontology-network-title"
  >
    <template #header>
      <div :class="$style.header">
        <span :class="$style.badge" aria-hidden="true"><UIcon name="i-lucide-share-2" /></span>
        <div :class="$style.heading">
          <h1 id="ontology-network-title" :class="$style.title">本体网络</h1>
          <p :class="$style.meta">{{ meta }}</p>
        </div>
        <div :class="$style.toolbar">
          <UTooltip text="刷新本体清单">
            <UButton color="neutral" variant="ghost" icon="i-lucide-refresh-cw" square aria-label="刷新本体清单" :loading="loading" @click="explorer.refresh" />
          </UTooltip>
          <UTooltip text="放大画布">
            <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-in" square aria-label="放大画布" :disabled="!showCanvas" @click="explorer.canvas.value?.zoomBy(ZOOM_STEP)" />
          </UTooltip>
          <UTooltip text="缩小画布">
            <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-out" square aria-label="缩小画布" :disabled="!showCanvas" @click="explorer.canvas.value?.zoomBy(1 / ZOOM_STEP)" />
          </UTooltip>
          <span v-if="showCanvas" :class="$style.zoomBadge">{{ Math.round((explorer.canvas.value?.zoom ?? 1) * 100) }}%</span>
          <UTooltip text="适应画布">
            <UButton color="neutral" variant="ghost" icon="i-lucide-locate-fixed" square aria-label="适应画布" :disabled="!showCanvas" @click="explorer.canvas.value?.fit()" />
          </UTooltip>
          <UTooltip text="聚焦当前节点">
            <UButton color="neutral" variant="ghost" icon="i-lucide-focus" square aria-label="聚焦当前节点" :disabled="!showCanvas || !selectedNodeId" @click="explorer.focusNode(selectedNodeId)" />
          </UTooltip>
        </div>
      </div>
    </template>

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

      <div v-if="showEmptySelection" :class="$style.overlay">
        <UEmpty variant="naked" icon="i-lucide-boxes" title="请选择要查看的本体" />
      </div>

      <div v-else-if="showEmptyGraph" :class="$style.overlay">
        <UEmpty variant="naked" icon="i-lucide-network" title="没有可展示的图数据" />
      </div>

      <p v-if="truncatedText" :class="$style.truncated" role="status">{{ truncatedText }}</p>

      <!-- 同参考：图例常驻，没有条目时也显示标题。 -->
      <section :class="$style.legend" aria-labelledby="ontology-network-legend-title">
        <h2 id="ontology-network-legend-title" :class="$style.legendTitle">
          <UIcon name="i-lucide-layers-3" :class="$style.legendIcon" aria-hidden="true" />
          图例（按本体着色）
        </h2>
        <ul v-if="legend.length || showBridgeLegend" :class="$style.legendList">
          <li v-for="item in legend" :key="item.id" :class="$style.legendItem">
            <span :class="$style.legendDot" :style="{ background: item.color }" aria-hidden="true"></span>
            <span :class="$style.legendText">{{ item.label }}</span>
            <UBadge v-if="!item.published" label="未发布" color="neutral" variant="soft" size="sm" :class="$style.legendBadge" />
          </li>
          <li v-if="showBridgeLegend" :class="[$style.legendItem, $style.legendBridge]">
            <span :class="$style.legendLine" :style="{ borderTopColor: bridgeColor }" aria-hidden="true"></span>
            <span :class="$style.legendText">同名类型桥接（启发式）</span>
          </li>
        </ul>
      </section>

      <AnalysisSummary />
      <NodeInspector />

      <div v-if="loading" :class="[$style.overlay, $style.loadingOverlay]" role="status">
        <span :class="$style.loading">
          <UIcon name="i-lucide-loader-circle" :class="[$style.spinner, 'animate-spin']" />
          正在构建全局图谱…
        </span>
      </div>
    </div>
  </UCard>
</template>

<style module src="./index.module.css"></style>
