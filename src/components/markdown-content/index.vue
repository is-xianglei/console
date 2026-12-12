<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ImagePreview from '@/components/image-preview/index.vue'
import { renderMarkdown } from '@/utils/markdown'
import { renderMermaid, type DiagramPalette } from '@/utils/mermaid'

defineOptions({ name: 'MarkdownContent', inheritAttrs: false })

const props = withDefaults(defineProps<{ text: string; deferDiagrams?: boolean }>(), { deferDiagrams: false })
const root = ref<HTMLElement | null>(null)
const themeRevision = ref(0)
const html = computed(() => renderMarkdown(props.text, { mermaid: true }))
const previewOpen = ref(false)
const preview = ref<{ src: string; label: string; width: number; height: number } | null>(null)
let previewUrl: string | undefined
let selectedDiagram: HTMLElement | null = null
let observer: MutationObserver | undefined

function releasePreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl)
  previewUrl = undefined
}

function showDiagram(diagram: HTMLElement) {
  const svg = diagram.querySelector<SVGSVGElement>('[data-mermaid-svg] > svg')
  if (!svg) return
  const { width, height } = svg.viewBox.baseVal
  if (width <= 0 || height <= 0) return
  // 复用已有图片预览，用独立 SVG 图像保留矢量清晰度，也避免与缩略图重复 DOM ID。
  const image = svg.cloneNode(true) as SVGSVGElement
  image.setAttribute('width', String(width))
  image.setAttribute('height', String(height))
  image.style.width = `${width}px`
  image.style.height = `${height}px`
  image.style.maxWidth = 'none'
  image.style.maxHeight = 'none'
  const src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(image)], { type: 'image/svg+xml' }))
  releasePreview()
  previewUrl = src
  selectedDiagram = diagram
  preview.value = { src, width, height, label: diagram.dataset.mermaidLabel || '图表预览' }
  previewOpen.value = true
}

function onClick(event: MouseEvent) {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-mermaid-preview]') : null
  const diagram = button?.closest<HTMLElement>('[data-mermaid-source]')
  if (diagram?.dataset.mermaidState === 'ready' && root.value?.contains(diagram)) showDiagram(diagram)
}

function onPreviewClosed() {
  if (previewOpen.value) return
  selectedDiagram?.querySelector<HTMLElement>('[data-mermaid-preview]')?.focus({ preventScroll: true })
  selectedDiagram = null
  releasePreview()
}

function diagramLabel(diagram: HTMLElement) {
  let previous = diagram.previousElementSibling
  while (previous) {
    if (/^H[1-6]$/.test(previous.tagName)) return previous.textContent?.trim() || '图表预览'
    previous = previous.previousElementSibling
  }
  return /^erDiagram\b/m.test(diagram.dataset.mermaidSource || '') ? '对象与关系（ER）' : '图表预览'
}

watch([html, () => props.deferDiagrams], () => { previewOpen.value = false })

function palette(element: HTMLElement): DiagramPalette {
  const style = getComputedStyle(element)
  const value = (name: string) => style.getPropertyValue(name).trim()
  return {
    dark: document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark',
    background: value('--bg-deep'), surface: value('--bg-panel'), text: value('--text-primary'),
    border: value('--border'), accent: value('--accent-agent'), font: value('--font-body'),
  }
}

watch([root, html, () => props.deferDiagrams, themeRevision], ([element], _previous, onCleanup) => {
  let cancelled = false
  onCleanup(() => { cancelled = true })
  if (!element) return
  const diagrams = [...element.querySelectorAll<HTMLElement>('[data-mermaid-source]')]
  if (props.deferDiagrams) {
    for (const diagram of diagrams) {
      diagram.dataset.mermaidState = 'source'
      diagram.removeAttribute('aria-busy')
    }
    return
  }
  const colors = diagrams.length ? palette(element) : null
  const isCurrent = () => !cancelled && element.isConnected
  void (async () => {
    for (const [index, diagram] of diagrams.entries()) {
      if (!isCurrent() || !colors) return
      diagram.setAttribute('aria-busy', 'true')
      try {
        const svg = await renderMermaid(diagram.dataset.mermaidSource ?? '', colors, isCurrent)
        if (svg === null || !isCurrent()) return
        const target = diagram.querySelector<HTMLElement>('[data-mermaid-svg]')!
        // SVG 已由 Mermaid strict 模式清洗；不绑定图内脚本与点击回调。
        target.innerHTML = svg
        const image = target.querySelector('svg')
        if (image) {
          image.setAttribute('role', 'img')
          if (!image.hasAttribute('aria-labelledby')) image.setAttribute('aria-label', 'Mermaid 图表')
          const width = image.viewBox.baseVal.width
          if (width > 0) image.style.width = `${width}px`
        }
        const label = diagramLabel(diagram)
        diagram.dataset.mermaidLabel = label
        diagram.querySelector('[data-mermaid-preview]')?.setAttribute('aria-label', `查看大图：${label}${diagrams.length > 1 ? `（图表 ${index + 1}）` : ''}`)
        diagram.dataset.mermaidState = 'ready'
        if (previewOpen.value && selectedDiagram === diagram) showDiagram(diagram)
      } catch {
        if (!isCurrent()) return
        diagram.dataset.mermaidState = 'error'
      } finally {
        if (isCurrent()) diagram.removeAttribute('aria-busy')
      }
    }
  })()
}, { flush: 'post' })

onMounted(() => {
  let previous = root.value ? JSON.stringify(palette(root.value)) : ''
  observer = new MutationObserver(() => {
    if (!root.value) return
    const next = JSON.stringify(palette(root.value))
    if (next === previous) return
    previous = next
    themeRevision.value += 1
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
})
onBeforeUnmount(() => {
  observer?.disconnect()
  releasePreview()
})
</script>

<template>
  <div ref="root" v-bind="$attrs" class="md" :class="$style.content" @click="onClick" v-html="html"></div>
  <ImagePreview
    v-if="preview"
    v-model:open="previewOpen"
    :src="preview.src"
    :label="preview.label"
    :width="preview.width"
    :height="preview.height"
    @after:leave="onPreviewClosed"
  />
</template>

<style module src="./index.module.css"></style>
