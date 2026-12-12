<script setup lang="ts">
import { computed } from 'vue'
import { instanceSourceLabel } from '../../instance-format'

/** 实例来源标签：按来源着色（照参考），表格和详情抽屉共用。 */
defineOptions({ name: 'InstanceSourceChip' })

const props = defineProps<{ source?: string | null }>()

const TONES: Record<string, string> = {
  pipeline: 'primary',
  collector: 'info',
  action: 'think',
  import: 'info',
}

const tone = computed(() => TONES[(props.source ?? '').trim()] ?? 'neutral')
</script>

<template>
  <span :class="$style.chip" :data-tone="tone">{{ instanceSourceLabel(source) }}</span>
</template>

<style module>
.chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--tone) 14%, transparent);
  color: var(--tone);
  font-size: var(--fs-xs);
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
}

.chip[data-tone='primary'] {
  --tone: var(--ui-primary);
}

.chip[data-tone='info'] {
  --tone: var(--status-info);
}

.chip[data-tone='think'] {
  --tone: var(--status-think);
}

.chip[data-tone='neutral'] {
  background: var(--ui-bg-accented);
  color: var(--text-muted);
}
</style>
