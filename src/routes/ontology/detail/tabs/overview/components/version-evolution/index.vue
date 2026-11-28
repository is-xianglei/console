<script setup lang="ts">
import { ref, watch } from 'vue'
import * as versionsApi from '@/http/ontology/versions'
import type { VersionTree } from '@/interfaces/ontology/model'
import VersionGraph from '@/routes/ontology/detail/components/version-graph/index.vue'
import VersionLegend from '@/routes/ontology/detail/components/version-graph/legend.vue'

/** 总览「版本演化」：cytoscape 版本树，可回放；选中版本后可跳到历史版本弹窗里的同一行。 */
defineOptions({ name: 'OntologyVersionEvolution' })

const props = defineProps<{
  ontologyId: string
  /** 外壳刷新本体（发布、建分支等）后递增，触发重新拉取版本树 */
  reloadKey: number
}>()

const emit = defineEmits<{ open: [versionId: string] }>()

const tree = ref<VersionTree | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const selected = ref<string | null>(null)
let requestSeq = 0

async function load() {
  const id = props.ontologyId
  const seq = ++requestSeq
  loading.value = true
  loadError.value = null
  try {
    const value = await versionsApi.getVersionTree(id)
    if (seq !== requestSeq) return
    tree.value = value
  } catch (error) {
    if (seq !== requestSeq) return
    loadError.value = error instanceof Error ? error.message : '版本树加载失败'
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(() => [props.ontologyId, props.reloadKey], () => void load(), { immediate: true })
</script>

<template>
  <section :class="$style.evolution" aria-label="版本演化">
    <div :class="$style.head">
      <span :class="$style.title"><i aria-hidden="true"></i>版本演化</span>
      <VersionLegend />
    </div>

    <USkeleton v-if="loading && !tree" :class="$style.placeholder" />
    <div v-else-if="loadError && !tree" :class="[$style.placeholder, $style.state]">
      <span>{{ loadError }}</span>
      <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="xs" @click="load" />
    </div>
    <div v-else-if="!tree?.versions.length" :class="[$style.placeholder, $style.state]">暂无版本</div>
    <VersionGraph
      v-else
      v-model:selected="selected"
      :versions="tree.versions"
      :current-release-id="tree.current_release_id"
      :min-height="240"
      playback
      open-label="在历史版本中查看"
      @open="(id: string) => emit('open', id)"
    />
  </section>
</template>

<style module src="./index.module.css"></style>
