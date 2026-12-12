<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import * as editorApi from '@/http/ontology/editor'
import * as instancesApi from '@/http/ontology/instances'
import type { FunctionExecutionResult, FunctionParameter, ObjectRow } from '@/interfaces/ontology/model'
import type { GraphWorkspaceStore } from '../../store'
import TypeBadge from '../type-badge/index.vue'
import {
  closeButton,
  collectAllPages,
  functionNeedsInstance,
  functionReturnText,
  instanceLabel,
  parseNumberInput,
  propertyPreview,
  runtimeCapabilities,
  runtimeStage,
  withParameter,
} from './runtime-model'

defineOptions({ name: 'OntologyFunctionTester' })

const props = defineProps<{ store: GraphWorkspaceStore; initialFunctionId?: string }>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const open = ref(true)

/** 只有当前发布能执行函数；其余阶段只读查看函数定义、参数和可用实例（参考 FunctionTester.tsx:29,190-194）。 */
const capabilities = computed(() => runtimeCapabilities(runtimeStage(props.store.mode.value, props.store.isRuntime.value)))
const executionAllowed = computed(() => capabilities.value.canTestFunctions)

const functions = computed(() => props.store.structure.value.functions)
const functionId = ref(props.initialFunctionId || functions.value[0]?.id || '')
/** 下拉项「显示名 (函数类型)」（参考 FunctionTester.tsx:216-220）。 */
const functionItems = computed(() => functions.value.map((item) => ({ label: `${item.display_name || item.name} (${item.function_type})`, value: item.id })))
const current = computed(() => functions.value.find((item) => item.id === functionId.value))
const targetObjectType = computed(() => {
  const targetId = current.value?.target_object_type_id
  return targetId ? props.store.structure.value.objectTypes.find((type) => type.id === targetId) : undefined
})
const values = ref<Record<string, unknown>>({})
const instances = ref<ObjectRow[]>([])
const instanceId = ref<string | undefined>(undefined)
const instanceLoading = ref(false)
const running = ref(false)
const runError = ref('')
const result = ref<FunctionExecutionResult | null>(null)
/** 对象集函数的对象集大小：目标类型的实例总数。 */
const objectSetSize = ref<number | null>(null)

const needsInstance = computed(() => functionNeedsInstance(current.value?.function_type))
const instanceItems = computed(() => instances.value.map((row) => ({ label: instanceLabel(row, targetObjectType.value), value: row.id })))

let request = 0

/** 换函数时清空参数、结果和实例，再按函数类型取候选实例或对象集大小。 */
watch(
  functionId,
  async () => {
    const seq = ++request
    values.value = {}
    result.value = null
    runError.value = ''
    instanceId.value = undefined
    instances.value = []
    objectSetSize.value = null
    const fn = current.value
    const targetId = fn?.target_object_type_id
    if (!fn || !targetId) return
    if (capabilities.value.stage !== 'runtime') {
      const rows = (props.store.workspace.value?.instances ?? []).filter((row) => row.object_type_id === targetId)
      if (fn.function_type === 'object_set') objectSetSize.value = rows.length
      else if (needsInstance.value) {
        instances.value = rows
        instanceId.value = rows[0]?.id
      }
      return
    }
    const ontologyId = props.store.ontology.value?.id
    if (!ontologyId) return
    if (fn.function_type === 'object_set') {
      try {
        const page = await instancesApi.listObjects(ontologyId, { object_type_id: targetId, page: 1, page_size: 1 })
        if (seq === request) objectSetSize.value = page.total
      } catch {
        if (seq === request) objectSetSize.value = null
      }
      return
    }
    if (!needsInstance.value) return
    instanceLoading.value = true
    try {
      const all = await collectAllPages((page, pageSize) => instancesApi.listObjects(ontologyId, { object_type_id: targetId, page, page_size: pageSize }))
      if (seq !== request) return
      instances.value = all
      instanceId.value = all[0]?.id
    } catch {
      if (seq === request) instances.value = []
    } finally {
      if (seq === request) instanceLoading.value = false
    }
  },
  { immediate: true },
)

const selectedInstance = computed(() => instances.value.find((row) => row.id === instanceId.value))
const preview = computed(() => propertyPreview(selectedInstance.value?.properties))
const canRun = computed(() => executionAllowed.value && !running.value && (!needsInstance.value || Boolean(selectedInstance.value)))
const runLabel = computed(() => (running.value ? '执行中...' : executionAllowed.value ? '执行函数' : '当前状态不可执行'))

function setValue(parameter: FunctionParameter, value: unknown) {
  values.value = withParameter(values.value, parameter.name, value)
}

async function run() {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId || !functionId.value || !canRun.value) return
  running.value = true
  runError.value = ''
  result.value = null
  const start = performance.now()
  try {
    result.value = await editorApi.testFunction(ontologyId, functionId.value, {
      params: { ...values.value },
      object_instance_id: needsInstance.value ? instanceId.value : undefined,
    })
  } catch (error) {
    // 请求失败也按一次失败的执行展示，和后端返回 success=false 同一块
    result.value = {
      success: false,
      error: error instanceof Error ? error.message : '后端执行失败',
      duration_ms: Math.round(performance.now() - start),
      timestamp: new Date().toISOString(),
    }
  } finally {
    running.value = false
  }
}
</script>

