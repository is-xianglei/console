<script setup lang="ts">
import { ref } from 'vue'
import type { ActionParameter, OntologyAction, OntologyProperty, SentinelParameterBinding } from '@/interfaces/ontology/model'
import {
  coerceSentinelConstant,
  isInvalidNumericConstant,
  parseSentinelPropertyTemplate,
  SENTINEL_EVENT_PROPERTIES,
  sentinelConstantText,
  sentinelEventProperty,
  sentinelParameterMode,
  sentinelParameterOptions,
  sentinelPropertyTemplate,
  type SentinelParameterMode,
} from '../../sentinel-compiler'
import type { SentinelDraft } from '../../sentinel-draft'

defineOptions({ name: 'OntologySentinelActionBindings' })

const props = defineProps<{
  draft: SentinelDraft
  actions: OntologyAction[]
  propertiesOf: (objectTypeId: string) => OntologyProperty[]
  subjectLabel: (alias: string) => string
}>()
const emit = defineEmits<{ 'update:draft': [draft: SentinelDraft] }>()

// 「命中对象属性」与「字符串模板」存下来都是 {{…}} 字符串，「主对象实例 ID」「事件上下文」存成对象（照参考 sourceType）；
// 本次编辑里用户显式选的来源记在这里，重新打开时再按存储值推断
const chosenModes = ref<Record<string, SentinelParameterMode>>({})
const modeKey = (actionId: string, name: string) => `${actionId}\u0000${name}`

const MODE_ITEMS = [
  { label: '不传此参数', value: 'default' },
  { label: '取命中对象属性', value: 'property' },
  { label: '固定值', value: 'constant' },
  { label: '主对象实例 ID', value: 'primary_id' },
  { label: '事件上下文', value: 'event' },
  { label: '字符串模板', value: 'template' },
]
const BOOL_ITEMS = [
  { label: '是', value: 'true' },
  { label: '否', value: 'false' },
]

const specOf = (actionId: string, name: string) => props.draft.actionParameters[actionId]?.[name]
const isBool = (parameter: ActionParameter) => String(parameter.type).toLowerCase().includes('bool')

function modeOf(actionId: string, parameter: ActionParameter): SentinelParameterMode {
  return (
    chosenModes.value[modeKey(actionId, parameter.name)] ??
    sentinelParameterMode(
      specOf(actionId, parameter.name),
      props.draft.bindings.map((binding) => binding.alias),
    )
  )
}

function setActionParameter(actionId: string, name: string, value: SentinelParameterBinding | undefined) {
  const actionParameters = { ...props.draft.actionParameters }
  const params = { ...(actionParameters[actionId] ?? {}) }
  if (value === undefined) delete params[name]
  else params[name] = value
  if (Object.keys(params).length > 0) actionParameters[actionId] = params
  else delete actionParameters[actionId]
  emit('update:draft', { ...props.draft, actionParameters })
}

function toggleAction(actionId: string, checked: boolean) {
  const selected = new Set(props.draft.actionIds)
  const actionParameters = { ...props.draft.actionParameters }
  if (checked) selected.add(actionId)
  else {
    selected.delete(actionId)
    delete actionParameters[actionId]
  }
  emit('update:draft', { ...props.draft, actionIds: [...selected], actionParameters })
}

function defaultAlias() {
  return props.draft.primaryAlias || props.draft.bindings[0]?.alias || 'a'
}

function firstProperty(alias: string): string | undefined {
  const binding = props.draft.bindings.find((item) => item.alias === alias)
  return props.propertiesOf(binding?.object_type_id ?? '')[0]?.name
}

function setMode(actionId: string, parameter: ActionParameter, next: SentinelParameterMode) {
  chosenModes.value = { ...chosenModes.value, [modeKey(actionId, parameter.name)]: next }
  const alias = defaultAlias()
  if (next === 'default') {
    setActionParameter(actionId, parameter.name, undefined)
  } else if (next === 'property') {
    const property = firstProperty(alias)
    setActionParameter(actionId, parameter.name, property ? (sentinelPropertyTemplate(alias, property) ?? undefined) : undefined)
  } else if (next === 'template') {
    setActionParameter(actionId, parameter.name, sentinelPropertyTemplate(alias, firstProperty(alias) ?? 'property') ?? `{{${alias}.property}}`)
  } else if (next === 'primary_id') {
    setActionParameter(actionId, parameter.name, { source_type: 'primary_id' })
  } else if (next === 'event') {
    setActionParameter(actionId, parameter.name, { source_type: 'event', property: 'edge' })
  } else if (next === 'constant') {
    setActionParameter(actionId, parameter.name, (parameter.default_value as SentinelParameterBinding | undefined) ?? (isBool(parameter) ? false : ''))
  }
}

function propertyItems() {
  return props.draft.bindings.flatMap((binding) =>
    props
      .propertiesOf(binding.object_type_id)
      .filter((property) => sentinelPropertyTemplate(binding.alias, property.name) !== null)
      .map((property) => ({
        label: `${props.subjectLabel(binding.alias)} · ${property.display_name || property.name}`,
        value: JSON.stringify([binding.alias, property.name]),
      })),
  )
}

