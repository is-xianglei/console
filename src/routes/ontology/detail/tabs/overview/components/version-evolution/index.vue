<script setup lang="ts">
import { ref, watch } from 'vue'
import * as versionsApi from '@/http/ontology/versions'
import type { VersionTree } from '@/interfaces/ontology/model'
import VersionGraph from '@/routes/ontology/detail/components/version-graph/index.vue'
import VersionLegend from '@/routes/ontology/detail/components/version-graph/legend.vue'

/** 总览「版本演化」：cytoscape 版本树，可回放；选中版本后可跳到历史版本弹窗里的同一行。 */
defineOptions({ name: 'OntologyVersionEvolution' })

const props = defineProps<{
  ontologyId: number
  /** 外壳刷新本体（发布、建分支等）后递增，触发重新拉取版本树 */
  reloadKey: number
}>()

const emit = defineEmits<{ open: [versionId: number] }>()

const tree = ref<VersionTree | null>(null)
const loading = ref(false)
const loadFailed = ref(false)
const selected = ref<number | null>(null)
let requestSeq = 0

async function load() {
  const id = props.ontologyId
  const seq = ++requestSeq
  loading.value = true
  loadFailed.value = false
  try {
    const value = await versionsApi.getVersionTree(id)
    if (seq !== requestSeq) return
    tree.value = value
  } catch {
    if (seq !== requestSeq) return
    loadFailed.value = true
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
      <VersionLegend scheme="evolution" />
    </div>

    <USkeleton v-if="loading && !tree" :class="$style.placeholder" />
    <div v-else-if="loadFailed && !tree" :class="[$style.placeholder, $style.state]" role="alert">
      <strong :class="$style.stateTitle">版本演化读取失败</strong>
      <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="xs" @click="load" />
    </div>
    <div v-else-if="!tree?.versions.length" :class="[$style.placeholder, $style.state]">
      <strong :class="$style.stateTitle">暂无版本演化记录</strong>
      <span>创建版本分支后将在这里形成演化轨迹</span>
    </div>
    <VersionGraph
      v-else
      v-model:selected="selected"
      :versions="tree.versions"
      :current-release-id="tree.current_release_id"
      scheme="evolution"
      :min-height="88"
      playback
      open-label="在历史版本中查看"
      @open="(id: number) => emit('open', id)"
    />
  </section>
</template>

<style module src="./index.module.css"></style>
