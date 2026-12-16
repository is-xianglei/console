<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { governanceLocation } from '@/constants/governance'
import { allScopes } from '../../catalog'
import { simulatePolicy } from '../../model'
import { decisionLabels, operationLabels, scopeLabels, type Policy, type PolicyOperation, type PolicyScope } from '../../types'
import styles from '../../detail.module.css'

defineOptions({ name: 'GovernancePolicySimulator' })

const props = defineProps<{ policies: Policy[]; initial: Policy | null }>()
const emit = defineEmits<{ close: []; follow: [] }>()
const scope = ref<PolicyScope>(props.initial && props.initial.scope !== 'all' ? props.initial.scope : 'production')
const operation = ref<PolicyOperation>(props.initial?.operation ?? 'equipment.write')
const includeDraft = ref(Boolean(props.initial?.status === 'draft'))
const matches = ref<Policy[] | null>(null)
const match = computed(() => matches.value?.[0])

watch([scope, operation, includeDraft, () => props.policies], () => { matches.value = null })

function preview() {
  matches.value = simulatePolicy(props.policies, scope.value, operation.value, includeDraft.value ? props.initial?.id : undefined)
}
</script>

<template>
  <UModal :open="true" title="策略模拟器" description="按适用范围与操作比较规则。优先级数字越小越先命中。" :ui="{ content: styles.formDialog, footer: 'justify-end' }" @update:open="!$event && emit('close')">
    <template #body>
      <form id="governance-policy-preview" :class="styles.form" @submit.prevent="preview">
        <div :class="styles.fieldPair">
          <UFormField label="请求作用域" name="scope">
            <USelect v-model="scope" :items="Object.entries(scopeLabels).map(([value, label]) => ({ value, label }))" class="w-full" />
          </UFormField>
          <UFormField label="请求操作" name="operation">
            <USelect v-model="operation" :items="Object.entries(operationLabels).map(([value, label]) => ({ value, label }))" class="w-full" />
          </UFormField>
        </div>
        <USwitch v-if="initial?.status === 'draft'" v-model="includeDraft" label="纳入当前策略草稿" />
        <div v-if="matches" :class="styles.result" role="status">
          <div :class="styles.sectionHeader">
            <div><h3>{{ match ? decisionLabels[match.decision] : '未命中策略' }}</h3><p>{{ allScopes[scope] }} · {{ operationLabels[operation] }}</p></div>
            <UBadge v-if="match" variant="subtle" color="primary" label="已命中" />
          </div>
          <ol v-if="matches.length" :class="styles.rankedResults" aria-label="依优先级排序的命中策略">
            <li v-for="(policy, index) in matches" :key="policy.id">
              <UButton :to="governanceLocation('policies', policy.id)" :label="policy.name" color="neutral" variant="link" @click="emit('follow')" />
              <span>{{ index === 0 ? '优先命中' : '后续匹配' }} · {{ policy.priority }}</span>
            </li>
          </ol>
          <p v-else :class="styles.muted">当前预览中没有符合这组输入条件的规则。</p>
        </div>
      </form>
    </template>
    <template #footer>
      <UButton label="关闭" color="neutral" variant="outline" @click="emit('close')" />
      <UButton label="模拟决策" icon="i-lucide-play" type="submit" form="governance-policy-preview" />
    </template>
  </UModal>
</template>
