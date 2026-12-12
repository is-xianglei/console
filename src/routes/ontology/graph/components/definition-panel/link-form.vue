<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { LinkCardinality, LinkType, OntologyProperty } from '@/interfaces/ontology/model'
import { normalizeName } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { CARDINALITY_OPTION_LABEL } from '../../types'
import PropertyTable from './property-table.vue'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyLinkForm' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const model = defineModel<LinkType>({ required: true })
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

/** 源和目标都列出全部对象，允许自环（照参考 LinkTypePanel）。 */
const objectItems = computed(() =>
  props.store.structure.value.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })),
)
const cardinalityItems = (Object.keys(CARDINALITY_OPTION_LABEL) as LinkCardinality[]).map((value) => ({
  label: CARDINALITY_OPTION_LABEL[value],
  value,
}))

function patch(update: Partial<LinkType>) {
  model.value = { ...model.value, ...update }
}

function onPropertyUpdate(propertyId: string, update: Partial<OntologyProperty>) {
  patch({ properties: (model.value.properties ?? []).map((item) => (item.id === propertyId ? { ...item, ...update } : item)) })
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="关系名称" required>
      <UInput
        :model-value="model.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="link_type_name"
        @update:model-value="(value) => patch({ name: normalizeName(String(value)) })"
      />
    </FieldRow>
    <FieldRow label="显示名称" required>
      <UInput
        :model-value="model.display_name"
        size="sm"
        :disabled="!editable"
        placeholder="关系显示名称"
        @update:model-value="(value) => patch({ display_name: String(value) })"
      />
    </FieldRow>
    <FieldRow label="描述">
      <UTextarea
        :model-value="model.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="描述这个关系..."
        @update:model-value="(value) => patch({ description: String(value) })"
      />
    </FieldRow>
    <FieldRow label="源对象" required>
      <USelect
        :model-value="model.source_object_type_id || undefined"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择源对象"
        @update:model-value="(value) => patch({ source_object_type_id: String(value) })"
      />
    </FieldRow>
    <FieldRow label="目标对象" required>
      <USelect
        :model-value="model.target_object_type_id || undefined"
        :items="objectItems"
        size="sm"
        :disabled="!editable"
        placeholder="选择目标对象"
        @update:model-value="(value) => patch({ target_object_type_id: String(value) })"
      />
    </FieldRow>
    <FieldRow label="基数">
      <USelect
        :model-value="model.cardinality"
        :items="cardinalityItems"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ cardinality: value as LinkCardinality })"
      />
    </FieldRow>
    <div :class="styles.row2">
      <FieldRow label="源角色">
        <UInput
          :model-value="model.source_role ?? ''"
          size="sm"
          :disabled="!editable"
          placeholder="如：所属产线"
          @update:model-value="(value) => patch({ source_role: String(value) })"
        />
      </FieldRow>
      <FieldRow label="目标角色">
        <UInput
          :model-value="model.target_role ?? ''"
          size="sm"
          :disabled="!editable"
          placeholder="如：包含设备"
          @update:model-value="(value) => patch({ target_role: String(value) })"
        />
      </FieldRow>
    </div>

    <PropertyTable
      :properties="model.properties ?? []"
      :structure="store.structure.value"
      :editable="editable"
      mode="link"
      @update="onPropertyUpdate"
      @add="(property) => patch({ properties: [...(model.properties ?? []), property] })"
      @remove="(id) => patch({ properties: (model.properties ?? []).filter((item) => item.id !== id) })"
    />
  </div>
</template>

<style module src="./panel.module.css"></style>
