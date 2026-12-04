<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GateSummary } from '@/interfaces/ontology/exploration'

defineOptions({ name: 'ExplorationGateBar' })

const props = defineProps<{
  readiness: GateSummary
  activeGate?: string | null
}>()

const emit = defineEmits<{ select: [key: string] }>()
const open = ref(false)
const passed = computed(() => props.readiness.gates.filter((gate) => gate.passed).length)

function select(key: string) {
  open.value = false
  emit('select', key)
}

function stateOf(gate: GateSummary['gates'][number], current: string | null): string {
  if (gate.blocking.length) return gate.key === current ? 'current' : 'blocking'
  if (gate.advisory.length) return 'advisory'
  return 'passed'
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ side: 'right', align: 'start', sideOffset: 12 }">
    <button type="button" :class="$style.summary" :data-ready="readiness.ready">
      <span :class="$style.summaryIcon"><UIcon name="i-lucide-shield-check" /></span>
      <span :class="$style.summaryBody">
        <span :class="$style.summaryTitle">质量门 <span>{{ passed }}/{{ readiness.gates.length }}</span></span>
        <span :class="$style.summaryDescription">{{ readiness.ready ? '全部通过 · 可生成本体模型' : `待完善 · ${readiness.current_label ?? '查看阻塞项'}` }}</span>
      </span>
      <UIcon name="i-lucide-chevron-right" :class="$style.chevron" />
    </button>
    <template #content>
      <nav :class="$style.bar" aria-label="质量门">
        <p :class="$style.popoverTitle">质量门检查 <span>{{ passed }}/{{ readiness.gates.length }} 通过</span></p>
        <button
          v-for="(gate, index) in readiness.gates"
          :key="gate.key"
          type="button"
          :class="[$style.gate, $style[stateOf(gate, readiness.current_gate)]]"
          :aria-current="gate.key === activeGate ? 'step' : undefined"
          @click="select(gate.key)"
        >
          <span :class="$style.index">{{ index + 1 }}</span>
          <span :class="$style.label">{{ gate.label }}</span>
          <span v-if="gate.blocking.length" :class="$style.count">{{ gate.blocking.length }} 项待完善</span>
          <UIcon
            v-else-if="gate.passed && !gate.advisory.length"
            name="i-lucide-check"
            :class="$style.mark"
          />
          <span v-else :class="$style.mark" aria-hidden="true">·</span>
        </button>
      </nav>
    </template>
  </UPopover>
</template>

<style module src="./index.module.css"></style>
