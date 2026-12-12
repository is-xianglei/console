<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type {
  ActionParameter,
  ActionRule,
  ActionRuleConfig,
  ActionRuleType,
  OntologyAction,
  PropertyType,
} from '@/interfaces/ontology/model'
import { createParameter, createRule, moveItem, moveRule, RULE_TYPE_LABEL, normalizeName } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { PROPERTY_TYPE_LABEL } from '../../types'
import FieldRow from './field-row.vue'
import RuleConfig from './rule-config.vue'

defineOptions({ name: 'OntologyActionForm' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const model = defineModel<OntologyAction>({ required: true })
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const objectItems = computed(() => props.store.structure.value.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })))
const validationFunctions = computed(() => props.store.structure.value.functions.filter((item) => item.function_type === 'action_validation'))
const validationItems = computed(() => validationFunctions.value.map((item) => ({ label: item.display_name || item.name, value: item.id })))
const typeItems = (Object.keys(PROPERTY_TYPE_LABEL) as PropertyType[]).map((value) => ({ label: PROPERTY_TYPE_LABEL[value], value }))
/** 添加规则：按类型平铺按钮，图标与配色照参考 RuleEditor；「调用函数」是我们多出来的。 */
const RULE_TYPE_META: Record<ActionRuleType, { icon: string; tone: string }> = {
  create_object: { icon: 'i-lucide-box', tone: 'var(--status-success)' },
  update_property: { icon: 'i-lucide-square-pen', tone: 'var(--status-info)' },
  create_link: { icon: 'i-lucide-link', tone: 'var(--accent-agent)' },
  delete_link: { icon: 'i-lucide-trash-2', tone: 'var(--status-error)' },
  validation: { icon: 'i-lucide-shield-check', tone: 'var(--status-warning)' },
  webhook: { icon: 'i-lucide-globe', tone: 'var(--status-think)' },
  notification: { icon: 'i-lucide-bell', tone: 'color-mix(in srgb, var(--status-error) 55%, var(--status-think))' },
  function: { icon: 'i-lucide-code-xml', tone: 'var(--text-secondary)' },
}
const ruleTypes = Object.keys(RULE_TYPE_LABEL) as ActionRuleType[]
/** 规则按 order 展示（后端按 order 执行），上移下移后重排 order。 */
const rules = computed(() => [...model.value.rules].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))

function patch(update: Partial<OntologyAction>) {
  model.value = { ...model.value, ...update }
}

function updateParameter(id: string, update: Partial<ActionParameter>) {
  patch({ parameters: model.value.parameters.map((item) => (item.id === id ? { ...item, ...update } : item)) })
}

function updateRule(id: string, update: Partial<ActionRule>) {
  patch({ rules: model.value.rules.map((item) => (item.id === id ? { ...item, ...update } : item)) })
}

function updateConfig(id: string, config: ActionRuleConfig) {
  updateRule(id, { config })
}

