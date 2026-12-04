<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import type { ExplorationSessionDetail } from '@/interfaces/ontology/exploration'

const MappingWorkspace = defineAsyncComponent(() => import('../../../mapping/index.vue'))

defineOptions({ name: 'ExploreMappingPanel' })

const props = defineProps<{
  detail: ExplorationSessionDetail
  refreshKey: number
}>()

const emit = defineEmits<{
  model: []
  saved: []
  dirtyChange: [dirty: boolean]
}>()

const versionId = computed(() => props.detail.context.target_id)
</script>

<template>
  <section :class="$style.panel" aria-label="数据映射工作区">
    <MappingWorkspace
      v-if="versionId"
      :key="`${detail.ontology_id}:${versionId}`"
      embedded
      :ontology-id="detail.ontology_id"
      :version-id="versionId"
      :refresh-key="refreshKey"
      :read-only="!detail.editable"
      @model="emit('model')"
      @saved="emit('saved')"
      @dirty-change="emit('dirtyChange', $event)"
    />
    <UEmpty
      v-else
      :class="$style.empty"
      icon="i-lucide-link"
      title="当前会话尚未绑定本体版本"
      description="绑定版本后，可在这里配置数据资产与本体属性的映射。"
      variant="naked"
    />
  </section>
</template>

<style module src="./index.module.css"></style>
