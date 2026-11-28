<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { OntologyProperty, PropertySource, PropertyType } from '@/interfaces/ontology/model'
import { createProperty, sanitizeIdentifier, type GraphStructure } from '../../model'
import { PROPERTY_TYPE_LABEL } from '../../types'

defineOptions({ name: 'OntologyPropertyTable' })

const props = defineProps<{
  properties: OntologyProperty[]
  structure: GraphStructure
  editable: boolean
  /** 对象属性支持主键与计算属性；关系属性只有基本字段。 */
  mode: 'object' | 'link'
  primaryKey?: string
}>()

const emit = defineEmits<{
  update: [propertyId: string, patch: Partial<OntologyProperty>, key: string]
  remove: [propertyId: string]
  add: [property: OntologyProperty]
  primary: [name: string]
}>()

const styles = useCssModule()

const typeItems = (Object.keys(PROPERTY_TYPE_LABEL) as PropertyType[]).map((value) => ({ label: PROPERTY_TYPE_LABEL[value], value }))
const sourceItems = [
  { label: '存储', value: 'stored' },
  { label: '计算', value: 'computed' },
]
const objectFunctions = computed(() => props.structure.functions.filter((item) => item.functionType === 'object'))
const functionItems = computed(() => objectFunctions.value.map((item) => ({ label: item.displayName || item.name, value: item.id })))

function patch(property: OntologyProperty, update: Partial<OntologyProperty>, field: string) {
  emit('update', property.id, update, `${props.mode}:${property.id}:${field}`)
}

function onType(property: OntologyProperty, value: PropertyType) {
  patch(property, { type: value, referenceType: value === 'reference' ? property.referenceType : undefined }, 'type')
}

function onSource(property: OntologyProperty, value: PropertySource) {
  patch(property, { source: value, functionId: value === 'computed' ? property.functionId : undefined }, 'source')
}

function add() {
  emit('add', createProperty(props.properties))
}
</script>

<template>
  <div :class="styles.section">
    <div :class="styles.sectionHead">
      <span :class="styles.sectionTitle">属性</span>
      <UButton v-if="editable" icon="i-lucide-plus" label="添加" size="xs" color="neutral" variant="ghost" @click="add" />
    </div>

    <p v-if="properties.length === 0" :class="styles.emptyInline">暂无属性</p>

    <div v-else :class="styles.propList">
      <div
        v-for="property in properties"
        :key="property.id"
        :class="[styles.prop, { [styles.propPrimary]: mode === 'object' && property.name === primaryKey }]"
      >
        <div :class="styles.propRow">
          <button
            v-if="mode === 'object'"
            type="button"
            :class="[styles.keyButton, { [styles.keyActive]: property.name === primaryKey }]"
            :disabled="!editable"
            :aria-label="`把 ${property.name} 设为主键`"
            :title="property.name === primaryKey ? '当前主键' : '设为主键'"
            @click="emit('primary', property.name)"
          >
            <i class="icon icon-key-round" />
          </button>
          <UInput
            :model-value="property.name"
            :class="[styles.grow, styles.mono]"
            size="sm"
            :disabled="!editable"
            placeholder="属性标识"
            @update:model-value="(value) => patch(property, { name: sanitizeIdentifier(String(value)) }, 'name')"
          />
          <UInput
            :model-value="property.displayName"
            :class="styles.grow"
            size="sm"
            :disabled="!editable"
            placeholder="显示名称"
            @update:model-value="(value) => patch(property, { displayName: String(value) }, 'display')"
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
            @update:model-value="(value) => patch(property, { required: Boolean(value) }, 'required')"
          />
          <template v-if="mode === 'object'">
            <USelect
              :model-value="property.source ?? 'stored'"
              :items="sourceItems"
              :class="styles.miniSelect"
              size="sm"
              :disabled="!editable"
              @update:model-value="(value) => onSource(property, value as PropertySource)"
            />
          </template>
        </div>

        <USelect
          v-if="mode === 'object' && property.type === 'reference'"
          :model-value="property.referenceType"
          :items="structure.objectTypes.map((item) => ({ label: item.displayName || item.name, value: item.id }))"
          size="sm"
          :disabled="!editable"
          placeholder="引用对象"
          @update:model-value="(value) => patch(property, { referenceType: String(value) }, 'reference')"
        />

        <USelect
          v-if="mode === 'object' && property.source === 'computed'"
          :model-value="property.functionId"
          :items="functionItems"
          size="sm"
          :disabled="!editable"
          placeholder="计算函数"
          @update:model-value="(value) => patch(property, { functionId: String(value) }, 'function')"
        />
      </div>
    </div>
  </div>
</template>

<style module src="./panel.module.css"></style>
