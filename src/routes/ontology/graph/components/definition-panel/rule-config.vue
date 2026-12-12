<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type {
  ActionPropertyMapping,
  ActionRule,
  ActionRuleConfig,
  CreateLinkConfig,
  CreateObjectConfig,
  DeleteLinkConfig,
  FunctionRuleConfig,
  NotificationConfig,
  UpdatePropertyConfig,
  ValidationConfig,
  WebhookConfig,
} from '@/interfaces/ontology/model'
import { RULE_TYPE_LABEL, type GraphStructure } from '../../model'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyRuleConfig' })

const props = defineProps<{
  rule: ActionRule
  /** 动作的关联对象：取源属性、过滤关系都以它为准。 */
  objectTypeId: string
  structure: GraphStructure
  editable: boolean
}>()
const emit = defineEmits<{ update: [config: ActionRuleConfig] }>()
const styles = useCssModule()

/** 配置分区标题（照参考 RuleEditor「创建对象配置」「接口调用配置」等）。 */
const CONFIG_TITLE: Record<string, string> = {
  create_object: '创建对象配置',
  update_property: '更新属性配置',
  create_link: '创建关系配置',
  delete_link: '删除链接配置',
  validation: '验证规则配置',
  webhook: '接口调用配置',
  notification: '通知配置',
  function: `${RULE_TYPE_LABEL.function}配置`,
}

// 规则字段名以后端读的键为准（AgentOS ontology/sentinels.py plan_effects、validate_action）
const SOURCE_TYPE_ITEMS: Array<{ label: string; value: ActionPropertyMapping['source_type'] }> = [
  { label: '来自参数', value: 'parameter' },
  { label: '源对象属性', value: 'source_property' },
  { label: '常量值', value: 'constant' },
  { label: '表达式', value: 'expression' },
  { label: '函数返回值', value: 'function' },
]
const VALUE_SOURCE_ITEMS = [
  { label: '来自参数', value: 'parameter' },
  { label: '常量值', value: 'constant' },
  { label: '表达式', value: 'expression' },
]
const TARGET_SOURCE_ITEMS = [
  { label: '来自参数', value: 'parameter' },
  { label: '新创建的对象', value: 'created_object' },
  { label: '表达式', value: 'expression' },
  { label: '源对象自身', value: 'source' },
]
const TARGET_VALUE_PLACEHOLDER: Record<string, string> = {
  parameter: '目标实例 ID 参数名',
  created_object: '目标对象 ID',
  expression: '目标实例 ID 表达式',
}
const METHOD_ITEMS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((value) => ({ label: value, value }))
const RECIPIENT_SOURCE_ITEMS = [
  { label: '来自参数', value: 'parameter' },
  { label: '对象属性', value: 'property' },
  { label: '固定接收人', value: 'constant' },
  { label: '沿链接取关联对象属性', value: 'link' },
]
// 后端模板只认 {{参数名}} / {{属性名}}（sentinels.py 的 _PARAM_TEMPLATE），不认 {{params.x}}
const BODY_PLACEHOLDER = '{"orderId": "{{order_id}}", "items": {{items}}}'
const MESSAGE_PLACEHOLDER = '订单 {{order_id}} 已创建'
const DELETE_CONDITION_PLACEHOLDER = "可选，例如 target.status == 'inactive'"

const sourceProperties = computed(() => props.structure.objectTypes.find((item) => item.id === props.objectTypeId)?.properties ?? [])
const sourcePropertyItems = computed(() => sourceProperties.value.map((item) => ({ label: item.display_name || item.name, value: item.name })))
const objectItems = computed(() => props.structure.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })))
const functionItems = computed(() => props.structure.functions.map((item) => ({ label: item.display_name || item.name, value: item.id })))
/** 创建、删除关系只列和动作对象相连的关系（照参考 RuleEditor）。 */
const relatedLinkItems = computed(() =>
  props.structure.linkTypes
    .filter((item) => item.source_object_type_id === props.objectTypeId || item.target_object_type_id === props.objectTypeId)
    .map((item) => ({ label: item.display_name || item.name, value: item.id })),
)
const allLinkItems = computed(() => props.structure.linkTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })))

