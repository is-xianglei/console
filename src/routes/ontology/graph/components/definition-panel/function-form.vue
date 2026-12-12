<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type {
  FunctionLanguage,
  FunctionParameter,
  FunctionReturnType,
  FunctionType,
  OntologyFunction,
  PropertyType,
} from '@/interfaces/ontology/model'
import { createFunctionParameter, defaultFunctionBody, normalizeName } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyFunctionForm' })

const props = defineProps<{ store: GraphWorkspaceStore; mode: 'create' | 'edit' }>()
const model = defineModel<OntologyFunction>({ required: true })
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const TYPE_ITEMS = [
  { label: '对象函数', value: 'object' },
  { label: '集合函数', value: 'object_set' },
  { label: '校验函数', value: 'action_validation' },
]
const LANGUAGE_ITEMS = [
  { label: 'expression（推荐）', value: 'expression' },
  { label: 'typescript', value: 'typescript' },
]
/** 返回类型照参考显示原始类型名；object_set、validation_result 是我们多出来的。 */
const RETURN_ITEMS: Array<{ label: string; value: FunctionReturnType }> = [
  { label: 'void (无返回值)', value: 'void' },
  ...(['string', 'number', 'boolean', 'date', 'datetime', 'array', 'object', 'object_set', 'validation_result'] as const).map((value) => ({
    label: value,
    value,
  })),
]
/** 函数参数类型（照参考 FunctionParameterEditor：原始类型名，没有引用类型）。 */
const PARAMETER_TYPES: PropertyType[] = ['string', 'number', 'boolean', 'date', 'datetime', 'array', 'object']
const parameterTypeItems = PARAMETER_TYPES.map((value) => ({ label: value, value }))
const CACHE_ITEMS = [
  { label: '不缓存', value: 'none' },
  { label: 'TTL 缓存', value: 'ttl' },
]
const objectItems = computed(() => props.store.structure.value.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })))
const actionItems = computed(() => props.store.structure.value.actions.map((item) => ({ label: item.display_name || item.name, value: item.id })))

/** 占位符必须是后端表达式引擎能跑的写法（AgentOS ontology/expression.py 不支持箭头函数、列表推导）。 */
const BODY_PLACEHOLDER: Record<FunctionLanguage, string> = {
  expression: '单个表达式，如 coalesce(object.price, 0) * 1.13',
  typescript: '在此编写 TypeScript 代码...',
}

const bindsObject = computed(() => model.value.function_type === 'object' || model.value.function_type === 'object_set')

function patch(update: Partial<OntologyFunction>) {
  model.value = { ...model.value, ...update }
}

/** 新建时切换类型或语言，函数体换成对应模板（照参考，只在新建时）。 */
function onType(value: FunctionType) {
  patch({
    function_type: value,
    ...(props.mode === 'create' ? { body: defaultFunctionBody(value, model.value.language) } : {}),
  })
}

function onLanguage(value: FunctionLanguage) {
  patch({
    language: value,
    ...(props.mode === 'create' ? { body: defaultFunctionBody(model.value.function_type, value) } : {}),
  })
}

