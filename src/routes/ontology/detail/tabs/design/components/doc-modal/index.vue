<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import * as workspaceApi from '@/http/ontology/workspace'
import type { VersionSemanticLayer } from '@/interfaces/ontology/model'
import { renderMarkdown } from '@/utils'
import { activeSectionAt, splitMarkdownSections, tocSections } from '../../doc-sections'

defineOptions({ name: 'OntologyStructureDocModal' })

const props = defineProps<{
  ontologyId: string
  versionId: string
  versionLabel: string
}>()

const open = defineModel<boolean>('open', { default: false })

const loading = ref(false)
const loadError = ref<string | null>(null)
const semantic = shallowRef<VersionSemanticLayer | null>(null)
/** 已加载的版本：同一版本重复打开不再请求。 */
const loadedVersionId = ref<string | null>(null)
const activeId = ref<string | null>(null)
const scrollRef = ref<HTMLElement | null>(null)
const sectionEls = new Map<string, HTMLElement>()

const documentMd = computed(() => semantic.value?.documentMd ?? '')
const documentTitle = computed(() => semantic.value?.documentTitle?.trim() || '业务文档')
const hasContent = computed(() => documentMd.value.trim().length > 0)
const sections = computed(() => splitMarkdownSections(documentMd.value).map((section) => ({
  ...section,
  html: renderMarkdown(section.markdown),
})))
const toc = computed(() => tocSections(sections.value))

async function load() {
  const versionId = props.versionId
  loading.value = true
  loadError.value = null
  try {
    const result = await workspaceApi.getVersionSemantic(props.ontologyId, versionId)
    if (versionId !== props.versionId) return
    semantic.value = result.semantic
    loadedVersionId.value = versionId
    activeId.value = toc.value[0]?.id ?? null
    await nextTick()
    scrollRef.value?.scrollTo({ top: 0 })
  } catch (error) {
    if (versionId !== props.versionId) return
    loadError.value = error instanceof Error ? error.message : '业务文档加载失败'
  } finally {
    if (versionId === props.versionId) loading.value = false
  }
}

watch([open, () => props.versionId], ([isOpen, versionId]) => {
  if (isOpen && loadedVersionId.value !== versionId && !loading.value) void load()
}, { immediate: true })

function setSectionEl(id: string, el: unknown) {
  if (el instanceof HTMLElement) sectionEls.set(id, el)
  else sectionEls.delete(id)
}

function jumpTo(id: string) {
  activeId.value = id
  sectionEls.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onScroll() {
  const container = scrollRef.value
  if (!container) return
  const top = container.getBoundingClientRect().top
  const offsets = sections.value.flatMap((section) => {
    const el = sectionEls.get(section.id)
    return el ? [{ id: section.id, top: el.getBoundingClientRect().top - top }] : []
  })
  const current = activeSectionAt(offsets)
  if (current) activeId.value = current
}

function download() {
  if (!hasContent.value) return
  const url = URL.createObjectURL(new Blob([documentMd.value], { type: 'text/markdown;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${documentTitle.value}.md`
  anchor.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <UModal
    v-model:open="open"
    :ui="{
      content: $style.content,
      header: $style.header,
      wrapper: $style.wrapper,
      close: $style.close,
      body: $style.body,
    }"
  >
    <template #title>
      <span :class="$style.titleText">{{ documentTitle }}</span>
      <UBadge :label="versionLabel" color="neutral" variant="subtle" size="md" />
    </template>
    <template #actions>
      <UButton v-if="hasContent" icon="i-lucide-download" label="下载 .md" color="neutral" variant="outline" @click="download" />
    </template>

    <template #body>
      <div v-if="loading" :class="$style.state" aria-busy="true">
        <USkeleton v-for="n in 6" :key="n" :class="$style.skeletonLine" />
      </div>

      <UEmpty v-else-if="loadError" :class="$style.empty" variant="naked" icon="i-lucide-cloud-off" title="业务文档加载失败" :description="loadError">
        <template #actions>
          <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load" />
        </template>
      </UEmpty>

      <UEmpty v-else-if="!semantic" :class="$style.empty" variant="naked" icon="i-lucide-file-text" title="当前版本没有业务文档" />

      <UEmpty v-else-if="!hasContent" :class="$style.empty" variant="naked" icon="i-lucide-file-text" title="业务文档内容为空" />

      <div v-else :class="$style.layout">
        <nav v-if="toc.length" :class="$style.toc" aria-label="文档目录">
          <button
            v-for="section in toc"
            :key="section.id"
            type="button"
            :class="[$style.tocItem, { [$style.tocActive]: activeId === section.id }]"
            :style="{ paddingLeft: `${10 + (Math.min(section.level, 4) - 1) * 12}px` }"
            :aria-current="activeId === section.id ? 'true' : undefined"
            :title="section.title"
            @click="jumpTo(section.id)"
          >
            {{ section.title }}
          </button>
        </nav>
        <div ref="scrollRef" :class="$style.doc" @scroll.passive="onScroll">
          <div :class="$style.docInner">
            <div
              v-for="section in sections"
              :key="section.id"
              :ref="(el) => setSectionEl(section.id, el)"
              class="md"
              :class="$style.section"
              v-html="section.html"
            ></div>
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
