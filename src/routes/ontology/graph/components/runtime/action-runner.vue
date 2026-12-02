<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import * as editorApi from '@/http/ontology/editor'
import * as instancesApi from '@/http/ontology/instances'
import type { ActionExecutionLog, ActionParameter, ObjectRow } from '@/interfaces/ontology/model'
import type { GraphWorkspaceStore } from '../../store'
import {
  actionLogErrors,
  actionResultMeta,
  booleanOptionOf,
  BOOLEAN_PARAMETER_ITEMS,
  closeButton,
  collectAllPages,
  effectIcon,
  instanceLabel,
  parseBooleanOption,
  parseNumberInput,
  runtimeCapabilities,
  runtimeStage,
  withParameter,
} from './runtime-model'

defineOptions({ name: 'OntologyActionRunner' })

const props = defineProps<{
  store: GraphWorkspaceStore
  initialActionId?: string
  initialInstanceId?: string
}>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const open = ref(true)

/** 只有当前发布能模拟或真实执行；其余阶段只读查看动作定义（参考 ActionRunner.tsx:43,194-198）。 */
const capabilities = computed(() => runtimeCapabilities(runtimeStage(props.store.mode.value, props.store.isRuntime.value)))
const executionAllowed = computed(() => capabilities.value.canRunActions)

const actions = computed(() => props.store.structure.value.actions)
const objectTypes = computed(() => props.store.structure.value.objectTypes)
/** 带着指定动作打开时不显示动作下拉；不带时默认不选（参考 ActionRunner.tsx:200-223）。 */
const fixedAction = Boolean(props.initialActionId)
const actionId = ref<string | undefined>(props.initialActionId || undefined)
const action = computed(() => actions.value.find((item) => item.id === actionId.value))
const objectType = computed(() => objectTypes.value.find((item) => item.id === action.value?.object_type_id))
const objectTypeName = (id: string) => {
  const item = objectTypes.value.find((type) => type.id === id)
  return item ? item.display_name || item.name : ''
}
const actionItems = computed(() =>
  actions.value.map((item) => ({ label: `${item.display_name || item.name} (${objectTypeName(item.object_type_id)})`, value: item.id })),
)

const instances = ref<ObjectRow[]>([])
/** 目标实例可选，默认不选（参考 ActionRunner.tsx:235-256）。 */
const instanceId = ref<string | undefined>(props.initialInstanceId || undefined)
const instanceLoading = ref(false)
const values = ref<Record<string, unknown>>({})
/** 正在跑的是模拟执行还是真实执行，两个按钮各自显示加载。 */
const running = ref<'dry' | 'real' | null>(null)
const runError = ref('')
const result = ref<ActionExecutionLog | null>(null)

const instanceItems = computed(() => instances.value.map((row) => ({ label: instanceLabel(row, objectType.value), value: row.id })))

let instanceRequest = 0

/** 候选实例取该类型的全部实例：当前发布逐页拉正式实例，其余阶段用版本工作区里的实例。 */
async function loadInstances() {
  const seq = ++instanceRequest
  const current = action.value
  if (!current) {
    instances.value = []
    return
  }
  if (capabilities.value.stage !== 'runtime') {
    instances.value = (props.store.workspace.value?.instances ?? []).filter((row) => row.object_type_id === current.object_type_id)
    return
  }
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId) return
  instanceLoading.value = true
  try {
    const all = await collectAllPages((page, pageSize) =>
      instancesApi.listObjects(ontologyId, { object_type_id: current.object_type_id, page, page_size: pageSize }),
    )
    if (seq === instanceRequest) instances.value = all
  } catch {
    if (seq === instanceRequest) instances.value = []
  } finally {
    if (seq === instanceRequest) instanceLoading.value = false
  }
}

let firstLoad = true
watch(
  actionId,
  () => {
    result.value = null
    runError.value = ''
    values.value = {}
    // 首次进入保留外部带进来的实例（如从实例浏览点「执行动作」），之后切换动作才清空
    if (!firstLoad) instanceId.value = undefined
    firstLoad = false
    void loadInstances()
  },
  { immediate: true },
)

