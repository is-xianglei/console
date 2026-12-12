<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LinkCardinality } from '@/interfaces/ontology/model'
import { suggestLinkNames } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { CARDINALITY_LABEL } from '../../types'

defineOptions({ name: 'OntologyConnectDialog' })

const props = defineProps<{
  workspace: GraphWorkspaceStore
  sourceId: string
  targetId?: string
}>()
const emit = defineEmits<{ close: []; created: [id: string] }>()
const store = props.workspace

const open = ref(true)
const target = ref(props.targetId ?? '')
const name = ref('')
const displayName = ref('')
const cardinality = ref<LinkCardinality>('one-to-many')
const sourceRole = ref('')
const targetRole = ref('')

/** 目标列出全部对象，可以连回自己（照参考：拖线和关系面板都允许自环）。 */
const objectItems = computed(() =>
  props.workspace.structure.value.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })),
)

const sourceLabel = computed(() => props.workspace.labelOf(props.sourceId))

function suggest(from: string, to: string) {
  if (!to) {
    name.value = ''
    displayName.value = ''
    return
  }
  const suggestion = suggestLinkNames(props.workspace.structure.value, from, to)
  name.value = suggestion.name
  displayName.value = suggestion.displayName
}

watch(target, (value) => suggest(props.sourceId, value))
if (props.targetId) suggest(props.sourceId, props.targetId)

/** 重名只提示、不拦截（照参考 ConnectLinkDialog；后端也不校验关系名唯一，校验徽标会报出来）。 */
const duplicated = computed(() =>
  name.value.trim() !== '' && props.workspace.structure.value.linkTypes.some((item) => item.name === name.value.trim()),
)
const canCreate = computed(() => Boolean(target.value) && name.value.trim() !== '' && displayName.value.trim() !== '')

function create() {
  if (!canCreate.value) return
  const id = props.workspace.addLink({
    sourceObjectTypeId: props.sourceId,
    targetObjectTypeId: target.value,
    name: name.value.trim(),
    displayName: displayName.value.trim(),
    cardinality: cardinality.value,
    sourceRole: sourceRole.value,
    targetRole: targetRole.value,
  })
  emit('created', id)
  emit('close')
}

/** 基数按钮文案照参考 ConnectLinkDialog（1 : N）。 */
const cardinalityOptions = (Object.keys(CARDINALITY_LABEL) as LinkCardinality[]).map((value) => ({
  label: CARDINALITY_LABEL[value].replace(':', ' : '),
  value,
}))
</script>

<template>
  <UModal v-model:open="open" title="创建关系" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <div style="display: flex; flex-direction: column; gap: var(--space-md)">
        <div style="display: flex; align-items: center; justify-content: center; gap: var(--space-sm)">
          <UBadge :label="sourceLabel" color="info" variant="subtle" size="lg" />
          <span style="color: var(--text-dim)">→</span>
          <UBadge :label="target ? store.labelOf(target) : '选择目标对象'" :color="target ? 'info' : 'neutral'" variant="subtle" size="lg" />
        </div>

        <label v-if="!targetId" style="display: flex; flex-direction: column; gap: 4px">
          <span style="color: var(--text-muted); font-size: var(--fs-xs)">目标对象</span>
          <USelect v-model="target" :items="objectItems" placeholder="选择目标对象" />
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px">
          <span style="color: var(--text-muted); font-size: var(--fs-xs)">名称（英文标识）</span>
          <UInput v-model="name" placeholder="link_type_name" style="font-family: var(--font-code)" />
          <span v-if="duplicated" style="color: var(--status-warning); font-size: var(--fs-xs)">已存在同名关系类型，建议换个名称</span>
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px">
          <span style="color: var(--text-muted); font-size: var(--fs-xs)">显示名称</span>
          <UInput v-model="displayName" placeholder="关系显示名称" />
        </label>

        <div style="display: flex; flex-direction: column; gap: 4px">
          <span style="color: var(--text-muted); font-size: var(--fs-xs)">基数</span>
          <URadioGroup v-model="cardinality" :items="cardinalityOptions" orientation="horizontal" />
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-sm)">
          <label style="display: flex; flex-direction: column; gap: 4px">
            <span style="color: var(--text-muted); font-size: var(--fs-xs)">源角色</span>
            <UInput v-model="sourceRole" placeholder="如：所属产线" />
          </label>
          <label style="display: flex; flex-direction: column; gap: 4px">
            <span style="color: var(--text-muted); font-size: var(--fs-xs)">目标角色</span>
            <UInput v-model="targetRole" placeholder="如：包含设备" />
          </label>
        </div>
      </div>
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="emit('close')" />
      <UButton label="创建关系" :disabled="!canCreate" @click="create" />
    </template>
  </UModal>
</template>
