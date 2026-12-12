<script setup lang="ts">
import type { StewardStep } from '@/interfaces/data-integration/model'
import { runningStepText, toolMeta } from '../../steward-model'
import OutputPreviewTable from './output-preview-table.vue'

/**
 * 助手回复上方的工具步骤（照参考）：每步「图标 · 中文名 · 摘要」，失败标红；
 * 联网检索列出来源链接（新标签打开），执行预览带输出样例表；回复进行中末尾加一行转圈提示。没有步骤且不在进行中时不渲染。
 */
defineOptions({ name: 'StewardStepTrace' })

defineProps<{
  steps: readonly StewardStep[]
  running?: boolean
}>()
</script>

<template>
  <div v-if="steps.length > 0 || running" :class="$style.trace">
    <div v-for="(step, index) in steps" :key="index" :class="$style.step">
      <div :class="$style.stepLine">
        <span :class="$style.stepIcon" :data-error="step.error ? '' : undefined">
          <UIcon :name="toolMeta(step.tool).icon" />
        </span>
        <div :class="$style.stepText">
          <span :class="$style.stepLabel" :data-error="step.error ? '' : undefined">{{ toolMeta(step.tool).label }}</span>
          <span :class="$style.stepSummary"> · {{ step.summary }}</span>
        </div>
      </div>
      <div v-if="step.searchResults?.length" :class="$style.sources">
        <a
          v-for="(result, resultIndex) in step.searchResults"
          :key="`${result.url}-${resultIndex}`"
          :href="result.url"
          target="_blank"
          rel="noreferrer"
          :title="result.snippet || result.title"
          :class="$style.source"
        >
          <span :class="$style.sourceIndex">[{{ resultIndex + 1 }}]</span>
          <span :class="$style.sourceTitle">{{ result.title }}</span>
          <UIcon name="i-lucide-external-link" :class="$style.sourceLink" />
        </a>
      </div>
      <OutputPreviewTable v-if="step.preview" :preview="step.preview" />
    </div>
    <div v-if="running" :class="$style.stepLine">
      <span :class="$style.stepIcon"><UIcon name="i-lucide-loader-circle" class="animate-spin" /></span>
      <span :class="[$style.stepText, $style.running]">{{ runningStepText(steps.length) }}</span>
    </div>
  </div>
</template>

<style module src="./timeline.module.css"></style>
