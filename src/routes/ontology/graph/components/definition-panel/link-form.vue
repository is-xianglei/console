<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { LinkCardinality, LinkType, OntologyProperty } from '@/interfaces/ontology/model'
import { sanitizeIdentifier } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { CARDINALITY_LABEL } from '../../types'
import PropertyTable from './property-table.vue'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyLinkForm' })

const props = defineProps<{ store: GraphWorkspaceStore; linkType: LinkType }>()
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const objectItems = computed(() =>
  props.store.structure.value.objectTypes.map((item) => ({ label: item.displayName || item.name, value: item.id })),
)
const cardinalityItems = (Object.keys(CARDINALITY_LABEL) as LinkCardinality[]).map((value) => ({
  label: `${value} · ${CARDINALITY_LABEL[value]}`,
  value,
}))

function patch(update: Partial<LinkType>, field: string) {
  props.store.patchLink(props.linkType.id, update, `link:${props.linkType.id}:${field}`)
}

function onPropertyUpdate(propertyId: string, update: Partial<OntologyProperty>) {
  patch({ properties: (props.linkType.properties ?? []).map((item) => (item.id === propertyId ? { ...item, ...update } : item)) }, `prop:${propertyId}`)
}
</script>

<template>
  <div :class="styles.section">
    <div :class="styles.row2">
      <FieldRow label="源对象" required>
        <USelect
          :model-value="linkType.sourceObjectTypeId"
          :items="objectItems"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => patch({ sourceObjectTypeId: String(value) }, 'source')"
        />
      </FieldRow>
      <FieldRow label="目标对象" required>
        <USelect
          :model-value="linkType.targetObjectTypeId"
          :items="objectItems"
          size="sm"
          :disabled="!editable"
          @update:model-value="(value) => patch({ targetObjectTypeId: String(value) }, 'target')"
        />
      </FieldRow>
    </div>
    <FieldRow label="名称" required>
      <UInput
        :model-value="linkType.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="link_type_name"
        @update:model-value="(value) => patch({ name: sanitizeIdentifier(String(value)) }, 'name')"
      />
    </FieldRow>
    <FieldRow label="显示名" required>
      <UInput
        :model-value="linkType.displayName"
        size="sm"
        :disabled="!editable"
        placeholder="关系显示名称"
        @update:model-value="(value) => patch({ displayName: String(value) }, 'displayName')"
      />
    </FieldRow>
    <FieldRow label="基数">
      <USelect
        :model-value="linkType.cardinality"
        :items="cardinalityItems"
        size="sm"
        :disabled="!editable"
        @update:model-value="(value) => patch({ cardinality: value as LinkCardinality }, 'cardinality')"
      />
    </FieldRow>
    <div :class="styles.row2">
      <FieldRow label="源角色">
        <UInput
          :model-value="linkType.sourceRole ?? ''"
          size="sm"
          :disabled="!editable"
          placeholder="如：所属产线"
          @update:model-value="(value) => patch({ sourceRole: String(value) }, 'sourceRole')"
        />
      </FieldRow>
      <FieldRow label="目标角色">
        <UInput
          :model-value="linkType.targetRole ?? ''"
          size="sm"
          :disabled="!editable"
          placeholder="如：包含设备"
          @update:model-value="(value) => patch({ targetRole: String(value) }, 'targetRole')"
        />
      </FieldRow>
    </div>
    <FieldRow label="描述">
      <UTextarea
        :model-value="linkType.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="两端如何关联"
        @update:model-value="(value) => patch({ description: String(value) }, 'description')"
      />
    </FieldRow>

    <PropertyTable
      :properties="linkType.properties ?? []"
      :structure="store.structure.value"
      :editable="editable"
      mode="link"
      @update="onPropertyUpdate"
      @add="(property) => patch({ properties: [...(linkType.properties ?? []), property] }, 'properties')"
      @remove="(id) => patch({ properties: (linkType.properties ?? []).filter((item) => item.id !== id) }, 'properties')"
    />
  </div>
</template>

<style module src="./panel.module.css"></style>
