<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { ObjectType, OntologyProperty } from '@/interfaces/ontology/model'
import { OBJECT_COLOR_OPTIONS, patchProperty, propertyLineage, removeProperty, sanitizeIdentifier } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import PropertyTable from './property-table.vue'
import FieldRow from './field-row.vue'
import ObjectRelated from './object-related.vue'

defineOptions({ name: 'OntologyObjectForm' })

const props = defineProps<{ store: GraphWorkspaceStore; mode: 'create' | 'edit' }>()
const model = defineModel<ObjectType>({ required: true })
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const lineage = computed(() => propertyLineage(props.store.structure.value.mappings, model.value, props.store.structure.value.objectTypes, props.store.datasetNames.value))

function patch(update: Partial<ObjectType>) {
  model.value = { ...model.value, ...update }
}

function onPropertyUpdate(propertyId: string, update: Partial<OntologyProperty>) {
  patch(patchProperty(model.value, propertyId, update))
}

function onPropertyAdd(property: OntologyProperty) {
  patch({ properties: [...model.value.properties, property] })
}

function onPropertyRemove(propertyId: string) {
  patch(removeProperty(model.value, propertyId))
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="对象标识" required>
      <UInput
        :model-value="model.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="object_entity_name"
        @update:model-value="(value) => patch({ name: sanitizeIdentifier(String(value)) })"
      />
    </FieldRow>
    <FieldRow label="对象名称" required>
      <UInput
        :model-value="model.display_name"
        size="sm"
        :disabled="!editable"
        placeholder="对象显示名称"
        @update:model-value="(value) => patch({ display_name: String(value) })"
      />
    </FieldRow>
    <FieldRow label="对象描述">
      <UTextarea
        :model-value="model.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="描述这个对象..."
        @update:model-value="(value) => patch({ description: String(value) })"
      />
    </FieldRow>
    <FieldRow label="颜色">
      <div :class="styles.checks">
        <button
          v-for="color in OBJECT_COLOR_OPTIONS"
          :key="color"
          type="button"
          :aria-label="`使用颜色 ${color}`"
          :style="{
            width: '18px',
            height: '18px',
            borderRadius: '50%',
            border: model.color === color ? '2px solid var(--text-primary)' : '1px solid var(--border)',
            background: color,
            padding: 0,
          }"
          :disabled="!editable"
          @click="patch({ color })"
        />
      </div>
    </FieldRow>
    <FieldRow label="图标">
      <UInput
        :model-value="model.icon ?? ''"
        size="sm"
        :disabled="!editable"
        placeholder="i-lucide-box"
        @update:model-value="(value) => patch({ icon: String(value) })"
      >
        <template #leading><UIcon :name="model.icon || 'i-lucide-box'" /></template>
      </UInput>
    </FieldRow>

    <PropertyTable
      :properties="model.properties"
      :structure="store.structure.value"
      :editable="editable"
      mode="object"
      :primary-key="model.primary_key"
      :lineage="lineage"
      @update="onPropertyUpdate"
      @add="onPropertyAdd"
      @remove="onPropertyRemove"
      @primary="(name) => patch({ primary_key: name })"
    />

    <ObjectRelated v-if="mode === 'edit'" :store="store" :object-type-id="model.id" />
  </div>
</template>

<style module src="./panel.module.css"></style>
