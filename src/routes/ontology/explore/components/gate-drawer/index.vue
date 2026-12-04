<script setup lang="ts">
import { computed } from 'vue'
import type { GateIssue, GateSummary } from '@/interfaces/ontology/exploration'

defineOptions({ name: 'ExplorationGateDrawer' })

const props = defineProps<{
  open: boolean
  readiness: GateSummary
  gateKey: string | null
}>()

const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const gate = computed(
  () => props.readiness.gates.find((item) => item.key === props.gateKey) ?? null,
)

const issues = computed(() =>
  gate.value
    ? [
        ...gate.value.blocking.map((issue) => ({ issue, blocking: true })),
        ...gate.value.advisory.map((issue) => ({ issue, blocking: false })),
      ]
    : [],
)

function meta(issue: GateIssue): string {
  return [issue.name, issue.field, issue.target_name].filter(Boolean).join(' · ')
}
</script>

<template>
  <USlideover
    :open="open"
    :title="gate?.label ?? '质量门'"
    side="right"
    :ui="{ content: 'sm:max-w-[480px]' }"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <div :class="$style.body">
        <p v-if="readiness.ready" :class="$style.done">
          <UIcon name="i-lucide-check" />
          十道门全部通过
        </p>
        <p v-else-if="!issues.length" :class="$style.done">
          <UIcon name="i-lucide-check" />
          这道门已通过
        </p>
        <article
          v-for="(entry, index) in issues"
          :key="`${entry.issue.code}-${entry.issue.id ?? entry.issue.name}-${index}`"
          :class="$style.issue"
        >
          <UIcon
            :name="entry.blocking ? 'i-lucide-circle-alert' : 'i-lucide-info'"
            :class="[$style.icon, entry.blocking ? $style.blocking : $style.advisory]"
          />
          <div :class="$style.content">
            <p>{{ entry.issue.message }}</p>
            <p v-if="meta(entry.issue)" :class="$style.meta">{{ meta(entry.issue) }}</p>
          </div>
        </article>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
