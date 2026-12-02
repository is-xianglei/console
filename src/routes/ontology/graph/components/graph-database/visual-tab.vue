<script setup lang="ts">
import { computed, ref } from 'vue'
import { getInstanceByDom } from 'echarts/core'
import type { EChartsOption } from 'echarts'
import { EChart, useChartTheme } from '@/components'
import { relationshipsOfNode, type GraphSchema } from '../../graph-database'
import { NODE_ICON_FALLBACK } from './display'
import { FORCE_ZOOM_MAX, FORCE_ZOOM_MIN, buildForceGraphOption, forceSeriesId } from './force-graph-option'
import { lucideGlyph } from './lucide-glyph'

defineOptions({ name: 'OntologyGraphDatabaseVisual' })

const props = defineProps<{ schema: GraphSchema; selected: string | null }>()
const emit = defineEmits<{ select: [label: string] }>()

const GRAPH_HEIGHT = 520
const MAX_LISTED_LINKS = 5

const theme = useChartTheme()
const frame = ref<HTMLElement | null>(null)
const seed = ref(0)
const zoom = ref(1)

const option = computed(() => buildForceGraphOption({
  theme: theme.value,
  schema: props.schema,
  selected: props.selected,
  seed: seed.value,
  glyphOf: lucideGlyph,
}))

const selectedNode = computed(() => (props.selected === null ? undefined : props.schema.nodeLabels.find((node) => node.label === props.selected)))
const selectedLinks = computed(() => (props.selected === null ? [] : relationshipsOfNode(props.schema.relationships, props.selected)))

function onChartClick(params: { dataType?: string; data?: unknown }) {
  if (params.dataType !== 'node') return
  const id = (params.data as { id?: string } | undefined)?.id
  if (typeof id === 'string') emit('select', id)
}

/** graphroam 只带本次缩放倍数，累乘并按 scaleLimit 夹住，与 echarts 内部一致。 */
function onRoam(params: { zoom?: number }) {
  if (typeof params.zoom !== 'number') return
  zoom.value = Math.min(FORCE_ZOOM_MAX, Math.max(FORCE_ZOOM_MIN, zoom.value * params.zoom))
}

/** 重排：换 series id，节点从随机位置重新模拟。 */
function relayout() {
  seed.value += 1
  zoom.value = 1
}

/** 重置视图：缩放回 100%、中心回默认，节点位置保留。EChart 不暴露实例，按 echarts 写在宿主元素上的标记取回。 */
function resetView() {
  const dom = frame.value?.querySelector<HTMLElement>('[_echarts_instance_]')
  const chart = dom ? getInstanceByDom(dom) : undefined
  if (!chart) return
  chart.setOption({ series: [{ id: forceSeriesId(seed.value), zoom: 1, center: null }] } as unknown as EChartsOption)
  zoom.value = 1
}
</script>

<template>
  <section :class="$style.card">
    <div :class="$style.cardHead">
      <h3 :class="$style.cardTitle">
        <UIcon name="i-lucide-sparkles" :class="$style.cardTitleIcon" />
        力导向图谱
      </h3>
      <div :class="$style.legend">
        <span :class="$style.legendItem"><span :class="$style.legendDot" />节点</span>
        <span :class="$style.legendItem"><span :class="$style.legendLine" />关系</span>
        <span>节点数: {{ schema.nodeLabels.length }}</span>
      </div>
    </div>

    <div ref="frame" :class="$style.graphFrame">
      <EChart :option="option" :height="GRAPH_HEIGHT" label="力导向图谱" @click="onChartClick" @graphroam="onRoam" />

      <div :class="$style.graphControls">
        <UButton icon="i-lucide-refresh-cw" label="重排" title="重新布局" size="xs" color="neutral" variant="outline" @click="relayout" />
        <UButton icon="i-lucide-locate-fixed" label="重置" title="重置视图" size="xs" color="neutral" variant="outline" @click="resetView" />
      </div>

      <div v-if="selectedNode" :class="$style.nodeInfo">
        <div :class="$style.nodeInfoHead">
          <span :class="$style.nodeInfoIcon" :style="{ background: selectedNode.color || 'var(--ui-primary)' }">
            <UIcon :name="selectedNode.icon || NODE_ICON_FALLBACK" />
          </span>
          <span :class="$style.nodeInfoName">{{ selectedNode.displayName }}</span>
        </div>
        <code :class="$style.nodeInfoLabel">:{{ selectedNode.label }}</code>
        <p :class="$style.nodeInfoMeta">{{ selectedLinks.length }} 个关系连接</p>
        <ul v-if="selectedLinks.length > 0" :class="$style.nodeInfoLinks">
          <li v-for="item in selectedLinks.slice(0, MAX_LISTED_LINKS)" :key="item.relationship.id" :class="$style.nodeInfoLink">
            <UIcon :name="item.outgoing ? 'i-lucide-arrow-right' : 'i-lucide-arrow-left'" />
            <span class="sr-only">{{ item.outgoing ? '出边' : '入边' }}</span>
            <span :class="$style.nodeInfoLinkName">{{ item.relationship.displayName }}</span>
          </li>
          <li v-if="selectedLinks.length > MAX_LISTED_LINKS" :class="$style.nodeInfoMore">+{{ selectedLinks.length - MAX_LISTED_LINKS }} 更多...</li>
        </ul>
      </div>

      <span :class="$style.zoomBadge">{{ Math.round(zoom * 100) }}%</span>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
