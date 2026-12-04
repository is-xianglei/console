<script setup lang="ts">
import { computed } from 'vue'
import type { BusinessCanvas, CanvasElement, CanvasKind } from '@/interfaces/ontology/exploration'
import { MODEL_INFO, modelLabel, resolveModel } from '../model'

defineOptions({ name: 'ExplorationEntityReference' })
const props = defineProps<{ canvas: BusinessCanvas; name: string; preferred?: CanvasKind }>()
const emit = defineEmits<{ navigate: [kind: CanvasKind, element: CanvasElement] }>()
const hit = computed(() => resolveModel(props.canvas, props.name, props.preferred))
</script>

<template>
  <button
    v-if="hit"
    type="button"
    :class="$style.reference"
    :data-kind="hit.kind"
    :aria-label="`打开关联模型：${modelLabel(hit.element)}`"
    @click="emit('navigate', hit.kind, hit.element)"
  >
    <UIcon :name="MODEL_INFO[hit.kind].icon" />
    <span>{{ modelLabel(hit.element) }}</span>
    <UIcon name="i-lucide-arrow-right" />
  </button>
  <span v-else :class="[$style.reference, $style.unresolved]" title="尚未在画布中唯一确定">
    <UIcon name="i-lucide-circle-help" />
    <span>{{ name || '未指定关联模型' }}</span>
  </span>
</template>

<style module src="./index.module.css"></style>
