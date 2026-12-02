<script setup lang="ts">
import type { Sentinel } from '@/interfaces/ontology/model'
import { sentinelTimingLabel } from '../../sentinel-draft'
import type { DefinitionLoadState } from './use-sentinel-panel'

defineOptions({ name: 'OntologySentinelDefinitionList' })

defineProps<{
  list: Sentinel[]
  definitionLoadState: DefinitionLoadState
  definitionEditable: boolean
  operationalEditable: boolean
  operationalBusyId: string | null
  objectTypeName: (id: string) => string
}>()

const emit = defineEmits<{
  create: []
  edit: [sentinel: Sentinel]
  toggle: [sentinel: Sentinel]
  remove: [sentinel: Sentinel]
  operate: [sentinel: Sentinel, patch: { enabled?: boolean; muted?: boolean }]
}>()
</script>

<template>
  <p v-if="definitionLoadState === 'loading' && list.length === 0" role="status" :class="$style.empty">正在加载当前发布的哨兵定义…</p>
  <UButton
    v-if="definitionEditable"
    icon="i-lucide-plus"
    label="新建哨兵"
    color="neutral"
    variant="outline"
    block
    @click="emit('create')"
  />
  <div v-for="sentinel in list" :key="sentinel.id" :class="$style.card">
    <div :class="$style.cardHead">
      <span :class="$style.cardTitle">
        <span :class="[$style.dot, sentinel.enabled && $style.dotOn]" aria-hidden="true" />
        <span :class="$style.cardName">{{ sentinel.display_name || sentinel.name }}</span>
        <UBadge v-if="sentinel.muted" label="静默" color="warning" variant="subtle" size="sm" />
      </span>
      <span v-if="definitionEditable" :class="$style.cardActions">
        <UButton label="编辑" size="xs" color="neutral" variant="ghost" @click="emit('edit', sentinel)" />
        <UButton :label="sentinel.enabled ? '停用' : '启用'" size="xs" color="neutral" variant="ghost" @click="emit('toggle', sentinel)" />
        <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" aria-label="删除哨兵" @click="emit('remove', sentinel)" />
      </span>
      <span v-if="operationalEditable" :class="$style.cardActions">
        <UButton
          :label="sentinel.enabled ? '停用' : '启用'"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="operationalBusyId === sentinel.id"
          @click="emit('operate', sentinel, { enabled: !sentinel.enabled })"
        />
        <UButton
          :label="sentinel.muted ? '解除静默' : '静默'"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="operationalBusyId === sentinel.id"
          @click="emit('operate', sentinel, { muted: !sentinel.muted })"
        />
      </span>
    </div>
    <div :class="$style.meta">
      <span>监听：{{ (sentinel.bindings ?? []).map((binding) => `${objectTypeName(binding.object_type_id)}(${binding.alias})`).join('、') }}</span>
      <span v-if="sentinel.condition">条件：<code :class="$style.code">{{ sentinel.condition }}</code></span>
      <span>动作：{{ sentinel.action_ids?.length || 0 }} 个 · 时机：{{ sentinelTimingLabel(sentinel) }}</span>
    </div>
  </div>
  <p v-if="definitionLoadState === 'ready' && list.length === 0" :class="$style.empty">还没有哨兵</p>
</template>

<style module src="./index.module.css"></style>