<template>
  <USlideover
    v-model:open="open"
    title="函数测试器"
    side="right"
    :close="closeButton('关闭函数测试器')"
    :ui="{ content: 'sm:max-w-2xl' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #body>
      <p v-if="functions.length === 0" :class="styles.empty">暂无函数</p>
      <div v-else :class="styles.form">
        <section :class="styles.section">
          <label :class="styles.field">
            <span :class="styles.cell">选择函数</span>
            <USelect v-model="functionId" :items="functionItems" size="sm" />
          </label>
          <div v-if="current" :class="styles.badges">
            <UBadge :label="current.function_type" color="info" variant="subtle" size="xs" />
            <UBadge v-if="current.language === 'typescript'" label="TypeScript" color="primary" variant="subtle" size="xs" />
            <UBadge v-else-if="current.language === 'expression'" label="Expression" color="neutral" variant="subtle" size="xs" />
            <UBadge v-if="targetObjectType" :label="targetObjectType.display_name || targetObjectType.name" icon="i-lucide-box" color="neutral" variant="outline" size="xs" />
          </div>
          <p v-if="current?.description" :class="styles.hint">{{ current.description }}</p>
        </section>

        <section v-if="needsInstance" :class="styles.section">
          <div :class="styles.field">
            <span :class="styles.cell">目标对象实例</span>
            <p v-if="!instanceLoading && instanceItems.length === 0" :class="[styles.box, styles.tone]" data-tone="warning">
              暂无 {{ targetObjectType?.display_name || targetObjectType?.name || '' }} 实例
            </p>
            <USelectMenu
              v-else
              :model-value="instanceId"
              :items="instanceItems"
              value-key="value"
              size="sm"
              virtualize
              :loading="instanceLoading"
              aria-label="目标对象实例"
              @update:model-value="(value: string | undefined) => (instanceId = value ?? undefined)"
            />
          </div>
          <div v-if="preview.length" :class="styles.preview">
            <div v-for="item in preview" :key="item.key"><span :class="styles.previewKey">{{ item.key }}</span>: {{ item.value }}</div>
          </div>
        </section>

        <section v-if="current?.function_type === 'object_set'" :class="[styles.section, styles.stat]">
          <span>对象集大小</span>
          <UBadge :label="objectSetSize === null ? '—' : `${objectSetSize} 个对象`" color="neutral" variant="subtle" size="xs" />
        </section>

        <section v-if="current?.parameters.length" :class="styles.section">
          <h4 :class="styles.blockTitle">参数</h4>
          <div v-for="parameter in current.parameters" :key="parameter.id" :class="styles.field">
            <span :class="styles.paramLabel">
              {{ parameter.name }}
              <TypeBadge :type="parameter.type" />
              <span v-if="parameter.required" :class="styles.tone" data-tone="error">*</span>
            </span>
            <UInput
              v-if="parameter.type === 'number'"
              :model-value="values[parameter.name] === undefined ? '' : String(values[parameter.name])"
              type="number"
              size="sm"
              :placeholder="parameter.description || `输入${parameter.name}`"
              :aria-label="parameter.name"
              @update:model-value="(value) => setValue(parameter, parseNumberInput(value))"
            />
            <UCheckbox
              v-else-if="parameter.type === 'boolean'"
              :model-value="Boolean(values[parameter.name])"
              :label="values[parameter.name] ? 'true' : 'false'"
              size="sm"
              @update:model-value="(value) => setValue(parameter, value === true)"
            />
            <UInput
              v-else
              :model-value="values[parameter.name] === undefined ? '' : String(values[parameter.name])"
              size="sm"
              :class="styles.code"
              :placeholder="parameter.description || `输入${parameter.name}`"
              :aria-label="parameter.name"
              @update:model-value="(value) => setValue(parameter, String(value))"
            />
          </div>
        </section>

        <p v-if="runError" :class="styles.error">{{ runError }}</p>
        <UButton :label="runLabel" icon="i-lucide-play" block :loading="running" :disabled="!canRun" @click="run" />
        <div v-if="result" :class="styles.card" :data-tone="result.success ? 'success' : 'error'">
          <div :class="styles.cardHead">
            <UIcon :name="result.success ? 'i-lucide-circle-check' : 'i-lucide-circle-x'" :class="[styles.icon, styles.tone]" :data-tone="result.success ? 'success' : 'error'" />
            <span :class="[styles.cardTitle, styles.tone]" :data-tone="result.success ? 'success' : 'error'">{{ result.success ? '执行成功' : '执行失败' }}</span>
            <span v-if="result.duration_ms !== undefined && result.duration_ms !== null" :class="styles.cardAside">
              <UIcon name="i-lucide-clock" :class="styles.icon" />{{ result.duration_ms }}ms
            </span>
          </div>
          <div v-if="result.error" :class="[styles.errorItem, styles.code]">{{ result.error }}</div>
          <div v-if="result.result !== undefined" :class="styles.block">
            <h5 :class="styles.blockTitle">返回值：</h5>
            <pre :class="styles.pre">{{ functionReturnText(result.result) }}</pre>
          </div>
          <div v-if="result.logs?.length" :class="styles.block">
            <h5 :class="styles.blockTitle">执行日志：</h5>
            <div :class="styles.pre">
              <div v-for="(line, index) in result.logs" :key="index">{{ line }}</div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