function setValue(parameter: ActionParameter, value: unknown) {
  values.value = withParameter(values.value, parameter.name, value)
}

/** 枚举下拉的值按参数类型还原，数字参数提交数字。 */
function onOption(parameter: ActionParameter, value: string) {
  setValue(parameter, parameter.type === 'number' ? parseNumberInput(value) : value)
}

function optionItems(parameter: ActionParameter) {
  return (parameter.options ?? []).map((option) =>
    typeof option === 'object' && option !== null ? { label: String(option.label), value: String(option.value) } : { label: String(option), value: String(option) },
  )
}

async function run(dryRun: boolean) {
  const ontologyId = props.store.ontology.value?.id
  const current = action.value
  if (!ontologyId || !current || running.value || !executionAllowed.value) return
  running.value = dryRun ? 'dry' : 'real'
  runError.value = ''
  result.value = null
  try {
    result.value = await editorApi.runAction(ontologyId, current.id, {
      target_instance_id: instanceId.value || undefined,
      // 拆一层普通对象再提交，不把 ref 里的响应式代理带进请求体
      parameters: { ...values.value },
      dry_run: dryRun,
    })
    // 真实执行改了后端数据：重新拉候选实例，下拉里的主键/属性与后端一致
    if (!dryRun) await loadInstances()
  } catch (error) {
    runError.value = error instanceof Error ? error.message : '后端执行失败'
  } finally {
    running.value = null
  }
}

const enabledRuleCount = computed(() => (action.value?.rules ?? []).filter((rule) => rule.enabled).length)
const resultMeta = computed(() => (result.value ? actionResultMeta(result.value.status) : null))
const resultErrors = computed(() => (result.value ? actionLogErrors(result.value) : []))
const runLabel = computed(() => (running.value === 'real' ? '后端执行中…' : executionAllowed.value ? '执行动作' : '当前状态不可执行'))
/** 标题下的「动作 · 对象」（参考 ActionRunner.tsx:180-181），带着指定动作打开时没有下拉，靠它看出是哪个动作。 */
const subtitle = computed(() => (action.value ? `${action.value.display_name || action.value.name} · ${objectTypeName(action.value.object_type_id)}` : undefined))
</script>

