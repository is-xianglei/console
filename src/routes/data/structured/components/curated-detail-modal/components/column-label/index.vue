<script setup lang="ts">
import { computed } from 'vue'
import type { DatasetSchemaColumn } from '@/interfaces/data-integration/model'
import { fieldTypeLabel } from '../../../../field-contract'
import { columnDisplayText } from '../../review-model'

/** 审核表的列头：列名、未设置字段名称、主键 / 非空、类型，所有表通用。 */
defineOptions({ name: 'ReviewColumnLabel' })

const props = defineProps<{
  name: string
  pkCols: readonly string[]
  meta?: DatasetSchemaColumn
}>()

const isPrimaryKey = computed(() => props.pkCols.includes(props.name))
const required = computed(() => isPrimaryKey.value || props.meta?.nullable === false)
const text = computed(() => columnDisplayText(props.name, props.meta))
</script>

<template>
  <span :class="$style.label" :title="text !== name ? `字段标识：${name}` : undefined">
    <span>{{ text }}</span>
    <UBadge
      v-if="meta?.display_name_configured === false"
      label="未设置字段名称"
      color="warning"
      variant="outline"
      size="xs"
      title="来源字段契约中没有保存字段名称，当前仅显示字段标识"
    />
    <UBadge
      v-if="isPrimaryKey"
      label="主键 · 非空"
      icon="i-lucide-key-round"
      color="warning"
      variant="soft"
      size="xs"
      title="主键列：已校验全量非空，用于稳定识别数据行"
    />
    <UBadge v-else-if="required" label="非空" color="error" variant="soft" size="xs" />
    <UBadge v-if="meta?.type" :label="fieldTypeLabel(meta.type)" color="neutral" variant="soft" size="xs" />
  </span>
</template>

<style module>
.label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
</style>