const createObject = computed(() => props.rule.config as CreateObjectConfig)
const updateProperty = computed(() => props.rule.config as UpdatePropertyConfig)
const createLink = computed(() => props.rule.config as CreateLinkConfig)
const deleteLink = computed(() => props.rule.config as DeleteLinkConfig)
const validation = computed(() => props.rule.config as ValidationConfig)
const webhook = computed(() => props.rule.config as WebhookConfig)
const notification = computed(() => props.rule.config as NotificationConfig)
const functionRule = computed(() => props.rule.config as FunctionRuleConfig)

const mappings = computed(() => createObject.value.property_mappings ?? [])
const targetPropertyItems = computed(() => {
  const target = props.structure.objectTypes.find((item) => item.id === createObject.value.target_object_type_id)
  return (target?.properties ?? []).map((item) => ({ label: item.display_name || item.name, value: item.name }))
})
const headerEntries = computed(() => Object.entries(webhook.value.headers ?? {}))
const channelItems = computed(() => {
  const channel = String(notification.value.channel ?? '')
  const items: Array<{ label: string; value: string; disabled?: boolean }> = [{ label: '站内通知', value: 'internal' }]
  if (channel === 'in_app' || channel === 'in-app') items.push({ label: `站内通知（兼容标识：${channel}）`, value: channel })
  else if (channel && channel !== 'internal') items.push({ label: `旧配置：${channel}（未接入可靠投递器）`, value: channel, disabled: true })
  return items
})

function set(update: Record<string, unknown>) {
  emit('update', { ...props.rule.config, ...update } as ActionRuleConfig)
}

function setMappings(next: ActionPropertyMapping[]) {
  set({ property_mappings: next })
}

function updateMapping(index: number, update: Partial<ActionPropertyMapping>) {
  setMappings(mappings.value.map((item, position) => (position === index ? { ...item, ...update } : item)))
}

function onMappingSource(index: number, value: ActionPropertyMapping['source_type']) {
  const next = { ...mappings.value[index], source_type: value, source_value: '' }
  delete next.function_id
  setMappings(mappings.value.map((item, position) => (position === index ? next : item)))
}

function setHeaders(entries: Array<[string, string]>) {
  set({ headers: Object.fromEntries(entries) })
}

/** 改请求头名时保持原顺序。 */
function renameHeader(index: number, name: string) {
  setHeaders(headerEntries.value.map(([key, value], position) => [position === index ? name : key, value]))
}

function setHeaderValue(index: number, value: string) {
  setHeaders(headerEntries.value.map(([key, current], position) => [key, position === index ? value : current]))
}
</script>

