<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

defineOptions({ name: 'ChatContextWindow' })

type CategoryId = 'system' | 'tools' | 'files' | 'conversation' | 'memory'

interface ContextFile {
  id: string
  name: string
  tokens: number
}

interface ContextCategory {
  id: CategoryId
  label: string
  tokens: number
  cellCount: number
}

type CellCategory = CategoryId | 'empty'

interface ContextCell {
  id: string
  category: CellCategory
  label: string
  row: number
  column: number
  willClear: boolean
  compactDelay: number
}

interface UsageSnapshot {
  total: number
  categories: Record<CategoryId, number>
}

const CAPACITY = 200_000
const CELL_COUNT = 216
const conversationTokens = ref(108_600)
const files = ref<ContextFile[]>([
  { id: 'routes', name: 'src/routes/chat/Page.vue', tokens: 18_400 },
  { id: 'notes', name: 'docs/product-notes.md', tokens: 15_700 },
  { id: 'research', name: 'data/research.csv', tokens: 12_000 },
])
const hoveredCategory = ref<CategoryId | null>(null)
const pinnedCategory = ref<CategoryId | null>(null)
const popoverOpen = ref(false)
const hasOpened = ref(false)
const displayedUsage = ref<UsageSnapshot>({
  total: 0,
  categories: { system: 0, tools: 0, files: 0, conversation: 0, memory: 0 },
})
const filesExpanded = ref(false)
const compacting = ref(false)
const compacted = ref(false)
let compactTimer: ReturnType<typeof setTimeout> | undefined

const fileTokens = computed(() => files.value.reduce((total, file) => total + file.tokens, 0))
const categories = computed<ContextCategory[]>(() => {
  const values = [
    { id: 'system' as const, label: '系统提示词', tokens: 4_200 },
    { id: 'tools' as const, label: '工具', tokens: 12_800 },
    { id: 'files' as const, label: '文件', tokens: fileTokens.value },
    { id: 'conversation' as const, label: '对话', tokens: conversationTokens.value },
    { id: 'memory' as const, label: '记忆', tokens: 3_900 },
  ]
  const usedCells = Math.round(values.reduce((total, item) => total + item.tokens, 0) / CAPACITY * CELL_COUNT)
  const exactCellCounts = values.map((item) => item.tokens / CAPACITY * CELL_COUNT)
  const cellCounts = exactCellCounts.map(Math.floor)
  const remainingCells = usedCells - cellCounts.reduce((total, count) => total + count, 0)
  const byLargestRemainder = exactCellCounts
    .map((count, index) => ({ index, remainder: count - Math.floor(count) }))
    .sort((first, second) => second.remainder - first.remainder)

  for (const { index } of byLargestRemainder.slice(0, remainingCells)) {
    cellCounts[index] += 1
  }

  return values.map((item, index) => ({ ...item, cellCount: cellCounts[index] }))
})
const usedTokens = computed(() => categories.value.reduce((total, category) => total + category.tokens, 0))
const usedPercent = computed(() => Math.round(usedTokens.value / CAPACITY * 100))
const activeCategory = computed(() => hoveredCategory.value ?? pinnedCategory.value)
const releasedTokens = computed(() => Math.max(0, 108_600 - 30_400))
const displayedRemaining = computed(() => Math.max(0, CAPACITY - displayedUsage.value.total))
const headlineTarget = computed(() => activeCategory.value
  ? categories.value.find((category) => category.id === activeCategory.value)?.tokens ?? usedTokens.value
  : usedTokens.value,
)
const displayedHeadlineTokens = ref(0)
const displayedHeadlinePercent = computed(() => Math.round(displayedHeadlineTokens.value / CAPACITY * 100))
const cells = computed<ContextCell[]>(() => {
  const cellCategories: CellCategory[] = categories.value.flatMap((category) =>
    Array.from({ length: category.cellCount }, () => category.id),
  )
  const conversationStart = categories.value
    .slice(0, categories.value.findIndex((category) => category.id === 'conversation'))
    .reduce((total, category) => total + category.cellCount, 0)
  const retainedConversationCells = Math.round(30_400 / CAPACITY * CELL_COUNT)
  const categoryById = new Map<CategoryId, ContextCategory>(categories.value.map((category) => [category.id, category] as const))
  const positionedCells = Array.from({ length: CELL_COUNT }, (_, index) => {
    const category = cellCategories[index] ?? 'empty'
    const categoryDetails = category === 'empty' ? undefined : categoryById.get(category)

    return {
      id: `cell-${index}`,
      category,
      label: categoryDetails
        ? `${categoryDetails.label} · ${formatTokens(categoryDetails.tokens)} tokens`
        : '未使用容量',
      row: Math.floor(index / 36) + 1,
      column: (index % 36) + 1,
      willClear: cellCategories[index] === 'conversation' && index >= conversationStart + retainedConversationCells,
      compactDelay: 0,
    }
  })
  const clearingCells = positionedCells.filter((cell) => cell.willClear)
  const clearingBounds = {
    top: Math.min(...clearingCells.map((cell) => cell.row)),
    bottom: Math.max(...clearingCells.map((cell) => cell.row)),
    left: Math.min(...clearingCells.map((cell) => cell.column)),
    right: Math.max(...clearingCells.map((cell) => cell.column)),
  }
  const centerRow = (clearingBounds.top + clearingBounds.bottom) / 2
  const centerColumn = (clearingBounds.left + clearingBounds.right) / 2

  return positionedCells.map((cell) => ({
    ...cell,
    compactDelay: cell.willClear
      ? Math.round(Math.hypot(cell.row - centerRow, cell.column - centerColumn) * 7)
      : 0,
  }))
})

