<script setup lang="ts">
import { computed, ref } from 'vue'
import { evaluationCases } from '../../fixtures'
import { compareEvaluation, evaluationVersions, formatNumber, formatWhen } from '../../model'
import { evaluationSuites, type Evaluation, type EvaluationRun, type EvaluationVersion } from '../../types'
import styles from '../../detail.module.css'

defineOptions({ name: 'GovernanceEvaluationDetail' })

const props = defineProps<{ record: Evaluation }>()
const emit = defineEmits<{ compare: [run: EvaluationRun] }>()
const baseline = ref<EvaluationVersion>(props.record.runs[0]?.baseline ?? 'v2.3.0')
const target = ref<EvaluationVersion>(props.record.runs[0]?.target ?? 'v2.4.1')
const activeRun = ref(props.record.runs[0]?.at ?? '')
const onlyRegressions = ref(false)
const run = computed(() => props.record.runs.find((entry) => entry.at === activeRun.value) ?? props.record.runs[0])
const result = computed(() => run.value && compareEvaluation(props.record.suite, run.value))
const visibleCases = computed(() => result.value?.cases.filter((sample) => !onlyRegressions.value || (sample.baseline && !sample.target)) ?? [])

function compare() {
  if (baseline.value === target.value) return
  const at = new Date().toISOString()
  emit('compare', { baseline: baseline.value, target: target.value, at })
  activeRun.value = at
  onlyRegressions.value = false
}

function showRun(entry: EvaluationRun) {
  activeRun.value = entry.at
  baseline.value = entry.baseline
  target.value = entry.target
  onlyRegressions.value = false
}
</script>

<template>
  <dl :class="styles.facts">
    <div><dt>负责人</dt><dd>{{ record.owner }}</dd></div>
    <div><dt>基准样本</dt><dd>{{ evaluationSuites[record.suite] }}</dd></div>
    <div><dt>样本数</dt><dd>{{ evaluationCases[record.suite].length }} 个</dd></div>
  </dl>

  <form :class="styles.section" @submit.prevent="compare">
    <div :class="styles.sectionHeader"><div><h3>版本对比</h3><p>基于所选样本中预置的版本结果。</p></div></div>
    <div :class="styles.fieldPair">
      <UFormField label="基线版本" name="baseline"><USelect v-model="baseline" :items="[...evaluationVersions]" class="w-full" /></UFormField>
      <UFormField label="目标版本" name="target" :error="baseline === target ? '请选择不同版本。' : undefined">
        <USelect v-model="target" :items="[...evaluationVersions]" class="w-full" />
      </UFormField>
    </div>
    <UButton label="运行对比" icon="i-lucide-play" type="submit" :disabled="baseline === target" />
  </form>

  <section v-if="result && run" :class="styles.section" aria-label="评测对比结果">
    <div :class="styles.sectionHeader">
      <div><h3>对比结果</h3><p>{{ run.baseline }} → {{ run.target }} · {{ formatWhen(run.at) }}</p></div>
      <UBadge :label="`${result.regressions} 个回归样本`" :color="result.regressions ? 'warning' : 'success'" variant="subtle" />
    </div>
    <dl :class="styles.facts">
      <div><dt>基线通过率</dt><dd>{{ formatNumber(result.baselinePassed / result.cases.length * 100) }}%</dd></div>
      <div><dt>目标通过率</dt><dd>{{ formatNumber(result.targetPassed / result.cases.length * 100) }}%</dd></div>
    </dl>
    <UCheckbox v-model="onlyRegressions" label="只看回归样本" />
    <table v-if="visibleCases.length" :class="styles.detailTable" aria-label="样本通过情况">
      <thead><tr><th scope="col">样本</th><th scope="col">基线</th><th scope="col">目标</th></tr></thead>
      <tbody>
        <tr v-for="sample in visibleCases" :key="sample.id">
          <td>{{ sample.name }}</td>
          <td><UBadge :color="sample.baseline ? 'success' : 'error'" :label="sample.baseline ? '通过' : '失败'" variant="subtle" size="xs" /></td>
          <td><UBadge :color="sample.target ? 'success' : 'error'" :label="sample.target ? '通过' : '失败'" variant="subtle" size="xs" /></td>
        </tr>
      </tbody>
    </table>
    <p v-else :class="styles.muted">这次对比没有回归样本。</p>
  </section>

  <section v-if="record.runs.length > 1" :class="styles.section">
    <div :class="styles.sectionHeader"><h3>历史对比</h3></div>
    <ul :class="styles.runList">
      <li v-for="entry in record.runs" :key="entry.at">
        <UButton :label="`${entry.baseline} → ${entry.target}`" :color="entry.at === run?.at ? 'primary' : 'neutral'" variant="ghost" :aria-pressed="entry.at === run?.at" @click="showRun(entry)" />
        <span>{{ formatWhen(entry.at) }}</span>
      </li>
    </ul>
  </section>
</template>
