<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import * as editorApi from '@/http/ontology/editor'
import * as instancesApi from '@/http/ontology/instances'
import type { FunctionExecutionResult, ObjectRow } from '@/interfaces/ontology/model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyFunctionTester' })

const props = defineProps<{ store: GraphWorkspaceStore; initialFunctionId?: string }>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const open = ref(true)

const functions = computed(() => props.store.structure.value.functions)
const functionId = ref(props.initialFunctionId ?? functions.value[0]?.id ?? '')
const functionItems = computed(() => functions.value.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const current = computed(() => functions.value.find((item) => item.id === functionId.value))
const paramsText = ref('{}')
const instances = ref<ObjectRow[]>([])
const instanceId = ref('')
const instanceLoading = ref(false)
const running = ref(false)
const runError = ref('')
const result = ref<FunctionExecutionResult | null>(null)

const needsInstance = computed(() => current.value?.functionType === 'object' && Boolean(current.value?.targetObjectTypeId))
const instanceItems = computed(() => instances.value.map((row) => ({ label: String(row.properties[current.value?.targetObjectTypeId ? (props.store.structure.value.objectTypes.find((type) => type.id === current.value?.targetObjectTypeId)?.primaryKey ?? 'id') : 'id'] ?? row.id), value: row.id })))

/** object 函数必须指定目标实例，否则后端只能报缺对象。 */
watch(
  [functionId, needsInstance],
  async () => {
    instanceId.value = ''
    instances.value = []
    const ontologyId = props.store.ontology.value?.id
    const fn = current.value
    if (!needsInstance.value || !fn?.targetObjectTypeId || !ontologyId) return
    instanceLoading.value = true
    try {
      const page = await instancesApi.listObjects(ontologyId, { object_type_id: fn.targetObjectTypeId, page: 1, page_size: 50 })
      instances.value = page.items
      instanceId.value = page.items[0]?.id ?? ''
    } catch {
      instances.value = []
    } finally {
      instanceLoading.value = false
    }
  },
  { immediate: true },
)

async function run() {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId || !functionId.value) return
  let params: Record<string, unknown> = {}
  if (paramsText.value.trim()) {
    try {
      const parsed: unknown = JSON.parse(paramsText.value)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('参数必须是 JSON 对象')
      params = parsed as Record<string, unknown>
    } catch (error) {
      runError.value = error instanceof Error ? error.message : '参数不是合法 JSON'
      return
    }
  }
  running.value = true
  runError.value = ''
  result.value = null
  try {
    result.value = await editorApi.testFunction(ontologyId, functionId.value, {
      params,
      objectInstanceId: needsInstance.value && instanceId.value ? instanceId.value : undefined,
    })
  } catch (error) {
    runError.value = error instanceof Error ? error.message : '执行失败'
  } finally {
    running.value = false
  }
}

const output = computed(() => {
  const value = result.value
  if (!value) return ''
  if (!value.success) return `失败：${value.error ?? '未知错误'}`
  const payload = value.result === undefined ? '无返回值' : JSON.stringify(value.result, null, 2)
  return [`${value.durationMs} ms`, ...(value.logs ?? []), payload].join('\n')
})
</script>

<template>
  <USlideover v-model:open="open" title="函数测试" side="right" :ui="{ content: 'sm:max-w-xl' }" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <p v-if="functions.length === 0" :class="styles.empty">当前发布没有函数</p>
      <div v-else :class="styles.form">
        <label :class="styles.field">
          <span :class="styles.cell">函数</span>
          <USelect v-model="functionId" :items="functionItems" size="sm" @update:model-value="result = null" />
        </label>
        <p v-if="current?.body" :class="styles.hint">{{ current.body }}</p>
        <label v-if="needsInstance" :class="styles.field">
          <span :class="styles.cell">目标实例</span>
          <USelect v-model="instanceId" :items="instanceItems" size="sm" :loading="instanceLoading" :disabled="instanceItems.length === 0" placeholder="无可选实例" />
        </label>
        <label :class="styles.field">
          <span :class="styles.cell">参数（JSON）</span>
          <UTextarea v-model="paramsText" :rows="4" size="sm" style="font-family: var(--font-code)" placeholder='{"threshold": 5}' />
        </label>
        <p v-if="runError" :class="styles.error">{{ runError }}</p>
        <div>
          <UButton label="运行" :loading="running" @click="run" />
        </div>
        <pre v-if="output" :class="styles.result">{{ output }}</pre>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
