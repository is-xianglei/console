<script setup lang="ts">
import { computed } from 'vue'
import type { TrialActionSample, TrialRunResult, TrialSentinelResult } from '@/interfaces/ontology/model'
import { EFFECT_LABEL, redactTrialText, safeJson, trialPlanSummary } from '../versions-modal/trial-plan'

/** 试跑动作计划审查：安全结论 + 四项摘要 + 按哨兵折叠的动作样本与效果明细。 */
defineOptions({ name: 'OntologyTrialPlanReview' })

const props = defineProps<{ result: TrialRunResult }>()

interface SentinelItem {
  label: string
  value: string
  sentinel: TrialSentinelResult
  planned: number
  errors: number
}

const summary = computed(() => trialPlanSummary(props.result))

const sentinels = computed<SentinelItem[]>(() => (props.result.sentinels ?? []).map((sentinel, index) => ({
  label: redactTrialText(sentinel.name || sentinel.id || `哨兵 ${index + 1}`),
  value: sentinel.id || `sentinel-${index}`,
  sentinel,
  planned: Number.isFinite(sentinel.plannedActions) ? sentinel.plannedActions : sentinel.plannedActionSamples.length,
  errors: sentinel.errors.length + sentinel.plannedActionSamples.reduce((sum, sample) => sum + sample.validationErrors.length + (sample.errorMessage ? 1 : 0), 0),
})))

// 有错误的哨兵默认展开，其余收起
const expanded = computed(() => sentinels.value.filter((item) => item.errors > 0).map((item) => item.value))

const counters = computed(() => [
  { key: 'sentinels', label: '哨兵', value: summary.value.sentinels },
  { key: 'planned', label: '计划动作', value: summary.value.plannedActions },
  { key: 'samples', label: '可审查样本', value: summary.value.samples },
  { key: 'errors', label: '校验错误', value: summary.value.validationErrors },
])

function activationLabel(value: string): string {
  if (value === 'active') return '已激活'
  if (value === 'muted') return '已静默'
  if (value === 'disabled') return '已停用'
  return value
}

function effectLabel(type: string): string {
  return EFFECT_LABEL[type] ?? type
}

function sampleTarget(sample: TrialActionSample): string {
  if (sample.targetInstanceId) return sample.targetInstanceId
  const match = Object.values(sample.match ?? {}).find((value) => typeof value === 'string')
  return match ?? '无直接目标'
}
</script>

<template>
  <section :class="$style.review" aria-label="动作计划审查">
    <div :class="$style.conclusion" :data-tone="summary.unsafe ? 'error' : 'success'">
      <UIcon :name="summary.unsafe ? 'i-lucide-triangle-alert' : 'i-lucide-shield-check'" :class="$style.conclusionIcon" />
      <div>
        <p :class="$style.conclusionTitle">{{ summary.unsafe ? '试跑响应存在副作用异常' : '仅预览 · 无副作用' }}</p>
        <p :class="$style.conclusionText">
          {{ summary.unsafe
            ? summary.unsafeReason
            : '只生成可审查的动作计划；不调用 Webhook、不投递通知，也不写入对象、属性或关系。' }}
        </p>
      </div>
    </div>

    <div :class="$style.counters">
      <div v-for="item in counters" :key="item.key" :class="$style.counter">
        <b>{{ item.value }}</b>
        <span>{{ item.label }}</span>
      </div>
    </div>

    <p :class="$style.meta">
      外部动作执行数 {{ result.actionsExecuted }} · 副作用策略 {{ summary.sideEffectLabel }}
    </p>

    <UAccordion
      v-if="sentinels.length"
      :items="sentinels"
      type="multiple"
      :default-value="expanded"
      :unmount-on-hide="false"
      :ui="{ item: 'border-0 border-b border-(--border-subtle)' }"
    >
      <template #leading="{ item }">
        <UIcon name="i-lucide-radar" :class="[$style.sentinelIcon, item.errors ? $style.sentinelIconError : null]" />
      </template>
      <template #trailing="{ item }">
        <span :class="$style.trailing">
          <span>{{ activationLabel(item.sentinel.activation) }}</span>
          <span>命中 {{ item.sentinel.matched }}</span>
          <span>计划 {{ item.planned }}</span>
          <span v-if="item.errors" :class="$style.errorCount">错误 {{ item.errors }}</span>
        </span>
      </template>
      <template #body="{ item }">
        <div :class="$style.sentinelBody">
          <p v-if="item.sentinel.candidateCapReached" :class="$style.warn">
            候选对象达到扫描上限，命中与动作计划可能只是部分结果。
          </p>
          <div v-if="item.sentinel.errors.length" :class="$style.errorBox" role="alert">
            <p>哨兵校验错误</p>
            <p v-for="(error, index) in item.sentinel.errors" :key="index">• {{ redactTrialText(error) }}</p>
          </div>

          <template v-if="item.sentinel.plannedActionSamples.length">
            <article v-for="(sample, index) in item.sentinel.plannedActionSamples" :key="`${sample.actionId}-${index}`" :class="$style.sample">
              <header :class="$style.sampleHead">
                <span :class="$style.sampleName">{{ redactTrialText(sample.actionName || sample.actionId) }}</span>
                <span :class="$style.sampleMeta">{{ sample.edge === 'leave' ? '离开条件' : '进入条件' }} · 目标 {{ sampleTarget(sample) }}</span>
                <span v-if="sample.validationErrors.length || sample.errorMessage" :class="$style.invalid">校验失败</span>
              </header>

              <div v-if="sample.validationErrors.length || sample.errorMessage" :class="$style.errorBox" role="alert">
                <p v-for="(error, errorIndex) in sample.validationErrors" :key="errorIndex">• {{ redactTrialText(error) }}</p>
                <p v-if="sample.errorMessage">• {{ redactTrialText(sample.errorMessage) }}</p>
              </div>

              <div v-if="sample.effects.length" :class="$style.effects">
                <div v-for="(effect, effectIndex) in sample.effects" :key="effectIndex" :class="$style.effect">
                  <p :class="$style.effectType">{{ effectLabel(effect.type) }}</p>
                  <p v-if="effect.description" :class="$style.effectDesc">{{ redactTrialText(effect.description) }}</p>
                  <pre :class="$style.json">{{ safeJson(effect, effect.property) }}</pre>
                </div>
              </div>
              <p v-else :class="$style.none">此动作未返回效果明细</p>
            </article>
            <p v-if="item.sentinel.plannedActionsTruncated" :class="$style.warn">样本已取样，计划总数以上方统计为准。</p>
          </template>
          <p v-else-if="item.planned === 0" :class="$style.none">此哨兵未生成动作执行计划</p>
          <p v-else :class="$style.warn">该试跑只报告了 {{ item.planned }} 个计划动作，没有可逐项审查的样本。</p>
        </div>
      </template>
    </UAccordion>
    <p v-else :class="$style.none">本次没有生成哨兵动作计划</p>
  </section>
</template>

<style module src="./index.module.css"></style>
