<script setup lang="ts">
import { computed } from 'vue'
import type { TrialRun, TrialRunResult } from '@/interfaces/ontology/model'
import TrialPlanReview from '@/routes/ontology/detail/components/trial-plan-review/index.vue'
import { issueMessages, redactTrialText } from '../../trial-plan'

/** 隔离试跑结果：计数、动作计划审查、错误与警告；通过与未通过都照样展示（照参考 VersionsTab）。门禁 409 不走这里，在版本弹窗顶部常驻。 */
defineOptions({ name: 'OntologyVersionTrialModal' })

const props = defineProps<{
  run: TrialRun | null
}>()

const emit = defineEmits<{
  'update:run': [value: TrialRun | null]
  /** 试跑通过：打开该版本的图谱 */
  graph: []
}>()

const open = computed({
  get: () => props.run !== null,
  set: (value: boolean) => { if (!value) emit('update:run', null) },
})

const result = computed<TrialRunResult | null>(() => props.run?.result ?? null)
const passed = computed(() => props.run?.status === 'passed')

const errors = computed(() => issueMessages(result.value?.errors))
const warnings = computed(() => (result.value?.warnings ?? []).map((item) => ({ message: redactTrialText(item.message), code: item.code })))

/** 后端计数键的中文名；不认识的键原样显示。 */
const COUNT_LABEL: Record<string, string> = {
  objects: '对象实例',
  links: '关系实例',
  facts: '事实',
  datasets: '数据集版本',
}

/** 照参考原样列出 result.counts 的全部键。 */
const counters = computed(() => Object.entries(result.value?.counts ?? {}).map(([key, value]) => ({
  key,
  label: COUNT_LABEL[key] ?? key,
  value: String(value),
})))
</script>

<template>
  <UModal
    v-model:open="open"
    title="隔离试跑结果"
    :ui="{ content: 'sm:max-w-3xl', footer: 'justify-end' }"
  >
    <template #body>
      <div :class="$style.body">
        <div v-if="counters.length" :class="$style.counters">
          <div v-for="item in counters" :key="item.key" :class="$style.counter">
            <b>{{ item.value }}</b>
            <span>{{ item.label }}</span>
          </div>
        </div>

        <TrialPlanReview v-if="result" :result="result" />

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
      <UButton v-if="passed" label="打开试跑图谱" @click="emit('graph')" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