function updateParameter(id: string, update: Partial<FunctionParameter>) {
  patch({ parameters: model.value.parameters.map((item) => (item.id === id ? { ...item, ...update } : item)) })
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="函数名称" required>
      <UInput
        :model-value="model.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="function_name"
        @update:model-value="(value) => patch({ name: normalizeName(String(value)) })"
      />
    </FieldRow>
    <FieldRow label="显示名称" required>
      <UInput
        :model-value="model.display_name"
        size="sm"
        :disabled="!editable"
        placeholder="函数显示名称"
        @update:model-value="(value) => patch({ display_name: String(value) })"
      />
    </FieldRow>
    <FieldRow label="描述">
      <UTextarea
        :model-value="model.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="描述这个函数的用途..."
        @update:model-value="(value) => patch({ description: String(value) })"
      />
    </FieldRow>
    <div :class="styles.field">
      <span :class="styles.fieldLabel">函数类型<span :class="styles.required" aria-hidden="true">*</span></span>
      <URadioGroup
        :model-value="model.function_type"
        :items="TYPE_ITEMS"
        variant="card"
        indicator="hidden"
        orientation="horizontal"
        size="sm"
        :ui="{ fieldset: 'grid grid-flow-col auto-cols-fr gap-1.5', item: 'justify-center p-2' }"
        :disabled="!editable"
        @update:model-value="(value) => onType(value as FunctionType)"
      />
    </div>
    <FieldRow v-if="bindsObject" label="绑定对象" required>
      <USelect
        :model-value="model.target_object_type_id || undefined"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择对象"
        @update:model-value="(value) => patch({ target_object_type_id: String(value) })"
      />
    </FieldRow>
    <FieldRow v-else label="绑定动作" required>
      <USelect
        :model-value="model.target_action_id || undefined"
        :items="actionItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择动作"
        @update:model-value="(value) => patch({ target_action_id: String(value) })"
      />
    </FieldRow>
    <FieldRow label="返回类型">
      <USelect
        :model-value="model.return_type"
        :items="RETURN_ITEMS"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ return_type: value as FunctionReturnType })"
      />
    </FieldRow>

    <div :class="styles.section">
      <div :class="styles.sectionHead">
        <span :class="styles.sectionTitle">参数列表</span>
        <UButton
          v-if="editable"
          icon="i-lucide-plus"
          label="添加参数"
          size="xs"
          color="primary"
          variant="ghost"
          @click="patch({ parameters: [...model.parameters, createFunctionParameter()] })"
        />
      </div>
      <p v-if="model.parameters.length === 0" :class="styles.emptyInline">无参数</p>
      <div v-else :class="styles.propList">
        <div v-for="(parameter, index) in model.parameters" :key="parameter.id" :class="styles.prop">
          <div :class="styles.propRow">
            <span :class="styles.indexTag">#{{ index + 1 }}</span>
            <UInput
              :model-value="parameter.name"
              :class="[styles.grow, styles.mono]"
              size="sm"
              :disabled="!editable"
              placeholder="param_name"
              @update:model-value="(value) => updateParameter(parameter.id, { name: normalizeName(String(value)) })"
            />
            <USelect
              :model-value="parameter.type as PropertyType"
              :items="parameterTypeItems"
              :class="[styles.miniSelect, styles.mono]"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => updateParameter(parameter.id, { type: value as PropertyType })"
            />
            <UCheckbox
              :model-value="parameter.required"
              size="sm"
              label="必填"
              :disabled="!editable"
              @update:model-value="(value) => updateParameter(parameter.id, { required: Boolean(value) })"
            />
            <button
              v-if="editable"
              type="button"
              :class="styles.iconButton"
              aria-label="删除参数"
              @click="patch({ parameters: model.parameters.filter((item) => item.id !== parameter.id) })"
            >
              <i class="icon icon-trash-2" />
            </button>
          </div>
          <UInput
            :model-value="parameter.description ?? ''"
            size="sm"
            :disabled="!editable"
            placeholder="参数描述..."
            @update:model-value="(value) => updateParameter(parameter.id, { description: String(value) })"
          />
        </div>
      </div>
    </div>

    <div :class="styles.field">
      <span :class="styles.fieldLabel">执行语言</span>
      <URadioGroup
        :model-value="model.language"
        :items="LANGUAGE_ITEMS"
        variant="card"
        indicator="hidden"
        orientation="horizontal"
        size="sm"
        :ui="{ fieldset: 'grid grid-flow-col auto-cols-fr gap-1.5', item: 'justify-center p-2' }"
        :disabled="!editable"
        @update:model-value="(value) => onLanguage(value as FunctionLanguage)"
      />
    </div>
    <FieldRow :label="`函数体 (${model.language === 'expression' ? '单个表达式' : 'TypeScript'})`">
      <UTextarea
        :model-value="model.body"
        :class="styles.code"
        size="sm"
        :rows="8"
        :disabled="!editable"
        :placeholder="BODY_PLACEHOLDER[model.language] ?? BODY_PLACEHOLDER.expression"
        @update:model-value="(value) => patch({ body: String(value) })"
      />
    </FieldRow>

    <div :class="styles.field">
      <span :class="styles.fieldLabel">缓存策略</span>
      <URadioGroup
        :model-value="model.cache_strategy === 'ttl' ? 'ttl' : 'none'"
        :items="CACHE_ITEMS"
        variant="card"
        indicator="hidden"
        orientation="horizontal"
        size="sm"
        :ui="{ fieldset: 'grid grid-flow-col auto-cols-fr gap-1.5', item: 'justify-center p-2' }"
        :disabled="!editable"
        @update:model-value="(value) => patch({ cache_strategy: value === 'ttl' ? 'ttl' : 'none', cache_ttl: model.cache_ttl ?? 60 })"
      />
      <div v-if="model.cache_strategy === 'ttl'" :class="styles.propRow">
        <UInputNumber
          :model-value="model.cache_ttl ?? 60"
          :min="1"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => patch({ cache_ttl: Number(value) || 60 })"
        />
        <span :class="styles.unit">秒</span>
      </div>
    </div>

    <div :class="styles.checks">
      <USwitch
        :model-value="model.enabled"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ enabled: Boolean(value) })"
      />
      <span>启用</span>
    </div>
  </div>
</template>

<style module src="./panel.module.css"></style>
