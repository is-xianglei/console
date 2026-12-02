<script setup lang="ts">
import { computed } from 'vue'
import { useChartTheme } from '@/components'
import { analysisColors } from '../../network-graph-option'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkAnalysisSummary' })

// 同参考：画布底部居中的分析摘要，路径或推演结果存在时显示，✕ 清除结果。
const explorer = useNetworkExplorer()
const { pathResult, pathIndex, impactResult } = explorer
const theme = useChartTheme()
const colors = computed(() => analysisColors(theme.value))
</script>

<template>
  <div v-if="pathResult" :class="$style.card" role="status">
    <UIcon name="i-lucide-route" :class="$style.icon" :style="{ color: colors.path }" aria-hidden="true" />
    <div :class="$style.body">
      <p :class="$style.title">{{ pathResult.found ? `找到 ${pathResult.paths.length} 条候选路径` : '当前深度内没有找到路径' }}</p>
      <p :class="$style.meta">{{ pathResult.source_label }} → {{ pathResult.target_label }}</p>
      <div v-if="pathResult.paths.length > 1" :class="$style.paths">
        <UButton
          v-for="(path, index) in pathResult.paths"
          :key="index"
          size="xs"
          color="neutral"
          :variant="pathIndex === index ? 'solid' : 'soft'"
          :aria-pressed="pathIndex === index"
          :label="`路径 ${index + 1} · ${path.hops} 跳`"
          @click="pathIndex = index"
        />
      </div>
    </div>
    <UButton color="neutral" variant="ghost" icon="i-lucide-x" size="sm" square aria-label="清除路径分析" @click="explorer.clearAnalysis" />
  </div>

  <div v-else-if="impactResult" :class="$style.card" role="status">
    <UIcon name="i-lucide-shield-check" :class="$style.icon" :style="{ color: colors.change }" aria-hidden="true" />
    <div :class="$style.body">
      <p :class="$style.title">只读关联影响预演</p>
      <p :class="$style.meta">
        直接 {{ impactResult.summary.direct }} · 间接 {{ impactResult.summary.indirect }} · 未写入真实数据<template v-if="impactResult.truncated"> · 已截断</template>
      </p>
      <p :class="$style.disclaimer">
        <UIcon name="i-lucide-badge-info" :class="$style.disclaimerIcon" aria-hidden="true" />
        <span>{{ impactResult.disclaimer }}</span>
      </p>
    </div>
    <UButton color="neutral" variant="ghost" icon="i-lucide-x" size="sm" square aria-label="清除影响分析" @click="explorer.clearAnalysis" />
  </div>
</template>

<style module src="./index.module.css"></style>
