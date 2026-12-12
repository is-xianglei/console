<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { OntologyProperty, PropertySource, PropertyType, PropertyValidation } from '@/interfaces/ontology/model'
import { createProperty, sanitizeIdentifier, type GraphStructure, type PropertyLineage } from '../../model'
import { PROPERTY_TYPE_LABEL } from '../../types'

defineOptions({ name: 'OntologyPropertyTable' })

const props = defineProps<{
  properties: OntologyProperty[]
  structure: GraphStructure
  editable: boolean
  /** 对象属性支持主键、计算属性与来源字段；关系属性只有基本字段和验证规则。 */
  mode: 'object' | 'link'
  primaryKey?: string
  /** 属性名 → 来源字段血缘（只对对象属性）。 */
  lineage?: Record<string, PropertyLineage>
}>()

const emit = defineEmits<{
  update: [propertyId: string, patch: Partial<OntologyProperty>]
  remove: [propertyId: string]
  add: [property: OntologyProperty]
  primary: [name: string]
}>()

const styles = useCssModule()

const typeItems = (Object.keys(PROPERTY_TYPE_LABEL) as PropertyType[]).map((value) => ({ label: PROPERTY_TYPE_LABEL[value], value }))
const objectFunctions = computed(() => props.structure.functions.filter((item) => item.function_type === 'object'))
const functionItems = computed(() => objectFunctions.value.map((item) => ({ label: `${item.display_name || item.name} (${item.name})`, value: item.id })))
/** 底部「主键属性：」（照参考 PropertyEditor）。 */
const primaryName = computed(() => props.properties.find((item) => item.name === props.primaryKey)?.name || '未设置')

function patch(property: OntologyProperty, update: Partial<OntologyProperty>) {
  emit('update', property.id, update)
}

function onType(property: OntologyProperty, value: PropertyType) {
  patch(property, { type: value, reference_type: value === 'reference' ? property.reference_type : undefined })
}

function onSource(property: OntologyProperty, value: PropertySource) {
  patch(property, { source: value, function_id: value === 'computed' ? property.function_id : undefined })
}

function add() {
  emit('add', createProperty(props.properties))
}

/** 最小值、最大值对数字、字符串、数组生效；正则只对字符串。 */
function hasRange(type: PropertyType): boolean {
  return type === 'number' || type === 'string' || type === 'array'
}

function patchValidation(property: OntologyProperty, update: Partial<PropertyValidation>) {
  patch(property, { validation: { ...property.validation, ...update } })
}

function boundText(value: number | undefined): string {
  return value === undefined || value === null ? '' : String(value)
}

function toBound(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}
</script>