<template>
  <USlideover
    v-model:open="open"
    title="动作执行器"
    :description="subtitle"
    side="right"
    :close="closeButton('关闭动作执行器')"
    :ui="{ content: 'sm:max-w-2xl' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #body>
      <div :class="styles.form">
        <label v-if="!fixedAction" :class="styles.field">
          <span :class="styles.cell">选择动作</span>
          <USelect v-model="actionId" :items="actionItems" placeholder="选择要执行的动作" size="sm" />
        </label>

        <template v-if="action">
          <p v-if="action.description" :class="styles.box">{{ action.description }}</p>

          <label v-if="instanceLoading || instanceItems.length > 0" :class="styles.field">
            <span :class="styles.cell">操作实例（{{ objectType?.display_name || objectType?.name }}）</span>
            <USelectMenu
              v-model="instanceId"
              :items="instanceItems"
              value-key="value"
              size="sm"
              clear
              virtualize
              :loading="instanceLoading"
              placeholder="选择要操作的实例（可选，用于 update 类动作）"
            />
          </label>

          <div v-if="action.parameters.length" :class="styles.params">
            <h4 :class="[styles.blockTitle, styles.inline]"><UIcon name="i-lucide-box" :class="[styles.icon, styles.tone]" data-tone="warning" />参数填写</h4>
            <label v-for="parameter in action.parameters" :key="parameter.id" :class="styles.field">
              <span :class="styles.paramLabel">
                {{ parameter.name }}<span :class="styles.paramType">({{ parameter.type }})</span><span v-if="parameter.required" :class="styles.tone" data-tone="error">*</span>
              </span>
              <USelect
                v-if="parameter.options?.length"
                :model-value="values[parameter.name] === undefined ? undefined : String(values[parameter.name])"
                :items="optionItems(parameter)"
                size="sm"
                @update:model-value="(value) => onOption(parameter, String(value))"
              />
              <USelect
                v-else-if="parameter.type === 'boolean'"
                :model-value="booleanOptionOf(values[parameter.name])"
                :items="BOOLEAN_PARAMETER_ITEMS"
                size="sm"
                @update:model-value="(value) => setValue(parameter, parseBooleanOption(String(value)))"
              />
              <UInput
                v-else-if="parameter.type === 'number'"
                :model-value="values[parameter.name] === undefined ? '' : String(values[parameter.name])"
                type="number"
                size="sm"
                :placeholder="`输入 ${parameter.name}`"
                @update:model-value="(value) => setValue(parameter, parseNumberInput(value))"
              />
              <UInput
                v-else
                :model-value="values[parameter.name] === undefined || values[parameter.name] === null ? '' : String(values[parameter.name])"
                size="sm"
                :placeholder="`输入 ${parameter.name}`"
                @update:model-value="(value) => setValue(parameter, String(value))"
              />
            </label>
          </div>

          <div v-if="action.rules?.length" :class="[styles.box, styles.block]">
            <h4 :class="styles.blockTitle">执行规则 ({{ enabledRuleCount }} 条启用)</h4>
            <div v-for="rule in action.rules" :key="rule.id" :class="[styles.line, !rule.enabled && styles.struck]">
              <UIcon :name="effectIcon(rule.type).icon" :class="[styles.icon, styles.tone]" :data-tone="effectIcon(rule.type).tone" />
              <span>{{ rule.name }}</span>
            </div>
          </div>

          <UAlert v-if="runError" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="runError" />

          <div :class="styles.actions">
            <UButton
              label="模拟执行（不修改数据）"
              icon="i-lucide-refresh-cw"
              color="neutral"
              variant="outline"
              :loading="running === 'dry'"
              :disabled="!executionAllowed || running !== null"
              @click="run(true)"
            />
            <UButton
              :label="runLabel"
              icon="i-lucide-play"
              :loading="running === 'real'"
              :disabled="!executionAllowed || running !== null"
              @click="run(false)"
            />
          </div>

          <div v-if="result && resultMeta" :class="styles.card" :data-tone="resultMeta.tone">
            <div :class="styles.cardHead">
              <UIcon :name="resultMeta.icon" :class="[styles.icon, styles.tone]" :data-tone="resultMeta.tone" />
              <span :class="[styles.cardTitle, styles.tone]" :data-tone="resultMeta.tone">{{ resultMeta.label }}</span>
              <span v-if="result.duration_ms !== undefined && result.duration_ms !== null" :class="styles.cardAside">{{ result.duration_ms }}ms</span>
            </div>
            <p v-if="result.status === 'pending'" :class="[styles.hint, styles.tone]" data-tone="info">
              该动作开启了人工审批（requires approval）。请到「运行历史」面板的待审批区批准或拒绝——批准/拒绝都会记录为决策事实。
            </p>

            <div v-if="result.effects?.length" :class="styles.block">
              <h5 :class="styles.blockTitle">执行效果（{{ result.effects.length }} 项）</h5>
              <div v-for="(effect, index) in result.effects" :key="index" :class="[styles.line, styles.effect]">
                <UIcon :name="effectIcon(effect.type).icon" :class="[styles.icon, styles.tone]" :data-tone="effectIcon(effect.type).tone" />
                <span :class="styles.effectText" :title="effect.description">{{ effect.description }}</span>
                <span v-if="effect.target_object_type_id" :class="styles.effectType">{{ store.labelOf(effect.target_object_type_id) }}</span>
              </div>
            </div>

            <div v-if="resultErrors.length" :class="styles.block">
              <h5 :class="styles.blockTitle" data-tone="error">错误</h5>
              <div v-for="(message, index) in resultErrors" :key="index" :class="styles.errorItem">{{ message }}</div>
            </div>
          </div>
        </template>

        <p v-else :class="styles.empty">请从上方选择一个动作开始执行</p>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