function propertySelection(actionId: string, name: string): string | undefined {
  const spec = specOf(actionId, name)
  const ref_ = typeof spec === 'string' ? parseSentinelPropertyTemplate(spec) : null
  return ref_ ? JSON.stringify([ref_.alias, ref_.property]) : undefined
}

function onProperty(actionId: string, name: string, encoded: string) {
  const [alias, property] = JSON.parse(encoded) as [string, string]
  setActionParameter(actionId, name, sentinelPropertyTemplate(alias, property) ?? undefined)
}

function optionItems(parameter: ActionParameter) {
  return sentinelParameterOptions(parameter).map((option) => ({ label: option.label, value: JSON.stringify(option.value) ?? 'null' }))
}

function optionSelection(actionId: string, parameter: ActionParameter): string | undefined {
  const encoded = JSON.stringify(specOf(actionId, parameter.name)) ?? 'null'
  return optionItems(parameter).some((item) => item.value === encoded) ? encoded : undefined
}
</script>

<template>
  <section :class="$style.section">
    <span :class="$style.sectionTitle">命中后执行的动作</span>
    <div v-for="action in actions" :key="action.id" :class="$style.action">
      <UCheckbox
        :model-value="draft.actionIds.includes(action.id)"
        :label="action.display_name || action.name"
        size="sm"
        @update:model-value="(value) => toggleAction(action.id, Boolean(value))"
      />
      <div v-if="draft.actionIds.includes(action.id) && (action.parameters ?? []).length > 0" :class="$style.params">
        <div v-for="parameter in action.parameters ?? []" :key="parameter.id || parameter.name" :class="$style.param">
          <div :class="$style.paramHead">
            <span>
              {{ parameter.display_name || parameter.name }}<span v-if="parameter.required" :class="$style.required">*</span>
            </span>
            <USelect
              :model-value="modeOf(action.id, parameter)"
              :items="MODE_ITEMS"
              size="xs"
              :class="$style.wLg"
              @update:model-value="(value) => setMode(action.id, parameter, value as SentinelParameterMode)"
            />
          </div>

          <USelect
            v-if="modeOf(action.id, parameter) === 'property'"
            :model-value="propertySelection(action.id, parameter.name)"
            :items="propertyItems()"
            size="sm"
            @update:model-value="(value) => onProperty(action.id, parameter.name, String(value))"
          />

          <USelect
            v-else-if="modeOf(action.id, parameter) === 'event'"
            :model-value="sentinelEventProperty(specOf(action.id, parameter.name))"
            :items="[...SENTINEL_EVENT_PROPERTIES]"
            size="sm"
            @update:model-value="(value) => setActionParameter(action.id, parameter.name, { source_type: 'event', property: String(value) })"
          />

          <UInput
            v-else-if="modeOf(action.id, parameter) === 'template'"
            :model-value="typeof specOf(action.id, parameter.name) === 'string' ? String(specOf(action.id, parameter.name)) : ''"
            :class="$style.mono"
            size="sm"
            :placeholder="`如 {{${draft.primaryAlias}.property}}`"
            @update:model-value="(value) => setActionParameter(action.id, parameter.name, String(value))"
          />

          <template v-else-if="modeOf(action.id, parameter) === 'constant'">
            <USelect
              v-if="optionItems(parameter).length > 0"
              :model-value="optionSelection(action.id, parameter)"
              :items="optionItems(parameter)"
              size="sm"
              @update:model-value="(value) => setActionParameter(action.id, parameter.name, JSON.parse(String(value)) as SentinelParameterBinding)"
            />
            <USelect
              v-else-if="isBool(parameter)"
              :model-value="String(specOf(action.id, parameter.name) ?? false)"
              :items="BOOL_ITEMS"
              size="sm"
              @update:model-value="(value) => setActionParameter(action.id, parameter.name, value === 'true')"
            />
            <UInput
              v-else
              :model-value="sentinelConstantText(specOf(action.id, parameter.name))"
              size="sm"
              :placeholder="`输入${parameter.display_name || parameter.name}`"
              @update:model-value="(value) => setActionParameter(action.id, parameter.name, coerceSentinelConstant(String(value), parameter.type))"
            />
          </template>

          <p v-if="modeOf(action.id, parameter) === 'constant' && isInvalidNumericConstant(specOf(action.id, parameter.name), parameter.type)" :class="$style.errorText">
            数值格式无效；请输入不带千位分隔符的有限数字。
          </p>
          <p v-if="modeOf(action.id, parameter) === 'default' && parameter.required" :class="$style.errorText">必填参数尚未绑定；正式执行会被阻断。</p>
        </div>
      </div>
    </div>
    <span v-if="actions.length === 0" :class="$style.word">本体里还没有动作</span>
  </section>
</template>

<style module src="./index.module.css"></style>