<template>
  <div :class="styles.section">
    <div :class="styles.sectionHead">
      <span :class="styles.sectionTitle">属性定义</span>
      <UButton v-if="editable" icon="i-lucide-plus" label="添加属性" size="xs" color="primary" variant="ghost" @click="add" />
    </div>

    <p v-if="properties.length === 0" :class="styles.emptyInline">暂无属性</p>

    <div v-else :class="styles.propList">
      <div
        v-for="property in properties"
        :key="property.id"
        :class="[styles.prop, { [styles.propPrimary]: mode === 'object' && property.name === primaryKey }]"
      >
        <div :class="styles.propRow">
          <UInput
            :model-value="property.name"
            :class="[styles.grow, styles.mono]"
            size="sm"
            :disabled="!editable"
            placeholder="属性标识"
            @update:model-value="(value) => patch(property, { name: sanitizeIdentifier(String(value)) })"
          />
          <UInput
            :model-value="property.display_name"
            :class="styles.grow"
            size="sm"
            :disabled="!editable"
            placeholder="显示名称"
            @update:model-value="(value) => patch(property, { display_name: String(value) })"
          />
          <button
            v-if="editable"
            type="button"
            :class="styles.iconButton"
            aria-label="删除属性"
            @click="emit('remove', property.id)"
          >
            <i class="icon icon-trash-2" />
          </button>
        </div>

        <div :class="styles.propRow">
          <USelect
            :model-value="property.type"
            :items="typeItems"
            :class="styles.miniSelect"
            size="sm"
            :disabled="!editable"
            @update:model-value="(value) => onType(property, value as PropertyType)"
          />
          <UCheckbox
            :model-value="property.required"
            size="sm"
            label="必填"
            :disabled="!editable"
            @update:model-value="(value) => patch(property, { required: Boolean(value) })"
          />
          <template v-if="mode === 'object'">
            <UCheckbox
              :model-value="property.source === 'computed'"
              size="sm"
              label="派生"
              :disabled="!editable"
              @update:model-value="(value) => onSource(property, (value ? 'computed' : 'stored') as PropertySource)"
            />
            <button
              type="button"
              :class="[styles.keyButton, { [styles.keyActive]: property.name === primaryKey }]"
              :disabled="!editable"
              :aria-label="`把 ${property.name} 设为主键`"
              title="设为主键"
              @click="emit('primary', property.name)"
            >
              <i class="icon icon-key-round" />
            </button>
          </template>
        </div>

        <p v-if="mode === 'object' && lineage?.[property.name]" :class="styles.lineage">
          来源字段：<span :class="styles.lineageColumn">{{
            lineage[property.name].dataset ? `${lineage[property.name].dataset} / ${lineage[property.name].column}` : lineage[property.name].column
          }}</span>
          <span v-if="lineage[property.name].inferred" :class="styles.lineageInferred">（按属性名推断）</span>
        </p>

        <USelect
          v-if="mode === 'object' && property.type === 'reference'"
          :model-value="property.reference_type"
          :items="structure.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id }))"
          size="sm"
          :disabled="!editable"
          placeholder="选择引用的对象"
          @update:model-value="(value) => patch(property, { reference_type: String(value) })"
        />

        <div v-if="mode === 'object' && property.source === 'computed'" :class="styles.subBox">
          <span :class="styles.subTitle">派生属性（由函数计算）</span>
          <USelect
            :model-value="property.function_id"
            :items="functionItems"
            size="sm"
            :disabled="!editable"
            placeholder="选择计算函数..."
            @update:model-value="(value) => patch(property, { function_id: String(value) })"
          />
        </div>

        <template v-if="property.validation">
          <div :class="styles.subBox">
            <div :class="styles.sectionHead">
              <span :class="styles.subTitle">验证规则</span>
              <button
                v-if="editable"
                type="button"
                :class="styles.iconButton"
                aria-label="删除验证规则"
                @click="patch(property, { validation: undefined })"
              >
                <i class="icon icon-trash-2" />
              </button>
            </div>
            <div v-if="hasRange(property.type)" :class="styles.row2">
              <UInput
                :model-value="boundText(property.validation.min)"
                type="number"
                size="sm"
                :disabled="!editable"
                placeholder="最小值"
                @update:model-value="(value) => patchValidation(property, { min: toBound(value) })"
              />
              <UInput
                :model-value="boundText(property.validation.max)"
                type="number"
                size="sm"
                :disabled="!editable"
                placeholder="最大值"
                @update:model-value="(value) => patchValidation(property, { max: toBound(value) })"
              />
            </div>
            <UInput
              v-if="property.type === 'string'"
              :model-value="property.validation.pattern ?? ''"
              :class="styles.mono"
              size="sm"
              :disabled="!editable"
              placeholder="正则表达式 (如 ^[a-z]+$)"
              @update:model-value="(value) => patchValidation(property, { pattern: String(value) || undefined })"
            />
          </div>
        </template>
        <div v-else-if="editable">
          <UButton
            icon="i-lucide-plus"
            label="添加验证规则"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="patch(property, { validation: {} })"
          />
        </div>
      </div>
    </div>

    <p v-if="mode === 'object' && properties.length > 0" :class="styles.primaryFooter">
      主键属性：<span :class="styles.primaryName">{{ primaryName }}</span>
    </p>
  </div>
</template>

<style module src="./panel.module.css"></style>