function readUsageSnapshot(): UsageSnapshot {
  return {
    total: usedTokens.value,
    categories: Object.fromEntries(categories.value.map((category) => [category.id, category.tokens])) as Record<CategoryId, number>,
  }
}

let usageAnimationFrame: number | undefined
let headlineAnimationFrame: number | undefined

function animateUsage(next: UsageSnapshot): void {
  if (usageAnimationFrame !== undefined) cancelAnimationFrame(usageAnimationFrame)

  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    displayedUsage.value = next
    usageAnimationFrame = undefined
    return
  }

  const from = displayedUsage.value
  const startedAt = performance.now()
  const duration = 850
  const categoryIds: CategoryId[] = ['system', 'tools', 'files', 'conversation', 'memory']

  const animate = (now: number) => {
    const progress = Math.min(1, (now - startedAt) / duration)
    const eased = progress < 0.5
      ? 4 * progress ** 3
      : 1 - ((-2 * progress + 2) ** 3) / 2
    const categories = Object.fromEntries(categoryIds.map((id) => [
      id,
      Math.round(from.categories[id] + (next.categories[id] - from.categories[id]) * eased),
    ])) as Record<CategoryId, number>

    displayedUsage.value = {
      total: Math.round(from.total + (next.total - from.total) * eased),
      categories,
    }

    if (progress < 1) {
      usageAnimationFrame = requestAnimationFrame(animate)
      return
    }

    displayedUsage.value = next
    usageAnimationFrame = undefined
  }

  usageAnimationFrame = requestAnimationFrame(animate)
}

function animateHeadline(next: number, from = displayedHeadlineTokens.value): void {
  if (headlineAnimationFrame !== undefined) cancelAnimationFrame(headlineAnimationFrame)

  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    displayedHeadlineTokens.value = next
    headlineAnimationFrame = undefined
    return
  }

  const startedAt = performance.now()
  const duration = 520

  const animate = (now: number) => {
    const progress = Math.min(1, (now - startedAt) / duration)
    const eased = 1 - (1 - progress) ** 4
    displayedHeadlineTokens.value = Math.round(from + (next - from) * eased)

    if (progress < 1) {
      headlineAnimationFrame = requestAnimationFrame(animate)
      return
    }

    displayedHeadlineTokens.value = next
    headlineAnimationFrame = undefined
  }

  headlineAnimationFrame = requestAnimationFrame(animate)
}

watch(popoverOpen, (open) => {
  if (!open) return
  const firstOpen = !hasOpened.value
  hasOpened.value = true
  animateUsage(readUsageSnapshot())
  animateHeadline(headlineTarget.value, firstOpen ? 0 : displayedHeadlineTokens.value)
})

