<script setup lang="ts">
import { computed } from 'vue'
import { useCopy } from './use-copy'

defineOptions({ name: 'OntologyGraphDatabaseExport' })

const props = defineProps<{ script: string }>()

const FILE_NAME = 'schema.cypher'
const COPY_KEY = 'export-all'

const { copied, copy } = useCopy()

const lineCount = computed(() => props.script.split('\n').length)

function download() {
  const blob = new Blob([props.script], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = FILE_NAME
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div :class="$style.stack">
    <div :class="$style.exportHead">
      <h3 :class="$style.exportTitle">导出完整 Schema</h3>
      <div :class="$style.actions">
        <UButton icon="i-lucide-download" label="下载文件" color="neutral" variant="outline" @click="download" />
        <UButton
          :icon="copied === COPY_KEY ? 'i-lucide-check' : 'i-lucide-copy'"
          :label="copied === COPY_KEY ? '已复制' : '复制全部'"
          @click="copy(script, COPY_KEY)"
        />
      </div>
    </div>

    <section :class="$style.codeCard">
      <div :class="$style.codeHead">
        <span :class="$style.codeMeta">{{ FILE_NAME }}</span>
        <span :class="$style.codeLines">{{ lineCount }} lines</span>
      </div>
      <pre :class="[$style.code, $style.codeTall]">{{ script }}</pre>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
