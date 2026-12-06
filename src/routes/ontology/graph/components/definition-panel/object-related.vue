<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyObjectRelated' })

/** 对象的「关联」区：关系、动作、函数可点击跳转，另列只读的哨兵（编辑表单与只读详情共用）。 */
const props = defineProps<{ store: GraphWorkspaceStore; objectTypeId: string }>()
const styles = useCssModule()

const relatedLinks = computed(() =>
  props.store.structure.value.linkTypes.filter(
    (item) => item.source_object_type_id === props.objectTypeId || item.target_object_type_id === props.objectTypeId,
  ),
)
const relatedActions = computed(() => props.store.structure.value.actions.filter((item) => item.object_type_id === props.objectTypeId))
const relatedFunctions = computed(() =>
  props.store.structure.value.functions.filter((item) => item.target_object_type_id === props.objectTypeId && item.function_type !== 'action_validation'),
)
const relatedSentinels = computed(() =>
  props.store.structure.value.sentinels.filter((item) =>
    (item.bindings ?? []).some((binding) => binding.object_type_id === props.objectTypeId),
  ),
)

const SENTINEL_TONE: Record<string, string> = {
  online: 'var(--status-success)',
  shadow: 'var(--status-warning)',
  disabled: 'var(--text-dim)',
}
</script>

<template>
  <div :class="styles.section">
    <span :class="styles.sectionTitle">关联</span>
    <div :class="styles.linked">
      <button
        v-for="link in relatedLinks"
        :key="link.id"
        type="button"
        :class="styles.linkChip"
        :title="link.name"
        @click="store.openEdit({ kind: 'link', id: link.id })"
      >
        {{ link.display_name || link.name }}
      </button>
      <button
        v-for="action in relatedActions"
        :key="action.id"
        type="button"
        :class="styles.linkChip"
        :title="action.name"
        @click="store.openEdit({ kind: 'action', id: action.id })"
      >
        {{ action.display_name || action.name }}
      </button>
      <button
        v-for="fn in relatedFunctions"
        :key="fn.id"
        type="button"
        :class="styles.linkChip"
        :title="fn.name"
        @click="store.openEdit({ kind: 'function', id: fn.id })"
      >
        {{ fn.display_name || fn.name }}
      </button>
      <span v-if="!relatedLinks.length && !relatedActions.length && !relatedFunctions.length" :class="styles.emptyInline">暂无</span>
    </div>
    <div v-if="relatedSentinels.length" :class="styles.linked">
      <UTooltip v-for="item in relatedSentinels" :key="item.id" :text="`哨兵 · ${item.status === 'online' ? '在线' : item.status === 'shadow' ? '影子' : '停用'}`">
        <span :class="styles.linkChip" style="cursor: default">
          <span
            :style="{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', marginRight: '4px', background: SENTINEL_TONE[item.status] }"
            aria-hidden="true"
          />{{ item.display_name || item.name }}
        </span>
      </UTooltip>
    </div>
  </div>
</template>

<style module src="./panel.module.css"></style>