watch(categories, () => {
  if (hasOpened.value) animateUsage(readUsageSnapshot())
})

watch(headlineTarget, (target) => {
  if (popoverOpen.value) animateHeadline(target)
})

function formatTokens(value: number): string {
  return `${(value / 1_000).toFixed(1)}K`
}

function focusCategory(category: CategoryId): void {
  hoveredCategory.value = category
}

function clearCategory(category: CategoryId): void {
  if (hoveredCategory.value === category) hoveredCategory.value = null
}

function togglePinnedCategory(category: CategoryId): void {
  pinnedCategory.value = pinnedCategory.value === category ? null : category
}

function focusGridCategory(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  const category = target.closest<HTMLElement>('[data-category]')?.dataset.category
  if (category === 'empty') {
    hoveredCategory.value = null
    return
  }
  if (category) focusCategory(category as CategoryId)
}

function clearGridCategory(): void {
  hoveredCategory.value = null
}

async function removeFile(fileId: string): Promise<void> {
  const removedIndex = files.value.findIndex((file) => file.id === fileId)
  files.value = files.value.filter((file) => file.id !== fileId)
  await nextTick()
  const nextFileId = files.value[Math.min(removedIndex, files.value.length - 1)]?.id
  if (nextFileId) fileRemovalButtons.get(nextFileId)?.$el?.focus()
  else filesToggle.value?.$el?.focus()
}

function compactConversation(): void {
  if (compacting.value || compacted.value) return

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    conversationTokens.value = 30_400
    compacted.value = true
    return
  }

  compacting.value = true
  compactTimer = setTimeout(() => {
    conversationTokens.value = 30_400
    compacted.value = true
    compacting.value = false
    compactTimer = undefined
  }, 680)
}

function resetDemo(): void {
  if (compactTimer) clearTimeout(compactTimer)
  compactTimer = undefined
  compacting.value = false
  compacted.value = false
  conversationTokens.value = 108_600
  hoveredCategory.value = null
  pinnedCategory.value = null
  files.value = [
    { id: 'routes', name: 'src/routes/chat/Page.vue', tokens: 18_400 },
    { id: 'notes', name: 'docs/product-notes.md', tokens: 15_700 },
    { id: 'research', name: 'data/research.csv', tokens: 12_000 },
  ]
}

const fileRemovalButtons = new Map<string, { $el?: HTMLElement }>()
const filesToggle = ref<{ $el?: HTMLElement } | null>(null)

function setFileRemovalButton(fileId: string, instance: { $el?: HTMLElement } | null): void {
  if (instance) fileRemovalButtons.set(fileId, instance)
  else fileRemovalButtons.delete(fileId)
}

onBeforeUnmount(() => {
  if (compactTimer) clearTimeout(compactTimer)
  if (usageAnimationFrame !== undefined) cancelAnimationFrame(usageAnimationFrame)
  if (headlineAnimationFrame !== undefined) cancelAnimationFrame(headlineAnimationFrame)
})
</script>

