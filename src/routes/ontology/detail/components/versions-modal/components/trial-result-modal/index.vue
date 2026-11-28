<script setup lang="ts">
import { computed } from 'vue'
import type { TrialRun, TrialRunResult } from '@/interfaces/ontology/model'
import TrialPlanReview from '@/routes/ontology/detail/components/trial-plan-review/index.vue'
import { issueMessages, redactTrialText } from '../../trial-plan'

/** 试跑结果：门禁失败时只列问题；通过时给计数、动作计划审查与警告。 */
defineOptions({ name: 'OntologyVersionTrialModal' })

const props = defineProps<{
  run: TrialRun | null
  /** 门禁失败（runTrial 直接 409 抛出）时的问题清单 */
  gateIssues: Array<{ message: string; code?: string }>
  versionLabel: string
}>()

const emit = defineEmits<{ 'update:run': [value: TrialRun | null] }>()

const open = computed({
  get: () => props.run !== null || props.gateIssues.length > 0,
  set: (value: boolean) => { if (!value) emit('update:run', null) },
})

const result = computed<TrialRunResult | null>(() => props.run?.result ?? null)
const passed = computed(() => props.run?.status === 'passed')

/** 通过时的问题都以警告形式呈现，错误只用于门禁失败。 */
const errors = computed(() => [...issueMessages(result.value?.errors), ...props.gateIssues])
const warnings = computed(() => (result.value?.warnings ?? []).map((item) => ({ message: redactTrialText(item.message), code: item.code })))

const counters = computed(() => {
  const counts = result.value?.counts
  if (!counts) return []
  return [
    { key: 'objects', label: '对象实例', value: counts.objects },
    { key: 'links', label: '关系实例', value: counts.links },
    { key: 'facts', label: '事实', value: counts.facts },
    { key: 'datasets', label: '数据集版本', value: counts.datasets },
  ]
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="`试跑结果 · ${versionLabel}`"
    :ui="{ content: 'sm:max-w-3xl', footer: 'justify-end' }"
  >
    <template #body>
      <div :class="$style.body">
        <p v-if="props.run" :class="$style.status" :data-tone="passed ? 'success' : 'error'">
          <UIcon :name="passed ? 'i-lucide-circle-check' : 'i-lucide-circle-x'" />
          {{ passed ? '门禁通过，版本已冻结为试跑态' : '门禁未通过，版本仍是草稿' }}
        </p>

        <div v-if="counters.length && passed" :class="$style.counters">
          <div v-for="item in counters" :key="item.key" :class="$style.counter">
            <b>{{ item.value }}</b>
            <span>{{ item.label }}</span>
          </div>
        </div>

        <TrialPlanReview v-if="result && passed" :result="result" />

        <div v-if="errors.length" :class="$style.list" :data-tone="'error'" role="alert">
          <p v-for="(item, index) in errors" :key="index">• {{ item.message }}</p>
        </div>
        <div v-if="warnings.length" :class="$style.list" :data-tone="'warning'">
          <p v-for="(item, index) in warnings" :key="index">• {{ item.message }}</p>
        </div>
      </div>
    </template>
    <template #footer>
      <UButton label="关闭" color="neutral" variant="outline" @click="emit('update:run', null)" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
