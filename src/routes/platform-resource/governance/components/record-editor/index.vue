<script setup lang="ts">
import { computed, reactive } from 'vue'
import type { FormError } from '@nuxt/ui'
import { allScopes, dimensions, riskSeverities } from '../../catalog'
import { newRecordId } from '../../use-governance-data'
import { decisionLabels, evaluationSuites, operationLabels, type EditableRecord, type Risk } from '../../types'
import styles from '../../detail.module.css'

defineOptions({ name: 'GovernanceRecordEditor' })

const props = defineProps<{
  resource: EditableRecord['kind']
  initial: EditableRecord | null
  duplicate: boolean
  policyIds: string[]
  traceIds: string[]
  error: string
}>()
const emit = defineEmits<{ close: []; save: [record: EditableRecord] }>()

const policy = props.initial?.kind === 'policies' ? props.initial : null
const evaluation = props.initial?.kind === 'evaluations' ? props.initial : null
const quota = props.initial?.kind === 'quotas' ? props.initial : null
const names = { policies: '策略', evaluations: '评测集', risks: '风险事件', quotas: '配额' }
const title = computed(() => props.duplicate ? '复制策略为草稿' : `${props.initial ? '编辑' : props.resource === 'risks' ? '登记' : '新建'}${names[props.resource]}`)
const state = reactive({
  name: props.duplicate ? `${props.initial?.name ?? ''}（副本）`.slice(0, 80) : props.initial?.name ?? '',
  description: props.initial?.description ?? '',
  owner: props.initial && 'owner' in props.initial ? props.initial.owner : '',
  scope: policy?.scope ?? 'workspace',
  operation: policy?.operation ?? 'equipment.write',
  decision: policy?.decision ?? 'approval',
  priority: String(policy?.priority ?? 50),
  suite: evaluation?.suite ?? 'equipment',
  severity: 'medium' as Risk['severity'],
  source: '',
  policyId: '',
  traceId: '',
  dimension: quota?.dimension ?? 'workspace',
  budget: quota ? String(quota.budget) : '',
  warning: String(quota?.warning ?? 80),
  limit: String(quota?.limit ?? 95),
})

function options<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }))
}

function validate(): FormError[] {
  const errors: FormError[] = []
  if (!state.name.trim()) errors.push({ name: 'name', message: '请输入名称。' })
  if (props.resource === 'risks') {
    if (!state.source.trim()) errors.push({ name: 'source', message: '请输入事件来源。' })
    if (!state.description.trim()) errors.push({ name: 'description', message: '请填写事件说明。' })
  } else if (!state.owner.trim()) {
    errors.push({ name: 'owner', message: '请输入负责人。' })
  }
  if (props.resource === 'policies') {
    const priority = Number(state.priority)
    if (!state.priority.trim() || !Number.isInteger(priority) || priority < 1 || priority > 999) {
      errors.push({ name: 'priority', message: '请输入 1–999 的整数。' })
    }
  }
  if (props.resource === 'quotas') {
    const [budget, warning, limit] = [state.budget, state.warning, state.limit].map(Number) as [number, number, number]
    if (!Number.isFinite(budget) || budget < 0.01 || budget > 1e9) errors.push({ name: 'budget', message: '请输入 0.01 到 10 亿之间的金额。' })
    if (!Number.isInteger(warning) || warning < 1 || warning >= 100) errors.push({ name: 'warning', message: '请输入 1–99 的整数。' })
    if (!Number.isInteger(limit) || limit <= warning || limit > 100) errors.push({ name: 'limit', message: '请输入大于告警阈值且不超过 100 的整数。' })
  }
  return errors
}

function save() {
  if (validate().length) return
  const base = { name: state.name.trim(), description: state.description.trim() }
  const owner = state.owner.trim()
  switch (props.resource) {
    case 'policies':
      emit('save', {
        ...base, kind: 'policies', id: !props.duplicate && policy ? policy.id : newRecordId('POL'),
        owner, scope: state.scope, operation: state.operation, decision: state.decision, priority: Number(state.priority),
        status: 'draft', matches: props.duplicate ? 0 : policy?.matches ?? 0, version: props.duplicate ? 0 : policy?.version ?? 0, history: [],
      })
      return
    case 'evaluations':
      emit('save', { ...base, kind: 'evaluations', id: evaluation?.id ?? newRecordId('EVAL'), owner, suite: state.suite, runs: [] })
      return
    case 'risks':
      emit('save', {
        ...base, kind: 'risks', id: newRecordId('RISK'), severity: state.severity, status: 'open', source: state.source.trim(),
        assignee: '', detectedAt: '', policyId: state.policyId, traceId: state.traceId, history: [],
      })
      return
    case 'quotas':
      emit('save', {
        ...base, kind: 'quotas', id: quota?.id ?? newRecordId('BUDGET'), owner, dimension: state.dimension,
        budget: Math.round(Number(state.budget) * 100) / 100, spent: quota?.spent ?? 0, warning: Number(state.warning), limit: Number(state.limit), history: [],
      })
  }
}
</script>