<template>
  <span :class="styles.configTitle">{{ CONFIG_TITLE[rule.config.type] }}</span>
  <template v-if="rule.config.type === 'create_object'">
    <FieldRow label="目标对象">
      <USelect
        :model-value="createObject.target_object_type_id || undefined"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择要创建的对象"
        @update:model-value="(value) => set({ target_object_type_id: String(value) })"
      />
    </FieldRow>
    <div :class="styles.field">
      <div :class="styles.sectionHead">
        <span :class="[styles.fieldLabel, styles.grow]">属性映射</span>
        <UButton
          v-if="editable"
          icon="i-lucide-plus"
          label="添加映射"
          size="xs"
          color="neutral"
          variant="ghost"
          @click="setMappings([...mappings, { target_property: '', source_type: 'parameter', source_value: '' }])"
        />
      </div>
      <p v-if="mappings.length === 0" :class="styles.emptyInline">未设置映射时只会创建空对象。</p>
      <div v-for="(mapping, index) in mappings" :key="index" :class="styles.subBox">
        <div :class="styles.row2">
          <USelect
            :model-value="mapping.target_property || undefined"
            :items="targetPropertyItems"
            size="sm"
            :disabled="!editable"
            placeholder="目标属性"
            @update:model-value="(value) => updateMapping(index, { target_property: String(value) })"
          />
          <USelect
            :model-value="mapping.source_type"
            :items="SOURCE_TYPE_ITEMS"
            size="sm"
            :disabled="!editable"
            @update:model-value="(value) => onMappingSource(index, value as ActionPropertyMapping['source_type'])"
          />
        </div>
        <div :class="styles.propRow">
          <USelect
            v-if="mapping.source_type === 'source_property' || mapping.source_type === 'property'"
            :model-value="mapping.source_value || undefined"
            :items="sourcePropertyItems"
            :class="styles.grow"
            size="sm"
            :disabled="!editable"
            placeholder="选择源属性"
            @update:model-value="(value) => updateMapping(index, { source_value: String(value) })"
          />
          <USelect
            v-else-if="mapping.source_type === 'function'"
            :model-value="mapping.function_id || undefined"
            :items="functionItems"
            :class="styles.grow"
            size="sm"
            :disabled="!editable"
            placeholder="选择函数"
            @update:model-value="(value) => updateMapping(index, { function_id: String(value), source_value: String(value) })"
          />
          <UInput
            v-else
            :model-value="mapping.source_value"
            :class="[styles.grow, styles.mono]"
            size="sm"
            :disabled="!editable"
            :placeholder="mapping.source_type === 'parameter' ? '参数名' : mapping.source_type === 'constant' ? '常量值' : '表达式'"
            @update:model-value="(value) => updateMapping(index, { source_value: String(value) })"
          />
          <button
            v-if="editable"
            type="button"
            :class="styles.iconButton"
            aria-label="删除映射"
            @click="setMappings(mappings.filter((_, position) => position !== index))"
          >
            <i class="icon icon-trash-2" />
          </button>
        </div>
      </div>
    </div>
  </template>

  <template v-else-if="rule.config.type === 'update_property'">
    <FieldRow label="目标属性">
      <USelect
        :model-value="updateProperty.target_property || undefined"
        :items="sourcePropertyItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择要更新的属性"
        @update:model-value="(value) => set({ target_property: String(value) })"
      />
    </FieldRow>
    <FieldRow label="值来源">
      <USelect
        :model-value="updateProperty.value_source"
        :items="VALUE_SOURCE_ITEMS"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => set({ value_source: String(value) })"
      />
    </FieldRow>
    <FieldRow label="值">
      <UInput
        :model-value="updateProperty.value ?? ''"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        :placeholder="updateProperty.value_source === 'parameter' ? '参数名' : '值或表达式'"
        @update:model-value="(value) => set({ value: String(value) })"
      />
    </FieldRow>
  </template>

  <template v-else-if="rule.config.type === 'create_link'">
    <FieldRow label="关系">
      <USelect
        :model-value="createLink.link_type_id || undefined"
        :items="relatedLinkItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择关系"
        @update:model-value="(value) => set({ link_type_id: String(value) })"
      />
    </FieldRow>
    <FieldRow label="目标来源">
      <USelect
        :model-value="createLink.target_source"
        :items="TARGET_SOURCE_ITEMS"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => set({ target_source: String(value) })"
      />
    </FieldRow>
    <FieldRow v-if="createLink.target_source !== 'source'" label="目标值">
      <UInput
        :model-value="createLink.target_value ?? ''"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        :placeholder="TARGET_VALUE_PLACEHOLDER[createLink.target_source] ?? TARGET_VALUE_PLACEHOLDER.expression"
        @update:model-value="(value) => set({ target_value: String(value) })"
      />
    </FieldRow>
  </template>

  <template v-else-if="rule.config.type === 'delete_link'">
    <FieldRow label="关系">
      <USelect
        :model-value="deleteLink.link_type_id || undefined"
        :items="relatedLinkItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择关系"
        @update:model-value="(value) => set({ link_type_id: String(value) })"
      />
    </FieldRow>
    <FieldRow label="删除条件">
      <UInput
        :model-value="deleteLink.condition ?? ''"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        :placeholder="DELETE_CONDITION_PLACEHOLDER"
        @update:model-value="(value) => set({ condition: String(value) })"
      />
    </FieldRow>
  </template>

  <template v-else-if="rule.config.type === 'validation'">
    <FieldRow label="验证条件">
      <UInput
        :model-value="validation.condition ?? ''"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="例: params.quantity > 0"
        @update:model-value="(value) => set({ condition: String(value) })"
      />
    </FieldRow>
    <FieldRow label="错误消息">
      <UInput
        :model-value="validation.error_message ?? ''"
        size="sm"
        :disabled="!editable"
        placeholder="验证失败时显示的消息"
        @update:model-value="(value) => set({ error_message: String(value) })"
      />
    </FieldRow>
  </template>

  <template v-else-if="rule.config.type === 'webhook'">
    <div :class="styles.methodRow">
      <FieldRow label="方法">
        <USelect
          :model-value="webhook.method ?? 'POST'"
          :items="METHOD_ITEMS"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => set({ method: String(value) })"
        />
      </FieldRow>
      <FieldRow label="URL">
        <UInput
          :model-value="webhook.url ?? ''"
          :class="styles.mono"
          size="sm"
          :disabled="!editable"
          placeholder="https://api.example.com/endpoint"
          @update:model-value="(value) => set({ url: String(value) })"
        />
      </FieldRow>
    </div>
    <FieldRow label="请求体模板 (JSON)">
      <UTextarea
        :model-value="webhook.body_template ?? ''"
        :class="styles.code"
        size="sm"
        :rows="3"
        :disabled="!editable"
        :placeholder="BODY_PLACEHOLDER"
        @update:model-value="(value) => set({ body_template: String(value) })"
      />
    </FieldRow>
    <div :class="styles.field">
      <div :class="styles.sectionHead">
        <span :class="[styles.fieldLabel, styles.grow]">请求头</span>
        <UButton
          v-if="editable"
          icon="i-lucide-plus"
          label="添加请求头"
          size="xs"
          color="neutral"
          variant="ghost"
          @click="setHeaders([...headerEntries, [`X-Header-${headerEntries.length + 1}`, '']])"
        />
      </div>
      <div v-for="([name, value], index) in headerEntries" :key="index" :class="styles.propRow">
        <UInput
          :model-value="name"
          :class="[styles.headerName, styles.mono]"
          size="sm"
          :disabled="!editable"
          placeholder="Header 名"
          @update:model-value="(next) => renameHeader(index, String(next))"
        />
        <UInput
          :model-value="value"
          :class="[styles.grow, styles.mono]"
          size="sm"
          :disabled="!editable"
          placeholder="Header 值"
          @update:model-value="(next) => setHeaderValue(index, String(next))"
        />
        <button
          v-if="editable"
          type="button"
          :class="styles.iconButton"
          aria-label="删除请求头"
          @click="setHeaders(headerEntries.filter((_, position) => position !== index))"
        >
          <i class="icon icon-trash-2" />
        </button>
      </div>
    </div>
  </template>

  <template v-else-if="rule.config.type === 'notification'">
    <FieldRow label="通知渠道">
      <USelect
        :model-value="notification.channel"
        :items="channelItems"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => set({ channel: String(value) })"
      />
    </FieldRow>
    <div :class="styles.field">
      <span :class="styles.fieldLabel">接收人</span>
      <USelect
        :model-value="notification.recipient_source"
        :items="RECIPIENT_SOURCE_ITEMS"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => set({ recipient_source: String(value) })"
      />
      <template v-if="notification.recipient_source === 'link'">
        <USelect
          :model-value="notification.link_type_id || undefined"
          :items="allLinkItems"
          size="sm"
          :disabled="!editable"
          placeholder="选择要沿着跳转的链接类型"
          @update:model-value="(value) => set({ link_type_id: String(value) })"
        />
        <UInput
          :model-value="notification.recipient_property ?? ''"
          size="sm"
          :disabled="!editable"
          placeholder="关联对象的属性名（默认 email）"
          @update:model-value="(value) => set({ recipient_property: String(value) })"
        />
      </template>
      <UInput
        v-else
        :model-value="notification.recipient ?? ''"
        size="sm"
        :disabled="!editable"
        placeholder="接收人参数名或表达式"
        @update:model-value="(value) => set({ recipient: String(value) })"
      />
    </div>
    <FieldRow label="消息模板">
      <UTextarea
        :model-value="notification.message_template ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        :placeholder="MESSAGE_PLACEHOLDER"
        @update:model-value="(value) => set({ message_template: String(value) })"
      />
    </FieldRow>
  </template>

  <FieldRow v-else-if="rule.config.type === 'function'" label="函数">
    <USelect
      :model-value="functionRule.function_id || undefined"
      :items="functionItems"
      size="sm"
      :disabled="!editable"
      placeholder="选择函数"
      @update:model-value="(value) => set({ function_id: String(value) })"
    />
  </FieldRow>
</template>

<style module src="./panel.module.css"></style>
