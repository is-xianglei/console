<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type {
  FunctionLanguage,
  FunctionReturnType,
  FunctionType,
  OntologyFunction,
} from '@/interfaces/ontology/model'
import { sanitizeIdentifier } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyFunctionForm' })

const props = defineProps<{ store: GraphWorkspaceStore; fn: OntologyFunction }>()
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const TYPE_ITEMS = [
  { label: '对象函数', value: 'object' },
  { label: '集合函数', value: 'object_set' },
  { label: '校验函数', value: 'action_validation' },
]
const LANGUAGE_ITEMS = [
  { label: '表达式', value: 'expression' },
  { label: 'TypeScript', value: 'typescript' },
]
const RETURN_ITEMS: Array<{ label: string; value: FunctionReturnType }> = [
  { label: '字符串', value: 'string' },
  { label: '数字', value: 'number' },
  { label: '布尔', value: 'boolean' },
  { label: '日期', value: 'date' },
  { label: '日期时间', value: 'datetime' },
  { label: '数组', value: 'array' },
  { label: '对象', value: 'object' },
  { label: '集合', value: 'object_set' },
  { label: '无返回', value: 'void' },
  { label: '校验结果', value: 'validation_result' },
]
const objectItems = computed(() => props.store.structure.value.objectTypes.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const actionItems = computed(() => props.store.structure.value.actions.map((item) => ({ label: item.displayName || item.name, value: item.id })))

const BODY_HINT: Record<FunctionType, string> = {
  object: 'object.health * 0.8',
  object_set: 'objects.filter(o => o.status == "running").length',
  action_validation: 'params.quantity <= 10',
}

function patch(update: Partial<OntologyFunction>, field: string) {
  props.store.patchFunction(props.fn.id, update, `fn:${props.fn.id}:${field}`)
}

function onType(value: FunctionType) {
  patch(
    {
      functionType: value,
      targetObjectTypeId: value === 'action_validation' ? undefined : props.fn.targetObjectTypeId,
      targetActionId: value === 'action_validation' ? props.fn.targetActionId : undefined,
    },
    'functionType',
  )
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="名称" required>
      <UInput
        :model-value="fn.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="function_name"
        @update:model-value="(value) => patch({ name: sanitizeIdentifier(String(value)) }, 'name')"
      />
    </FieldRow>
    <FieldRow label="显示名" required>
      <UInput
        :model-value="fn.displayName"
        size="sm"
        :disabled="!editable"
        placeholder="函数显示名称"
        @update:model-value="(value) => patch({ displayName: String(value) }, 'displayName')"
      />
    </FieldRow>
    <FieldRow label="描述">
      <UTextarea
        :model-value="fn.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="算什么、用在哪"
        @update:model-value="(value) => patch({ description: String(value) }, 'description')"
      />
    </FieldRow>
    <div :class="styles.row2">
      <FieldRow label="类型">
        <USelect
          :model-value="fn.functionType"
          :items="TYPE_ITEMS"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => onType(value as FunctionType)"
        />
      </FieldRow>
      <FieldRow label="返回类型">
        <USelect
          :model-value="fn.returnType"
          :items="RETURN_ITEMS"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => patch({ returnType: value as FunctionReturnType }, 'returnType')"
        />
      </FieldRow>
    </div>
    <FieldRow v-if="fn.functionType !== 'action_validation'" label="绑定对象">
      <USelect
        :model-value="fn.targetObjectTypeId"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        placeholder="不限定"
        @update:model-value="(value) => patch({ targetObjectTypeId: value ? String(value) : undefined }, 'targetObjectTypeId')"
      />
    </FieldRow>
    <FieldRow v-else label="绑定动作">
      <USelect
        :model-value="fn.targetActionId"
        :items="actionItems"
        size="sm"
        :disabled="!editable"
        placeholder="不限定"
        @update:model-value="(value) => patch({ targetActionId: value ? String(value) : undefined }, 'targetActionId')"
      />
    </FieldRow>
    <div :class="styles.row2">
      <FieldRow label="写法">
        <USelect
          :model-value="fn.language"
          :items="LANGUAGE_ITEMS"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => patch({ language: value as FunctionLanguage }, 'language')"
        />
      </FieldRow>
      <div :class="styles.checks" style="align-items: flex-end; padding-bottom: 6px">
        <USwitch
          :model-value="fn.enabled"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => patch({ enabled: Boolean(value) }, 'enabled')"
        />
        <span>启用</span>
      </div>
    </div>
    <FieldRow :label="fn.language === 'expression' ? '表达式' : '代码'">
      <UTextarea
        :model-value="fn.body"
        :class="styles.code"
        size="sm"
        :rows="6"
        :disabled="!editable"
        :placeholder="BODY_HINT[fn.functionType]"
        @update:model-value="(value) => patch({ body: String(value) }, 'body')"
      />
    </FieldRow>
  </div>
</template>

<style module src="./panel.module.css"></style>
