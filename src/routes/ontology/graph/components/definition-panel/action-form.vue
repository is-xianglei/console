<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type {
  ActionParameter,
  ActionRule,
  ActionRuleType,
  OntologyAction,
  PropertyType,
} from '@/interfaces/ontology/model'
import { createParameter, createRule, RULE_TYPE_LABEL, sanitizeIdentifier } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { PROPERTY_TYPE_LABEL } from '../../types'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyActionForm' })

const props = defineProps<{ store: GraphWorkspaceStore; action: OntologyAction }>()
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const objectItems = computed(() => props.store.structure.value.objectTypes.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const linkItems = computed(() => props.store.structure.value.linkTypes.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const validationFunctions = computed(() => props.store.structure.value.functions.filter((item) => item.functionType === 'action_validation'))
const validationItems = computed(() => validationFunctions.value.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const allFunctions = computed(() => props.store.structure.value.functions.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const typeItems = (Object.keys(PROPERTY_TYPE_LABEL) as PropertyType[]).map((value) => ({ label: PROPERTY_TYPE_LABEL[value], value }))
const ruleTypeItems = (Object.keys(RULE_TYPE_LABEL) as ActionRuleType[]).map((value) => ({
  label: RULE_TYPE_LABEL[value],
  value,
}))

function patch(update: Partial<OntologyAction>, field: string) {
  props.store.patchAction(props.action.id, update, `action:${props.action.id}:${field}`)
}

function updateParameter(id: string, update: Partial<ActionParameter>, field: string) {
  patch({ parameters: props.action.parameters.map((item) => (item.id === id ? { ...item, ...update } : item)) }, `param:${id}:${field}`)
}

function updateRule(id: string, update: Partial<ActionRule>, field: string) {
  patch({ rules: props.action.rules.map((item) => (item.id === id ? { ...item, ...update } : item)) }, `rule:${id}:${field}`)
}

/** 规则配置只开放最常用的字段，复杂配置留给后端编辑；改结构时不会静默丢字段。 */
function updateConfig(rule: ActionRule, key: string, value: unknown) {
  updateRule(rule.id, { config: { ...rule.config, [key]: value } as ActionRule['config'] }, `config:${key}`)
}

function configOf(rule: ActionRule): Record<string, unknown> {
  return rule.config as unknown as Record<string, unknown>
}

function addRule(type: ActionRuleType) {
  patch({ rules: [...props.action.rules, createRule(type, props.action.rules)] }, 'rules')
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="名称" required>
      <UInput
        :model-value="action.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="action_name"
        @update:model-value="(value) => patch({ name: sanitizeIdentifier(String(value)) }, 'name')"
      />
    </FieldRow>
    <FieldRow label="显示名" required>
      <UInput
        :model-value="action.displayName"
        size="sm"
        :disabled="!editable"
        placeholder="动作显示名称"
        @update:model-value="(value) => patch({ displayName: String(value) }, 'displayName')"
      />
    </FieldRow>
    <FieldRow label="描述">
      <UTextarea
        :model-value="action.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="做什么、什么时候用"
        @update:model-value="(value) => patch({ description: String(value) }, 'description')"
      />
    </FieldRow>
    <FieldRow label="绑定对象" required>
      <USelect
        :model-value="action.objectTypeId"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ objectTypeId: String(value) }, 'objectTypeId')"
      />
    </FieldRow>
    <div :class="styles.checks">
      <USwitch
        :model-value="action.requiresApproval"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ requiresApproval: Boolean(value) }, 'requiresApproval')"
      />
      <span>需人工审批</span>
    </div>
    <FieldRow label="校验函数">
      <USelect
        :model-value="action.validationFunctionId"
        :items="validationItems"
        size="sm"
        :disabled="!editable"
        placeholder="不校验"
        @update:model-value="(value) => patch({ validationFunctionId: value ? String(value) : undefined }, 'validationFunctionId')"
      />
    </FieldRow>

    <div :class="styles.section">
      <div :class="styles.sectionHead">
        <span :class="styles.sectionTitle">参数</span>
        <UButton
          v-if="editable"
          icon="i-lucide-plus"
          label="添加"
          size="xs"
          color="neutral"
          variant="ghost"
          @click="patch({ parameters: [...action.parameters, createParameter(action.parameters)] }, 'parameters')"
        />
      </div>
      <p v-if="action.parameters.length === 0" :class="styles.emptyInline">无参数</p>
      <div v-else :class="styles.propList">
        <div v-for="parameter in action.parameters" :key="parameter.id" :class="styles.prop">
          <div :class="styles.propRow">
            <UInput
              :model-value="parameter.name"
              :class="[styles.grow, styles.mono]"
              size="sm"
              :disabled="!editable"
              placeholder="参数标识"
              @update:model-value="(value) => updateParameter(parameter.id, { name: sanitizeIdentifier(String(value)) }, 'name')"
            />
            <UInput
              :model-value="parameter.displayName ?? ''"
              :class="styles.grow"
              size="sm"
              :disabled="!editable"
              placeholder="显示名称"
              @update:model-value="(value) => updateParameter(parameter.id, { displayName: String(value) }, 'displayName')"
            />
            <button
              v-if="editable"
              type="button"
              :class="styles.iconButton"
              aria-label="删除参数"
              @click="patch({ parameters: action.parameters.filter((item) => item.id !== parameter.id) }, 'parameters')"
            >
              <i class="icon icon-trash-2" />
            </button>
          </div>
          <div :class="styles.propRow">
            <USelect
              :model-value="parameter.type"
              :items="typeItems"
              :class="styles.miniSelect"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => updateParameter(parameter.id, { type: value as PropertyType }, 'type')"
            />
            <UCheckbox
              :model-value="parameter.required"
              size="sm"
              label="必填"
              :disabled="!editable"
              @update:model-value="(value) => updateParameter(parameter.id, { required: Boolean(value) }, 'required')"
            />
          </div>
        </div>
      </div>
    </div>

    <div :class="styles.section">
      <div :class="styles.sectionHead">
        <span :class="styles.sectionTitle">规则</span>
        <UDropdownMenu
          v-if="editable"
          :items="[ruleTypeItems.map((item) => ({ label: item.label, onSelect: () => addRule(item.value as ActionRuleType) }))]"
        >
          <UButton icon="i-lucide-plus" label="添加" size="xs" color="neutral" variant="ghost" />
        </UDropdownMenu>
      </div>
      <p v-if="action.rules.length === 0" :class="styles.emptyInline">无规则</p>
      <div v-else :class="styles.propList">
        <div v-for="rule in action.rules" :key="rule.id" :class="styles.rule">
          <div :class="styles.ruleHead">
            <UInput
              :model-value="rule.name"
              :class="styles.grow"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => updateRule(rule.id, { name: String(value) }, 'name')"
            />
            <span :class="styles.ruleType">{{ RULE_TYPE_LABEL[rule.type] }}</span>
            <USwitch
              :model-value="rule.enabled"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => updateRule(rule.id, { enabled: Boolean(value) }, 'enabled')"
            />
            <button
              v-if="editable"
              type="button"
              :class="styles.iconButton"
              aria-label="删除规则"
              @click="patch({ rules: action.rules.filter((item) => item.id !== rule.id) }, 'rules')"
            >
              <i class="icon icon-trash-2" />
            </button>
          </div>

          <USelect
            v-if="rule.type === 'create_object' || rule.type === 'function'"
            :model-value="rule.type === 'create_object' ? String(configOf(rule).targetObjectTypeId ?? '') : String(configOf(rule).functionId ?? '')"
            :items="rule.type === 'create_object' ? objectItems : allFunctions"
            size="sm"
            :disabled="!editable"
            :placeholder="rule.type === 'create_object' ? '目标对象' : '函数'"
            @update:model-value="(value) => updateConfig(rule, rule.type === 'create_object' ? 'targetObjectTypeId' : 'functionId', String(value))"
          />
          <USelect
            v-if="rule.type === 'create_link' || rule.type === 'delete_link'"
            :model-value="String(configOf(rule).linkTypeId ?? '')"
            :items="linkItems"
            size="sm"
            :disabled="!editable"
            placeholder="关系"
            @update:model-value="(value) => updateConfig(rule, 'linkTypeId', String(value))"
          />
          <div v-if="rule.type === 'update_property'" :class="styles.row2">
            <UInput
              :model-value="String(configOf(rule).targetProperty ?? '')"
              :class="styles.mono"
              size="sm"
              :disabled="!editable"
              placeholder="目标属性"
              @update:model-value="(value) => updateConfig(rule, 'targetProperty', String(value))"
            />
            <UInput
              :model-value="String(configOf(rule).value ?? '')"
              :class="styles.mono"
              size="sm"
              :disabled="!editable"
              placeholder="值或表达式"
              @update:model-value="(value) => updateConfig(rule, 'value', String(value))"
            />
          </div>
          <UInput
            v-if="rule.type === 'validation'"
            :model-value="String(configOf(rule).condition ?? '')"
            :class="styles.mono"
            size="sm"
            :disabled="!editable"
            placeholder="校验条件"
            @update:model-value="(value) => updateConfig(rule, 'condition', String(value))"
          />
          <UInput
            v-if="rule.type === 'validation'"
            :model-value="String(configOf(rule).errorMessage ?? '')"
            size="sm"
            :disabled="!editable"
            placeholder="不通过时的提示"
            @update:model-value="(value) => updateConfig(rule, 'errorMessage', String(value))"
          />
          <UInput
            v-if="rule.type === 'delete_link'"
            :model-value="String(configOf(rule).condition ?? '')"
            :class="styles.mono"
            size="sm"
            :disabled="!editable"
            placeholder="删除条件"
            @update:model-value="(value) => updateConfig(rule, 'condition', String(value))"
          />
          <UInput
            v-if="rule.type === 'webhook'"
            :model-value="String(configOf(rule).url ?? '')"
            :class="styles.mono"
            size="sm"
            :disabled="!editable"
            placeholder="https://"
            @update:model-value="(value) => updateConfig(rule, 'url', String(value))"
          />
          <UInput
            v-if="rule.type === 'notification'"
            :model-value="String(configOf(rule).recipient ?? '')"
            size="sm"
            :disabled="!editable"
            placeholder="接收人"
            @update:model-value="(value) => updateConfig(rule, 'recipient', String(value))"
          />
          <UInput
            v-if="rule.type === 'notification'"
            :model-value="String(configOf(rule).messageTemplate ?? '')"
            size="sm"
            :disabled="!editable"
            placeholder="消息模板"
            @update:model-value="(value) => updateConfig(rule, 'messageTemplate', String(value))"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style module src="./panel.module.css"></style>
