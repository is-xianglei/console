<script setup lang="ts">
import { computed } from 'vue'
import { resolveInstanceValueDisplay } from '../../instance-format'

/** 实例值单元：表格与详情抽屉共用，同一个值在两处显示一致。 */
defineOptions({ name: 'InstanceValue' })

const props = withDefaults(defineProps<{
  value: unknown
  type?: string | null
  /** 表格里单行省略；抽屉里完整换行。 */
  wrap?: boolean
}>(), {
  type: undefined,
  wrap: false,
})

const display = computed(() => resolveInstanceValueDisplay(props.value, props.type))
const title = computed(() => {
  const current = display.value
  if (current.kind === 'empty') return undefined
  if (current.kind === 'date' || current.kind === 'datetime') return current.raw
  return props.wrap ? undefined : current.text
})
</script>

<template>
  <span v-if="display.kind === 'empty'" :class="$style.empty">—</span>
  <span
    v-else
    :class="[$style.value, { [$style.wrap]: wrap }]"
    :data-kind="display.kind"
    :title="title"
  >{{ display.text }}</span>
</template>

<style module>
.empty {
  color: var(--text-dim);
}

.value {
  display: block;
  max-width: 280px;
  overflow: hidden;
  color: var(--text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.value[data-kind='number'],
.value[data-kind='date'],
.value[data-kind='datetime'] {
  font-variant-numeric: tabular-nums;
}

.value[data-kind='array'],
.value[data-kind='object'] {
  color: var(--text-secondary);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
}

.wrap {
  max-width: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
