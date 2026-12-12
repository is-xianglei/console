<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Sentinel } from '@/interfaces/ontology/model'
import { createEmptySentinelDraft, sentinelToDraft } from '../../sentinel-draft'
import type { GraphWorkspaceStore } from '../../store'
import CdcStatus from './cdc-status.vue'
import DefinitionEditor from './definition-editor.vue'
import DefinitionList from './definition-list.vue'
import FiringHistory from './firing-history.vue'
import { useSentinelPanel, type SentinelPanelTab } from './use-sentinel-panel'

defineOptions({ name: 'OntologySentinelPanel' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: [] }>()

const open = ref(true)
const panel = useSentinelPanel(props.store)
const {
  draft,
  tab,
  list,
  firings,
  definitionLoadState,
  error,
  workspaceMode,
  runtimeAccessible,
  definitionEditable,
  operationalEditable,
  operationalBusyId,
  busy,
  manualRunFiringIds,
  cdcStatus,
} = panel

const pendingRemove = ref<Sentinel | null>(null)

const tabItems = computed(() => [
  { label: `哨兵 (${definitionLoadState.value === 'loading' && list.value.length === 0 ? '…' : list.value.length})`, value: 'list' },
  { label: `触发日志 (${firings.value.length})`, value: 'firings' },
])

const stageBanner = computed(() => {
  if (runtimeAccessible.value) return '当前定义来自不可变发布快照。发布态只允许幂等启停与静默控制；结构修改请进入草稿版本。'
  if (workspaceMode.value === 'draft') return '草稿态可编辑哨兵定义，但不会评估条件或执行动作。'
  if (workspaceMode.value === 'trial') return '正在查看冻结的哨兵定义和隔离试跑评估；触发与修改均不可操作。'
  return '哨兵定义完整可见；历史或归档版本不读取当前正式触发记录，也不可修改。'
})

function confirmRemove() {
  if (pendingRemove.value) panel.removeSentinel(pendingRemove.value)
  pendingRemove.value = null
}
</script>

<template>
  <USlideover
    v-model:open="open"
    title="哨兵引擎"
    side="right"
    :ui="{ content: 'sm:max-w-[640px]', body: 'p-0 sm:p-0 overflow-hidden flex flex-col' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #actions>
      <UTooltip text="只有当前发布态可以手动触发哨兵" :disabled="runtimeAccessible">
        <UButton
          icon="i-lucide-zap"
          label="手动触发"
          size="sm"
          :loading="busy"
          :disabled="busy || !runtimeAccessible"
          @click="panel.runNow"
        />
      </UTooltip>
    </template>

    <template #body>
      <div :class="$style.layout">
        <UTabs
          :model-value="tab"
          :items="tabItems"
          :content="false"
          size="sm"
          variant="link"
          :class="$style.tabs"
          @update:model-value="(value) => (tab = value as SentinelPanelTab)"
        />

        <div :class="$style.scroll">
          <UAlert role="status" :color="runtimeAccessible ? 'info' : 'warning'" variant="subtle" :description="stageBanner" />
          <UAlert v-if="error" color="error" variant="subtle" :description="error" />
          <CdcStatus v-if="runtimeAccessible && cdcStatus" :status="cdcStatus" />

          <DefinitionList
            v-if="tab === 'list' && !draft"
            :list="list"
            :definition-load-state="definitionLoadState"
            :definition-editable="definitionEditable"
            :operational-editable="operationalEditable"
            :operational-busy-id="operationalBusyId"
            :object-type-name="panel.objectTypeName"
            @create="draft = createEmptySentinelDraft()"
            @edit="(sentinel) => (draft = sentinelToDraft(sentinel))"
            @toggle="panel.toggleDraftSentinel"
            @remove="(sentinel) => (pendingRemove = sentinel)"
            @operate="panel.updateOperationalState"
          />

          <DefinitionEditor
            v-if="tab === 'list' && draft"
            :draft="draft"
            :object-types="panel.objectTypes.value"
            :link-types="panel.linkTypes.value"
            :actions="panel.actions.value"
            :object-type-name="panel.objectTypeName"
            :properties-of="panel.propertiesOf"
            @update:draft="(next) => (draft = next)"
            @save="panel.saveDraft"
            @cancel="draft = null"
          />

          <FiringHistory v-if="tab === 'firings'" :firings="firings" :actions="panel.actions.value" :manual-run-firing-ids="manualRunFiringIds" />
        </div>
      </div>

      <UModal
        :open="pendingRemove !== null"
        title="删除该哨兵？"
        description="触发历史会保留。"
        @update:open="(value: boolean) => { if (!value) pendingRemove = null }"
      >
        <template #footer>
          <UButton label="取消" color="neutral" variant="outline" @click="pendingRemove = null" />
          <UButton label="删除" color="error" @click="confirmRemove" />
        </template>
      </UModal>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
