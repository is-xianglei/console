<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { Handle, Position, useVueFlow, type NodeProps } from '@xyflow/vue'
import { useMappingCanvas } from '../../context'
import { DATASET_SOURCE_LABEL, REL_SOURCE, REL_TARGET, storedProperties, type MappingNode } from '../../mapping-model'
import { cardinalityLabel, typeLabel } from '../../mapping-types'

defineOptions({ name: 'MappingCanvasNode', inheritAttrs: false })

const props = defineProps<NodeProps<MappingNode>>()

const canvas = useMappingCanvas()
const { updateNodeInternals } = useVueFlow()

interface FieldRow {
  handle: string
  label: string
  /** 列的技术名（显示名与技术名不同时才有）。 */
  hint: string | null
  title: string
  type: string
  isKey: boolean
  required: boolean
  endpoint: boolean
}

const isSource = computed(() => props.data.kind === 'dataset')
const side = computed(() => canvas.handleSides.value.get(props.id) ?? (isSource.value ? 'right' : 'left'))
const handlePosition = computed(() => (side.value === 'right' ? Position.Right : Position.Left))

// 端口换边不改变节点尺寸，xyflow 不会自己重量端口坐标，连线会还挂在旧的一侧
watch(side, () => {
  void nextTick(() => updateNodeInternals([props.id]))
})

const title = computed(() => {
  const data = props.data
  if (data.kind === 'dataset') return data.dataset.name
  if (data.kind === 'object') return data.object.display_name || data.object.name
  return data.relation.display_name || data.relation.name
})

/** 同参考：「来源 · N 行」「对象实体 · N 个属性」「实体关系 · 基数」。 */
const subtitle = computed(() => {
  const data = props.data
  if (data.kind === 'dataset') return `${DATASET_SOURCE_LABEL[data.dataset.source]} · ${data.dataset.rows ?? 0} 行`
  if (data.kind === 'object') return `对象实体 · ${storedProperties(data.object.properties).length} 个属性`
  return `实体关系 · ${cardinalityLabel(data.relation.cardinality)}`
})

const iconClass = computed(() => {
  if (props.data.kind === 'dataset') return 'icon-table-2'
  if (props.data.kind === 'object') return 'icon-boxes'
  return 'icon-git-branch'
})

const rows = computed<FieldRow[]>(() => {
  const data = props.data
  if (data.kind === 'dataset') {
    return data.dataset.columns.map((column) => {
      const renamed = Boolean(column.display_name) && column.display_name !== column.name
      return {
        handle: column.name,
        label: renamed ? column.display_name : column.name,
        hint: renamed ? column.name : null,
        title: renamed ? `${column.display_name}（${column.name}）` : column.name,
        type: typeLabel(column.type),
        isKey: data.dataset.primaryKeyColumns.includes(column.name),
        required: false,
        endpoint: false,
      }
    })
  }
  if (data.kind === 'object') {
    return storedProperties(data.object.properties).map((property) => ({
      handle: property.name,
      label: property.display_name || property.name,
      hint: null,
      title: `${property.display_name || property.name}（${property.name}）`,
      type: typeLabel(property.type),
      isKey: property.name === data.object.primary_key || property.id === data.object.primary_key,
      required: property.required,
      endpoint: false,
    }))
  }
  return [
    { handle: REL_SOURCE, label: '源对象外键', hint: null, title: `源对象外键（${data.sourceName}）`, type: typeLabel(data.sourceKey?.type), isKey: false, required: true, endpoint: true },
    { handle: REL_TARGET, label: '目标对象外键', hint: null, title: `目标对象外键（${data.targetName}）`, type: typeLabel(data.targetKey?.type), isKey: false, required: true, endpoint: true },
    ...storedProperties(data.relation.properties).map((property) => ({
      handle: property.name,
      label: property.display_name || property.name,
      hint: null,
      title: `${property.display_name || property.name}（${property.name}）`,
      type: typeLabel(property.type),
      isKey: false,
      required: property.required,
      endpoint: false,
    })),
  ]
})

const dimmed = computed(() => {
  const active = canvas.activeNodeIds.value
  return active !== null && !active.has(props.id)
})

const previewing = computed(() => props.data.kind === 'dataset' && canvas.previewDatasetId.value === props.data.dataset.id)

function isConnected(handle: string): boolean {
  return canvas.connectedHandles.value.has(`${props.id}:${handle}`)
}

function onPreview() {
  if (props.data.kind === 'dataset') canvas.preview(props.data.dataset.id)
}
</script>

<template>
  <div
    :class="[
      $style.node,
      $style[data.kind],
      { [$style.dimmed]: dimmed, [$style.selected]: selected, [$style.readonly]: !canvas.editable.value },
    ]"
  >
    <header :class="$style.head">
      <span :class="$style.headIcon" aria-hidden="true"><i :class="['icon', iconClass]"></i></span>
      <div :class="$style.headText">
        <span :class="$style.title" :title="title">{{ title }}</span>
        <span :class="$style.subtitle" :title="subtitle">{{ subtitle }}</span>
      </div>
      <UTooltip v-if="data.kind === 'dataset'" :text="previewing ? '收起预览' : '预览数据'">
        <UButton
          class="nodrag"
          icon="i-lucide-eye"
          size="xs"
          square
          :color="previewing ? 'primary' : 'neutral'"
          :variant="previewing ? 'soft' : 'ghost'"
          :aria-label="previewing ? `收起「${title}」预览` : `预览「${title}」`"
          :aria-pressed="previewing"
          @click.stop="onPreview"
        />
      </UTooltip>
    </header>

    <div v-if="data.kind === 'relation'" :class="$style.endpoints">
      <span>源对象</span>
      <i :class="['icon', 'icon-arrow-right']" aria-hidden="true"></i>
      <span>目标对象</span>
    </div>

    <ul :class="$style.fields">
      <li
        v-for="row in rows"
        :key="row.handle"
        :class="[$style.field, { [$style.endpoint]: row.endpoint }]"
        :title="row.title"
      >
        <i v-if="row.isKey" :class="['icon', 'icon-key-round', $style.key]" aria-label="主键"></i>
        <span v-else :class="$style.keySpacer" aria-hidden="true"></span>
        <span :class="$style.label">
          {{ row.label }}<span v-if="row.hint" :class="$style.hint">{{ row.hint }}</span>
        </span>
        <span v-if="row.required" :class="$style.required" aria-label="必填">*</span>
        <span :class="$style.type">{{ row.type }}</span>
        <Handle
          :id="row.handle"
          :type="isSource ? 'source' : 'target'"
          :position="handlePosition"
          :is-connectable="canvas.editable.value"
          :class="[$style.handle, { [$style.connected]: isConnected(row.handle) }]"
        />
      </li>
      <li v-if="!rows.length" :class="$style.empty">没有可映射的字段</li>
    </ul>
  </div>
</template>

<style module src="./index.module.css"></style>
