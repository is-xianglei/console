<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import * as workspaceApi from '@/http/ontology/workspace'
import type { VersionSemanticLayer } from '@/interfaces/ontology/model'
import { renderMarkdown } from '@/utils'
import { activeSectionAt, splitMarkdownSections, tocSections } from '../../doc-sections'
import { DOC_IMAGE_ATTR, decorateDocImages, imageLabel } from '../../doc-images'
import ImagePreview from '@/components/image-preview/index.vue'

defineOptions({ name: 'OntologyStructureDocModal' })

const props = defineProps<{
  ontologyId: number
  ontologyName: string
  versionId: number
  versionLabel: string
}>()

const open = defineModel<boolean>('open', { default: false })

const loading = ref(false)
const loadError = ref<string | null>(null)
const semantic = shallowRef<VersionSemanticLayer | null>(null)
/** 已加载的版本：同一版本重复打开不再请求。 */
const loadedVersionId = ref<number | null>(null)
const activeId = ref<string | null>(null)
const scrollRef = ref<HTMLElement | null>(null)
const sectionEls = new Map<string, HTMLElement>()

const documentMd = computed(() => semantic.value?.document_md ?? '')
/** 下载文件名：文档自带标题，没有时叫「需求文档」（照参考）。 */
const documentTitle = computed(() => semantic.value?.document_title?.trim() || '需求文档')
const hasContent = computed(() => documentMd.value.trim().length > 0)
const sections = computed(() => splitMarkdownSections(documentMd.value).map((section) => ({
  ...section,
  html: decorateDocImages(renderMarkdown(section.markdown)),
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
    loadError.value = error instanceof Error ? error.message : ''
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

// ===== 正文图片放大 =====
const previewOpen = ref(false)
const preview = shallowRef<{ src: string; label: string; width: number; height: number } | null>(null)

/** 正文是 v-html，图片按钮的点击在容器上统一接；图片还没加载出尺寸时不打开（同参考）。 */
function onDocClick(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target.closest(`[${DOC_IMAGE_ATTR}]`) : null
  const img = target?.querySelector('img')
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  preview.value = {
    src: img.currentSrc || img.src,
    label: imageLabel(img.getAttribute('alt')),
    width: img.naturalWidth,
    height: img.naturalHeight,
  }
  previewOpen.value = true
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
  <UModal v-model:open="open" title="业务文档" :ui="{ content: $style.content }">
    <template #content>
      <div :class="$style.shell">
        <aside :class="$style.aside">
          <div :class="$style.asideHead">
            <span>业务文档</span>
            <span v-if="toc.length" :class="$style.asideCount">共 {{ toc.length }} 节</span>
          </div>
          <nav :class="$style.toc" aria-label="需求文档目录">
            <p v-if="loading" :class="$style.tocHint">加载中…</p>
            <p v-else-if="!toc.length" :class="$style.tocHint">{{ hasContent ? '本文档没有小节标题' : '暂无可展示的文档目录。' }}</p>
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
        </aside>

        <div :class="$style.main">
          <header :class="$style.mainHead">
            <div :class="$style.titleRow">
              <span :class="$style.titleText" :title="ontologyName || undefined">{{ ontologyName || '本体' }}</span>
              <span v-if="versionLabel" :class="$style.versionBadge" title="需求文档在生成该版本时冻结为快照，随版本可追溯">发布版本 {{ versionLabel }}</span>
            </div>
            <div :class="$style.headActions">
              <UButton v-if="hasContent" icon="i-lucide-download" label="下载 .md" color="neutral" variant="outline" size="sm" @click="download" />
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭业务文档" @click="open = false" />
            </div>
          </header>

          <div v-if="loading" :class="$style.state" aria-busy="true">
            <span class="sr-only">正在查询当前版本关联的需求文档…</span>
            <USkeleton v-for="n in 6" :key="n" :class="$style.skeletonLine" />
          </div>

          <UEmpty
            v-else-if="loadError !== null"
            :class="$style.empty"
            variant="naked"
            icon="i-lucide-circle-alert"
            title="需求文档读取失败"
            :description="loadError || undefined"
          >
            <template #actions>
              <UButton icon="i-lucide-refresh-cw" label="重新加载" color="neutral" variant="outline" @click="load" />
            </template>
          </UEmpty>

          <UEmpty v-else-if="!semantic" :class="$style.empty" variant="naked" icon="i-lucide-file-text" title="当前版本没有关联的需求文档" />

          <UEmpty v-else-if="!hasContent" :class="$style.empty" variant="naked" icon="i-lucide-file-text" title="需求文档内容为空" />

          <div v-else ref="scrollRef" :class="$style.doc" @scroll.passive="onScroll" @click="onDocClick">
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
      </div>

      <ImagePreview
        v-if="preview"
        v-model:open="previewOpen"
        :src="preview.src"
        :label="preview.label"
        :width="preview.width"
        :height="preview.height"
      />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
