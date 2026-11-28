<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import * as editorApi from '@/http/ontology/editor'
import * as instancesApi from '@/http/ontology/instances'
import type { ActionExecutionLog, ActionParameter, ObjectRow } from '@/interfaces/ontology/model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyActionRunner' })

const props = defineProps<{
  store: GraphWorkspaceStore
  initialActionId?: string
  initialInstanceId?: string
}>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const open = ref(true)

const actions = computed(() => props.store.structure.value.actions)
const actionId = ref(props.initialActionId ?? actions.value[0]?.id ?? '')
const action = computed(() => actions.value.find((item) => item.id === actionId.value))
const actionItems = computed(() => actions.value.map((item) => ({ label: item.displayName || item.name, value: item.id })))

const instances = ref<ObjectRow[]>([])
const instanceId = ref(props.initialInstanceId ?? '')
const instanceLoading = ref(false)
const values = ref<Record<string, unknown>>({})
const running = ref(false)
const runError = ref('')
const result = ref<ActionExecutionLog | null>(null)

const instanceItems = computed(() =>
  instances.value.map((row) => ({ label: String(row.properties[props.store.structure.value.objectTypes.find((type) => type.id === action.value?.objectTypeId)?.primaryKey ?? 'id'] ?? row.id), value: row.id })),
)

async function loadInstances() {
  const ontologyId = props.store.ontology.value?.id
  const current = action.value
  if (!ontologyId || !current) return
  instanceLoading.value = true
  try {
    const page = await instancesApi.listObjects(ontologyId, { object_type_id: current.objectTypeId, page: 1, page_size: 50 })
    instances.value = page.items
    if (!instanceId.value) instanceId.value = page.items[0]?.id ?? ''
  } catch {
    instances.value = []
  } finally {
    instanceLoading.value = false
  }
}

watch(
  actionId,
  () => {
    result.value = null
    runError.value = ''
    values.value = {}
    instanceId.value = ''
    void loadInstances()
  },
  { immediate: true },
)

function defaultOf(parameter: ActionParameter): unknown {
  if (parameter.defaultValue !== undefined) return parameter.defaultValue
  if (parameter.type === 'number') return undefined
  if (parameter.type === 'boolean') return false
  return ''
}

function onParameter(parameter: ActionParameter, value: unknown) {
  const next = parameter.type === 'number' ? (value === '' ? undefined : Number(value)) : value
  values.value = { ...values.value, [parameter.name]: next ?? defaultOf(parameter) }
}

async function run() {
  const ontologyId = props.store.ontology.value?.id
  const current = action.value
  if (!ontologyId || !current) return
  running.value = true
  runError.value = ''
  result.value = null
  try {
    result.value = await editorApi.runAction(ontologyId, current.id, {
      targetInstanceId: instanceId.value || undefined,
      // 拆一层普通对象：直接把 ref 里的响应式代理交给 mock 的 structuredClone 会抛错
      parameters: { ...values.value },
    })
  } catch (error) {
    runError.value = error instanceof Error ? error.message : '执行失败'
  } finally {
    running.value = false
  }
}

const statusText = computed(() => {
  const current = result.value
  if (!current) return ''
  if (current.status === 'pending') return '已进入待审批，等待人工裁决'
  if (current.status === 'validated') return '校验通过（未写入）'
  if (current.status === 'success') return '执行成功'
  if (current.status === 'failed') return current.validationErrors?.join('；') || current.errorMessage || '执行失败'
  return current.status
})
</script>

<template>
  <USlideover v-model:open="open" title="执行动作" side="right" :ui="{ content: 'sm:max-w-xl' }" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <p v-if="actions.length === 0" :class="styles.empty">当前发布没有动作</p>
      <div v-else :class="styles.form">
        <div :class="styles.params">
          <label :class="styles.field">
            <span :class="styles.cell">动作</span>
            <USelect v-model="actionId" :items="actionItems" size="sm" />
          </label>
          <label :class="styles.field">
            <span :class="styles.cell">目标实例</span>
            <USelect
              v-model="instanceId"
              :items="instanceItems"
              size="sm"
              :loading="instanceLoading"
              :disabled="instanceItems.length === 0"
              placeholder="无可选实例"
            />
          </label>
          <label v-for="parameter in action?.parameters ?? []" :key="parameter.id" :class="styles.field">
            <span :class="styles.cell">{{ parameter.displayName || parameter.name }}{{ parameter.required ? ' *' : '' }}</span>
            <USelect
              v-if="parameter.options?.length"
              :model-value="String(values[parameter.name] ?? '')"
              :items="parameter.options.map((option) => typeof option === 'object' && option !== null ? { label: String(option.label), value: String(option.value) } : { label: String(option), value: String(option) })"
              size="sm"
              @update:model-value="(value) => onParameter(parameter, value)"
            />
            <USwitch
              v-else-if="parameter.type === 'boolean'"
              :model-value="Boolean(values[parameter.name])"
              size="sm"
              @update:model-value="(value) => onParameter(parameter, value)"
            />
            <UInput
              v-else
              :model-value="values[parameter.name] === undefined ? '' : String(values[parameter.name])"
              size="sm"
              :type="parameter.type === 'number' ? 'number' : 'text'"
              @update:model-value="(value) => onParameter(parameter, value)"
            />
          </label>
        </div>

        <p v-if="action?.requiresApproval" :class="styles.muted">该动作需人工审批，执行后会进入待审批队列。</p>
        <p v-if="runError" :class="styles.error">{{ runError }}</p>

        <div :class="styles.toolbar" style="border-bottom: 0; padding-top: var(--space-md)">
          <UButton label="执行" :loading="running" @click="run" />
        </div>

        <p v-if="statusText" :class="styles.result">{{ statusText }}</p>
        <pre v-if="result?.status === 'success' && result.effects?.length" :class="styles.result">{{ result.effects.map((effect) => effect.description).join('\n') }}</pre>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