<template>
  <UModal :open="true" :title="title" description="提交后保存到当前工作区的浏览器预览。" :ui="{ content: styles.formDialog, footer: 'justify-end' }" @update:open="!$event && emit('close')">
    <template #body>
      <UForm id="governance-record-editor" :state="state" :validate="validate" :class="styles.form" @submit="save">
        <UAlert v-if="error" :title="error" icon="i-lucide-circle-alert" color="error" variant="soft" />
        <UFormField label="名称" name="name" required>
          <UInput v-model="state.name" autofocus maxlength="80" placeholder="输入易于检索的名称" class="w-full" />
        </UFormField>
        <UFormField v-if="resource !== 'risks'" label="负责人" name="owner" required><UInput v-model="state.owner" maxlength="60" class="w-full" /></UFormField>
        <template v-if="resource === 'policies'">
          <div :class="styles.fieldPair">
            <UFormField label="作用域" name="scope"><USelect v-model="state.scope" :items="options(allScopes)" class="w-full" /></UFormField>
            <UFormField label="匹配操作" name="operation"><USelect v-model="state.operation" :items="options(operationLabels)" class="w-full" /></UFormField>
          </div>
          <div :class="styles.fieldPair">
            <UFormField label="处置方式" name="decision"><USelect v-model="state.decision" :items="options(decisionLabels)" class="w-full" /></UFormField>
            <UFormField label="优先级" name="priority" hint="数字越小越优先" required><UInput v-model="state.priority" inputmode="numeric" class="w-full" /></UFormField>
          </div>
        </template>
        <UFormField v-if="resource === 'evaluations'" label="基准样本" name="suite">
          <USelect v-model="state.suite" :items="options(evaluationSuites)" :disabled="Boolean(evaluation?.runs.length)" class="w-full" />
        </UFormField>
        <template v-if="resource === 'risks'">
          <div :class="styles.fieldPair">
            <UFormField label="事件来源" name="source" required><UInput v-model="state.source" maxlength="80" placeholder="例如 Agent 名称" class="w-full" /></UFormField>
            <UFormField label="风险等级" name="severity"><USelect v-model="state.severity" :items="options(riskSeverities)" class="w-full" /></UFormField>
          </div>
          <div :class="styles.fieldPair">
            <UFormField label="关联策略" name="policyId"><USelect v-model="state.policyId" :items="[{ value: '', label: '无' }, ...policyIds.map((id) => ({ value: id, label: id }))]" class="w-full" /></UFormField>
            <UFormField label="关联 Trace" name="traceId"><USelect v-model="state.traceId" :items="[{ value: '', label: '无' }, ...traceIds.map((id) => ({ value: id, label: id }))]" class="w-full" /></UFormField>
          </div>
        </template>
        <template v-if="resource === 'quotas'">
          <div :class="styles.fieldPair">
            <UFormField label="配额维度" name="dimension"><USelect v-model="state.dimension" :items="options(dimensions)" class="w-full" /></UFormField>
            <UFormField label="月度预算（元）" name="budget" required><UInput v-model="state.budget" inputmode="decimal" class="w-full" /></UFormField>
          </div>
          <div :class="styles.fieldPair">
            <UFormField label="告警阈值（%）" name="warning" required><UInput v-model="state.warning" inputmode="numeric" class="w-full" /></UFormField>
            <UFormField label="限流阈值（%）" name="limit" required><UInput v-model="state.limit" inputmode="numeric" class="w-full" /></UFormField>
          </div>
        </template>
        <UFormField label="说明" name="description" :required="resource === 'risks'"><UTextarea v-model="state.description" :rows="3" maxlength="500" class="w-full" /></UFormField>
      </UForm>
    </template>
    <template #footer>
      <UButton label="取消" variant="outline" color="neutral" @click="emit('close')" />
      <UButton :label="resource === 'policies' ? '保存草稿' : '保存'" type="submit" form="governance-record-editor" />
    </template>
  </UModal>
</template>
