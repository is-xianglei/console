<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import CanvasPanel from './components/canvas-panel/index.vue'
import OpsPanel from './components/ops-panel/index.vue'
import { persistableStorage } from './split-storage'
import { provideNetworkExplorer } from './use-network-explorer'

defineOptions({ name: 'OntologyNetworkPage' })

/** 760px 以下改上下排列（上下分栏时画布仍保留足够高度）。 */
const NARROW_QUERY = '(max-width: 760px)'
const SPLIT_STORAGE_KEY = 'ontology-network-split'

const splitStorage = persistableStorage()
const splitItems = [
  { id: 'canvas', defaultSize: 72, minSize: 40 },
  { id: 'ops', defaultSize: 28, minSize: 20, maxSize: 55 },
]

const explorer = provideNetworkExplorer()

const narrow = ref(typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches)
let media: MediaQueryList | null = null
const onMediaChange = (event: MediaQueryListEvent) => { narrow.value = event.matches }
const orientation = computed(() => (narrow.value ? 'vertical' : 'horizontal'))

onMounted(() => {
  void explorer.loadOverview()
  explorer.loadGraph()
  media = window.matchMedia(NARROW_QUERY)
  narrow.value = media.matches
  media.addEventListener('change', onMediaChange)
})

onBeforeUnmount(() => {
  media?.removeEventListener('change', onMediaChange)
})
</script>

<template>
  <main :class="$style.page">
    <USplitter
      :class="$style.split"
      :orientation="orientation"
      :items="splitItems"
      :auto-save-id="SPLIT_STORAGE_KEY"
      :storage="splitStorage"
      :keyboard-resize-by="4"
    >
      <template #panel-0>
        <CanvasPanel />
      </template>
      <template #panel-1>
        <aside :class="$style.ops" aria-labelledby="network-ops-title">
          <OpsPanel />
        </aside>
      </template>
      <template #resize-handle>
        <span :class="$style.handle" aria-hidden="true"></span>
      </template>
    </USplitter>
  </main>
</template>

<style module src="./index.module.css"></style>
