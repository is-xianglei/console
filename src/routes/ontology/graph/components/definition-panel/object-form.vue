<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { ObjectType, OntologyProperty } from '@/interfaces/ontology/model'
import { sanitizeIdentifier } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import PropertyTable from './property-table.vue'
import FieldRow from './field-row.vue'

defineOptions({ name: 'OntologyObjectForm' })

const props = defineProps<{ store: GraphWorkspaceStore; objectType: ObjectType }>()
const styles = useCssModule()
const editable = computed(() => props.store.editable.value)

const COLOR_OPTIONS = ['#2563eb', '#0891b2', '#7c3aed', '#059669', '#d97706', '#dc2626', '#db2777', '#64748b']

const relatedLinks = computed(() =>
  props.store.structure.value.linkTypes.filter(
    (item) => item.sourceObjectTypeId === props.objectType.id || item.targetObjectTypeId === props.objectType.id,
  ),
)
const relatedActions = computed(() => props.store.structure.value.actions.filter((item) => item.objectTypeId === props.objectType.id))
const relatedFunctions = computed(() =>
  props.store.structure.value.functions.filter((item) => item.targetObjectTypeId === props.objectType.id && item.functionType !== 'action_validation'),
)
/** 哨兵在编辑器里只读：规则构建器不在本页范围内。 */
const relatedSentinels = computed(() =>
  props.store.structure.value.sentinels.filter((item) => item.bindings.some((binding) => binding.objectTypeId === props.objectType.id)),
)

const SENTINEL_TONE: Record<string, string> = {
  online: 'var(--status-success)',
  shadow: 'var(--status-warning)',
  disabled: 'var(--text-dim)',
}

function patch(update: Partial<ObjectType>, field: string) {
  props.store.patchObject(props.objectType.id, update, `object:${props.objectType.id}:${field}`)
}

function onPropertyUpdate(propertyId: string, update: Partial<OntologyProperty>) {
  props.store.patchObjectProperty(props.objectType.id, propertyId, update)
}

function onPropertyAdd(property: OntologyProperty) {
  patch({ properties: [...props.objectType.properties, property] }, 'properties')
}

function onPropertyRemove(propertyId: string) {
  const removed = props.objectType.properties.find((item) => item.id === propertyId)
  const nextPatch = { properties: props.objectType.properties.filter((item) => item.id !== propertyId) }
  // 删掉的正好是主键时，主键改指第一个剩余属性，留下悬空引用会让校验直接报错
  patch(
    removed?.name === props.objectType.primaryKey ? { ...nextPatch, primaryKey: nextPatch.properties[0]?.name ?? '' } : nextPatch,
    'properties',
  )
}
</script>

<template>
  <div :class="styles.section">
    <FieldRow label="名称" required>
      <UInput
        :model-value="objectType.name"
        :class="styles.mono"
        size="sm"
        :disabled="!editable"
        placeholder="object_name"
        @update:model-value="(value) => patch({ name: sanitizeIdentifier(String(value)) }, 'name')"
      />
    </FieldRow>
    <FieldRow label="显示名" required>
      <UInput
        :model-value="objectType.displayName"
        size="sm"
        :disabled="!editable"
        placeholder="对象显示名称"
        @update:model-value="(value) => patch({ displayName: String(value) }, 'displayName')"
      />
    </FieldRow>
    <FieldRow label="描述">
      <UTextarea
        :model-value="objectType.description ?? ''"
        size="sm"
        :rows="2"
        :disabled="!editable"
        placeholder="这个对象代表什么"
        @update:model-value="(value) => patch({ description: String(value) }, 'description')"
      />
    </FieldRow>
    <div :class="styles.row2">
      <FieldRow label="图标">
        <UInput
          :model-value="objectType.icon ?? ''"
          size="sm"
          :disabled="!editable"
          placeholder="i-lucide-box"
          @update:model-value="(value) => patch({ icon: String(value) }, 'icon')"
        >
          <template #leading><UIcon :name="objectType.icon || 'i-lucide-box'" /></template>
        </UInput>
      </FieldRow>
      <FieldRow label="主键">
        <USelect
          :model-value="objectType.primaryKey"
          :items="objectType.properties.map((item) => ({ label: item.displayName || item.name, value: item.name }))"
          size="sm"
          :disabled="!editable || objectType.properties.length === 0"
          placeholder="选择主键属性"
          @update:model-value="(value) => patch({ primaryKey: String(value) }, 'primaryKey')"
        />
      </FieldRow>
    </div>
    <FieldRow label="颜色">
      <div :class="styles.checks">
        <button
          v-for="color in COLOR_OPTIONS"
          :key="color"
          type="button"
          :aria-label="`使用颜色 ${color}`"
          :style="{
            width: '18px',
            height: '18px',
            borderRadius: '50%',
            border: objectType.color === color ? '2px solid var(--text-primary)' : '1px solid var(--border)',
            background: color,
            padding: 0,
          }"
          :disabled="!editable"
          @click="patch({ color }, 'color')"
        />
      </div>
    </FieldRow>

    <PropertyTable
      :properties="objectType.properties"
      :structure="store.structure.value"
      :editable="editable"
      mode="object"
      :primary-key="objectType.primaryKey"
      @update="onPropertyUpdate"
      @add="onPropertyAdd"
      @remove="onPropertyRemove"
      @primary="(name) => patch({ primaryKey: name }, 'primaryKey')"
    />

    <div :class="styles.section">
      <span :class="styles.sectionTitle">关联</span>
      <div :class="styles.linked">
        <button
          v-for="link in relatedLinks"
          :key="link.id"
          type="button"
          :class="styles.linkChip"
          :title="link.name"
          @click="store.select({ kind: 'link', id: link.id })"
        >
          {{ link.displayName || link.name }}
        </button>
        <button
          v-for="action in relatedActions"
          :key="action.id"
          type="button"
          :class="styles.linkChip"
          :title="action.name"
          @click="store.select({ kind: 'action', id: action.id })"
        >
          {{ action.displayName || action.name }}
        </button>
        <button
          v-for="fn in relatedFunctions"
          :key="fn.id"
          type="button"
          :class="styles.linkChip"
          :title="fn.name"
          @click="store.select({ kind: 'function', id: fn.id })"
        >
          {{ fn.displayName || fn.name }}
        </button>
        <span v-if="!relatedLinks.length && !relatedActions.length && !relatedFunctions.length" :class="styles.emptyInline">暂无</span>
      </div>
      <div v-if="relatedSentinels.length" :class="styles.linked">
        <UTooltip v-for="item in relatedSentinels" :key="item.id" :text="`哨兵 · ${item.status === 'online' ? '在线' : item.status === 'shadow' ? '影子' : '停用'}`">
          <span :class="styles.linkChip" style="cursor: default">
            <span
              :style="{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', marginRight: '4px', background: SENTINEL_TONE[item.status] }"
              aria-hidden="true"
            />{{ item.displayName || item.name }}
          </span>
        </UTooltip>
      </div>
    </div>
  </div>
</template>

<style module src="./panel.module.css"></style>
