<script setup lang="ts">
import { computed, ref } from 'vue'
import { governanceLocation } from '@/constants/governance'
import { riskSeverities } from '../../catalog'
import { availableRiskActions, formatWhen, riskActions, type RiskAction } from '../../model'
import type { Risk } from '../../types'
import styles from '../../detail.module.css'

defineOptions({ name: 'GovernanceRiskDetail' })

const props = defineProps<{ record: Risk; error: string }>()
const emit = defineEmits<{ respond: [action: RiskAction, note: string] }>()
const action = ref<RiskAction | null>(null)
const note = ref('')
const actions = computed(() => availableRiskActions(props.record))
const requiresNote = computed(() => action.value !== null && action.value !== 'claim')

function choose(value: RiskAction) {
  action.value = value
  note.value = ''
}

function submit() {
  if (!action.value || (requiresNote.value && !note.value.trim())) return
  emit('respond', action.value, note.value)
  action.value = null
  note.value = ''
}
</script>

<template>
  <dl :class="styles.facts">
    <div><dt>风险等级</dt><dd><UBadge :color="record.severity === 'high' ? 'error' : record.severity === 'medium' ? 'warning' : 'neutral'" :label="riskSeverities[record.severity]" variant="subtle" size="xs" /></dd></div>
    <div><dt>来源</dt><dd>{{ record.source }}</dd></div>
    <div><dt>负责人</dt><dd>{{ record.assignee || '未分配' }}</dd></div>
    <div><dt>发现时间</dt><dd>{{ formatWhen(record.detectedAt) }}</dd></div>
  </dl>
  <section v-if="record.policyId || record.traceId" :class="styles.section">
    <div :class="styles.sectionHeader"><h3>关联记录</h3></div>
    <div :class="styles.actions">
      <UButton v-if="record.policyId" :to="governanceLocation('policies', record.policyId)" :label="record.policyId" icon="i-lucide-shield-check" color="neutral" variant="outline" />
      <UButton v-if="record.traceId" :to="governanceLocation('traces', record.traceId)" :label="record.traceId" icon="i-lucide-route" color="neutral" variant="outline" />
    </div>
  </section>
  <section v-if="actions.length" :class="styles.section">
    <div :class="styles.sectionHeader"><h3>事件处置</h3></div>
    <UAlert v-if="error" :title="error" icon="i-lucide-circle-alert" color="error" variant="soft" />
    <div v-if="!action" :class="styles.actions">
      <UButton v-for="item in actions" :key="item" :label="riskActions[item].label" :color="item === 'claim' || item === 'close' ? 'primary' : 'neutral'" :variant="item === 'claim' || item === 'close' ? 'solid' : 'outline'" @click="choose(item)" />
    </div>
    <form v-else :class="styles.form" @submit.prevent="submit">
      <UFormField :label="`${riskActions[action].label}说明`" name="note" :required="requiresNote">
        <UTextarea v-model="note" :rows="3" maxlength="500" class="w-full" />
      </UFormField>
      <div :class="styles.actions">
        <UButton :label="`确认${riskActions[action].label}`" type="submit" :disabled="requiresNote && !note.trim()" />
        <UButton label="取消" color="neutral" variant="outline" @click="action = null" />
      </div>
    </form>
  </section>
</template>