function addRule(type: ActionRuleType) {
  patch({ rules: [...model.value.rules, createRule(type, model.value.rules)] })
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="动作名称" required>
      <UInput
        :model-value="model.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="action_name"
        @update:model-value="(value) => patch({ name: normalizeName(String(value)) })"
      />
    </FieldRow>
    <FieldRow label="显示名称" required>
      <UInput
        :model-value="model.display_name"
        size="sm"
        :disabled="!editable"
        placeholder="动作显示名称"
        @update:model-value="(value) => patch({ display_name: String(value) })"
      />
    </FieldRow>
    <FieldRow label="描述">
      <UTextarea
        :model-value="model.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="描述这个动作..."
        @update:model-value="(value) => patch({ description: String(value) })"
      />
    </FieldRow>
    <FieldRow label="关联对象" required>
      <USelect
        :model-value="model.object_type_id || undefined"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择对象"
        @update:model-value="(value) => patch({ object_type_id: String(value) })"
      />
    </FieldRow>
    <div :class="styles.checks">
      <USwitch
        :model-value="model.requires_approval"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ requires_approval: Boolean(value) })"
      />
      <span>需人工审批（HITL 闸门）</span>
    </div>
    <FieldRow label="校验函数">
      <USelect
        :model-value="model.validation_function_id"
        :items="validationItems"
        size="sm"
        :disabled="!editable"
        placeholder="不校验"
        @update:model-value="(value) => patch({ validation_function_id: value ? String(value) : undefined })"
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
          @click="patch({ parameters: [...model.parameters, createParameter(model.parameters)] })"
        />
      </div>
      <p v-if="model.parameters.length === 0" :class="styles.emptyInline">暂无参数</p>
      <div v-else :class="styles.propList">
        <div v-for="(parameter, index) in model.parameters" :key="parameter.id" :class="styles.prop">
          <div :class="styles.propRow">
            <div v-if="editable" :class="styles.moveButtons">
              <button
                type="button"
                :class="styles.moveButton"
                :disabled="index === 0"
                aria-label="上移参数"
                @click="patch({ parameters: moveItem(model.parameters, index, -1) })"
              >
                <i class="icon icon-chevron-up" />
              </button>
              <button
                type="button"
                :class="styles.moveButton"
                :disabled="index === model.parameters.length - 1"
                aria-label="下移参数"
                @click="patch({ parameters: moveItem(model.parameters, index, 1) })"
              >
                <i class="icon icon-chevron-down" />
              </button>
            </div>
            <UInput
              :model-value="parameter.name"
              :class="[styles.grow, styles.mono]"
              size="sm"
              :disabled="!editable"
              placeholder="param_name"
              @update:model-value="(value) => updateParameter(parameter.id, { name: normalizeName(String(value)) })"
            />
            <UInput
              :model-value="parameter.display_name ?? ''"
              :class="styles.grow"
              size="sm"
              :disabled="!editable"
              placeholder="显示名称"
              @update:model-value="(value) => updateParameter(parameter.id, { display_name: String(value) })"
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
          <div :class="styles.propRow">
            <USelect
              :model-value="parameter.type"
              :items="typeItems"
              :class="styles.miniSelect"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => updateParameter(parameter.id, { type: value as PropertyType })"
            />
            <UCheckbox
              :model-value="parameter.required"
              size="sm"
              label="必填参数"
              :disabled="!editable"
              @update:model-value="(value) => updateParameter(parameter.id, { required: Boolean(value) })"
            />
          </div>
          <UInput
            :model-value="parameter.description ?? ''"
            size="sm"
            :disabled="!editable"
            placeholder="参数描述（可选）"
            @update:model-value="(value) => updateParameter(parameter.id, { description: String(value) })"
          />
        </div>
      </div>
    </div>

    <div v-if="model.object_type_id" :class="styles.section">
      <div :class="styles.sectionHead">
        <span :class="styles.sectionTitle">执行规则</span>
      </div>
      <div v-if="editable" :class="styles.ruleAdds">
        <button
          v-for="type in ruleTypes"
          :key="type"
          type="button"
          :class="styles.ruleAdd"
          :style="{ color: RULE_TYPE_META[type].tone }"
          @click="addRule(type)"
        >
          <UIcon :name="RULE_TYPE_META[type].icon" />
          {{ RULE_TYPE_LABEL[type] }}
        </button>
      </div>
      <p v-if="rules.length === 0" :class="styles.emptyInline">暂无执行规则</p>
      <div v-else :class="styles.propList">
        <div v-for="(rule, index) in rules" :key="rule.id" :class="[styles.rule, { [styles.ruleDisabled]: !rule.enabled }]">
          <div :class="styles.ruleHead">
            <div v-if="editable" :class="styles.moveButtons">
              <button
                type="button"
                :class="styles.moveButton"
                :disabled="index === 0"
                aria-label="上移规则"
                @click="patch({ rules: moveRule(rules, index, -1) })"
              >
                <i class="icon icon-chevron-up" />
              </button>
              <button
                type="button"
                :class="styles.moveButton"
                :disabled="index === rules.length - 1"
                aria-label="下移规则"
                @click="patch({ rules: moveRule(rules, index, 1) })"
              >
                <i class="icon icon-chevron-down" />
              </button>
            </div>
            <UInput
              :model-value="rule.name"
              :class="styles.grow"
              size="sm"
              :disabled="!editable"
              placeholder="规则名称"
              @update:model-value="(value) => updateRule(rule.id, { name: String(value) })"
            />
            <span :class="styles.ruleType">#{{ index + 1 }}</span>
            <span :class="styles.ruleType" :style="{ color: RULE_TYPE_META[rule.type]?.tone }">
              <UIcon :name="RULE_TYPE_META[rule.type]?.icon ?? 'i-lucide-play'" />
              {{ RULE_TYPE_LABEL[rule.type] }}
            </span>
            <USwitch
              :model-value="rule.enabled"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => updateRule(rule.id, { enabled: Boolean(value) })"
            />
            <button
              v-if="editable"
              type="button"
              :class="styles.iconButton"
              aria-label="删除规则"
              @click="patch({ rules: model.rules.filter((item) => item.id !== rule.id) })"
            >
              <i class="icon icon-trash-2" />
            </button>
          </div>
          <UInput
            :model-value="rule.description ?? ''"
            size="sm"
            :disabled="!editable"
            placeholder="规则描述（可选）"
            @update:model-value="(value) => updateRule(rule.id, { description: String(value) })"
          />
          <RuleConfig
            :rule="rule"
            :object-type-id="model.object_type_id"
            :structure="store.structure.value"
            :editable="editable"
            @update="(config) => updateConfig(rule.id, config)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style module src="./panel.module.css"></style>
