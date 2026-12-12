<script setup lang="ts">
import { computed } from 'vue'
import { resolveInstanceValueDisplay } from '../../instance-format'

/** 实例值单元：表格与详情抽屉共用，同一个值在两处显示一致。照参考显示完整值，可换行。 */
defineOptions({ name: 'InstanceValue' })

const props = withDefaults(defineProps<{
  value: unknown
  type?: string | null
  /** 表格里最宽 30rem；抽屉里不限宽。 */
  wrap?: boolean
}>(), {
  type: undefined,
  wrap: false,
})

const display = computed(() => resolveInstanceValueDisplay(props.value, props.type))
// 日期时间显示的是本地化后的值，悬停看原始值
const title = computed(() => {
  const current = display.value
  return current.kind === 'date' || current.kind === 'datetime' ? current.raw : undefined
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
  max-width: 30rem;
  color: var(--text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.value[data-kind='number'],
.value[data-kind='date'],
.value[data-kind='datetime'] {
  font-variant-numeric: tabular-nums;
}

/* 日期时间不折行；数组是单行 JSON（照参考） */
.value[data-kind='date'],
.value[data-kind='datetime'],
.value[data-kind='array'] {
  white-space: nowrap;
}

.value[data-kind='array'],
.value[data-kind='object'] {
  color: var(--text-secondary);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
}

.wrap {
  max-width: none;
}

.wrap[data-kind='array'] {
  white-space: pre-wrap;
}
</style>