<template>
  <UPopover v-model:open="popoverOpen" :content="{ side: 'top', align: 'end', sideOffset: 10 }" :ui="{ content: $style.popover }">
    <UButton
      :class="$style.trigger"
      color="neutral"
      variant="ghost"
      icon="i-lucide-chart-no-axes-column-increasing"
      :aria-label="`上下文窗口，已使用 ${formatTokens(usedTokens)}，占 ${usedPercent}%`"
    >
      <span>上下文</span>
      <span :class="$style['trigger-percent']">{{ usedPercent }}%</span>
    </UButton>

    <template #content>
      <section :class="$style.panel" aria-labelledby="context-window-title">
        <header :class="$style.header">
          <div :class="$style['title-row']">
            <h2 id="context-window-title">Context window</h2>
            <span :class="$style.model">✳ claude-sonnet-5-5</span>
          </div>
          <div :class="$style['usage-row']">
            <strong>{{ formatTokens(displayedHeadlineTokens) }}</strong>
            <span :class="$style.capacity">of {{ formatTokens(CAPACITY) }} tokens</span>
            <span :class="$style.percent">{{ displayedHeadlinePercent }}%</span>
          </div>
        </header>

        <div
          :class="$style.grid"
          :data-focused="activeCategory || undefined"
          :data-compacting="compacting || undefined"
          aria-hidden="true"
          @pointerover="focusGridCategory"
          @pointerleave="clearGridCategory"
        >
          <span
            v-for="cell in cells"
            :key="cell.id"
              v-memo="[cell.id, cell.category, cell.label, cell.row, cell.column, cell.willClear, cell.compactDelay]"
            :class="[$style.cell, $style[`cell-${cell.category}`]]"
            :data-category="cell.category"
            :data-clearing="cell.willClear || undefined"
              :title="cell.label"
            :style="{
              '--cell-column': cell.column,
              '--cell-row': cell.row,
              '--compact-delay': `${cell.compactDelay}ms`,
              gridColumn: cell.column,
              gridRow: cell.row,
            }"
          />
        </div>

        <div :class="$style.categories">
            <div
              v-for="category in categories"
              :key="category.id"
              :class="$style['category-wrap']"
              @mouseenter="focusCategory(category.id)"
              @mouseleave="clearCategory(category.id)"
            >
            <div :class="$style.category" :data-focused="activeCategory === category.id || undefined">
              <button
                type="button"
                :class="$style['category-main']"
                :aria-pressed="pinnedCategory === category.id"
                @click="togglePinnedCategory(category.id)"
              >
                <span :class="[$style.swatch, $style[`swatch-${category.id}`]]" aria-hidden="true" />
                <span>{{ category.label }}</span>
              </button>

              <UButton
                v-if="category.id === 'files' && files.length"
                :class="$style.disclosure"
                color="neutral"
                variant="ghost"
                size="xs"
                :icon="filesExpanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                :aria-label="filesExpanded ? '收起示例文件' : '展开示例文件'"
                :aria-expanded="filesExpanded"
                :ref="(instance) => { filesToggle = instance as { $el?: HTMLElement } | null }"
                @click="filesExpanded = !filesExpanded"
              />

              <span v-if="category.id === 'conversation'" :class="$style['conversation-meta']">
                <UButton
                  v-if="!compacted"
                  :class="$style.compact"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-shrink"
                  :disabled="compacting"
                  @click="compactConversation"
                >
                  {{ compacting ? '压缩中' : '压缩' }}
                </UButton>
                <span v-else :class="$style.released">
                  已释放 {{ formatTokens(releasedTokens) }}
                </span>
                <span :class="$style.tokens">{{ formatTokens(displayedUsage.categories[category.id]) }}</span>
              </span>
              <span v-else :class="$style.tokens">{{ formatTokens(displayedUsage.categories[category.id]) }}</span>
            </div>

            <TransitionGroup v-if="category.id === 'files' && filesExpanded" tag="ul" :class="$style.files" name="context-file">
              <li v-for="file in files" :key="file.id" :class="$style.file">
                <span :class="$style.filename" :title="file.name">{{ file.name }}</span>
                <span :class="$style['file-tokens']">{{ formatTokens(file.tokens) }}</span>
                <UButton
                  :class="$style.remove"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-x"
                  :aria-label="`从示例中移除 ${file.name}，释放 ${formatTokens(file.tokens)} tokens`"
                  :ref="(instance) => setFileRemovalButton(file.id, instance as { $el?: HTMLElement } | null)"
                  @click="removeFile(file.id)"
                />
              </li>
              <li v-if="!files.length" key="empty" :class="$style['empty-files']">没有示例文件</li>
            </TransitionGroup>
          </div>
        </div>

        <footer :class="$style.footer">
          <span :class="$style.remaining">{{ formatTokens(displayedRemaining) }} left</span>
          <UButton
            v-if="compacted || files.length < 3"
            :class="$style.reset"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-rotate-ccw"
            @click="resetDemo"
          >
            重置示例
          </UButton>
          <span v-else :class="$style['demo-note']">本地示例</span>
        </footer>
      </section>
    </template>
  </UPopover>
</template>

<style module src="./index.module.css"></style>
