<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { ApiError } from '@/http/index'
import type { SessionCompactResponse } from '@/interfaces/console/api'
import type { ContextUsageCategoryKey, ContextUsageSnapshot } from '@/interfaces/console/model'

defineOptions({ name: 'ChatContextWindow' })

const props = defineProps<{
  snapshot: ContextUsageSnapshot | null
  busy: boolean
  onCompact?: () => Promise<SessionCompactResponse | undefined>
  compactDisabled: boolean
  compacting: boolean
}>()
const toast = useToast()

const CATEGORY_LABELS: Record<ContextUsageCategoryKey, string> = {
  system_prompt: '系统提示词',
  tools: '工具',
  skills: 'Skill',
  mcp: 'MCP',
  conversation: '对话',
  memory: '记忆',
}
const CATEGORY_KEYS = Object.keys(CATEGORY_LABELS) as ContextUsageCategoryKey[]
const CELL_COUNT = 216

type CellCategory = ContextUsageCategoryKey | 'unclassified' | 'empty'

const titleId = useId()
const popoverOpen = ref(false)
const hoveredRow = ref<ContextUsageCategoryKey | null>(null)
const hoveredCell = ref<number | null>(null)
const pinnedCategory = ref<ContextUsageCategoryKey | null>(null)
const displayedTokens = ref<number | null>(null)
let hasShownTokens = false
let headlineFrame: number | undefined

const totalTokens = computed(() => props.snapshot?.total_tokens ?? null)
const capacity = computed(() => props.snapshot?.capacity_tokens ?? null)
const capacityUsage = computed(() => {
  const total = totalTokens.value
  const limit = capacity.value
  if (total == null || limit == null || limit <= 0) return null
  return { percent: Math.round(total / limit * 100), remaining: Math.max(0, limit - total) }
})
const missingUsage = computed(() => props.busy ? '正在统计' : '暂无数据')
const categoryRows = computed(() => {
  const usageByCategory = new Map(props.snapshot?.categories.map((item) => [item.key, item]))
  return CATEGORY_KEYS.map((key) => ({ key, label: CATEGORY_LABELS[key], usage: usageByCategory.get(key) }))
})
const categories = computed(() => categoryRows.value.flatMap(({ label, usage }) => usage ? [{ ...usage, label }] : []))
const unclassifiedTokens = computed(() => {
  const classifiedTokens = categories.value.reduce((sum, { tokens }) => sum + tokens, 0)
  return Math.max(0, (totalTokens.value ?? 0) - classifiedTokens)
})
const cells = computed(() => {
  const result: CellCategory[] = []
  const capacityTokens = capacity.value
  if (capacityTokens != null && capacityTokens > 0) {
    const entries = [...categories.value, { key: 'unclassified' as const, tokens: unclassifiedTokens.value }]
    let usedTokens = 0
    for (const { key, tokens } of entries) {
      usedTokens += tokens
      // 对累计边界取整，让分项占用格之和与总用量占用格一致。
      const boundary = Math.min(CELL_COUNT, Math.round(usedTokens / capacityTokens * CELL_COUNT))
      while (result.length < boundary) result.push(key)
      if (result.length === CELL_COUNT) break
    }
  }
  return Array.from({ length: CELL_COUNT }, (_, index) => result[index] ?? 'empty')
})
const cellLabels = computed(() => {
  const unclassifiedLabel = categories.value.length ? '未归类用量' : '总用量'
  const unclassifiedEstimated = props.snapshot?.is_estimated || categories.value.some(({ is_estimated }) => is_estimated)
  return Object.fromEntries([
    ...categories.value.map(({ key, label, tokens, is_estimated }) => [key, `${label} · ${formatTokens(tokens, is_estimated)} tokens`]),
    ['unclassified', `${unclassifiedLabel} · ${formatTokens(unclassifiedTokens.value, unclassifiedEstimated)} tokens`],
    ['empty', capacityUsage.value ? '未使用容量' : '容量占用暂无数据'],
  ])
})
const activeCategory = computed(() => {
  const cell = hoveredCell.value == null ? null : cells.value[hoveredCell.value]
  const category = hoveredRow.value ?? (cell === 'empty' || cell === 'unclassified' ? null : cell) ?? pinnedCategory.value
  return categories.value.some((item) => item.key === category) ? category : null
})
const triggerLabel = computed(() => {
  if (totalTokens.value == null) return `上下文窗口，${missingUsage.value}`
  const count = formatTokens(totalTokens.value, props.snapshot?.is_estimated)
  return `上下文窗口，已使用 ${count} tokens${capacityUsage.value ? `，占 ${capacityUsage.value.percent}%` : ''}`
})

function formatTokens(value: number, estimated = false): string {
  const count = value < 1_000 ? String(value) : `${(value / 1_000).toFixed(1)}K`
  return estimated ? `约 ${count}` : count
}

function compactErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '请稍后重试'
  switch (error.code) {
    case 'session_busy': return '当前轮次仍在进行，请在结束后重试'
    case 'session_compaction_stale': return '会话历史已更新，请重新压缩'
    case 'session_archived': return '已归档的会话无法压缩'
    case 'session_compaction_unsupported': return '工作流会话无法压缩'
  }
  switch (error.status) {
    case 403: return '只有会话创建者可以压缩对话'
    case 404: return '会话不存在'
    case 502: return '压缩模型未生成摘要，请稍后重试'
    default: return error.message || '请稍后重试'
  }
}

async function compactConversation() {
  if (!props.onCompact || props.compactDisabled || props.compacting) return
  try {
    const result = await props.onCompact()
    if (!result) return
    if (!result.compacted) {
      toast.add({ title: '没有可进一步压缩的历史', color: 'neutral' })
      return
    }
    const saved = result.history_tokens_before - result.history_tokens_after
    toast.add({
      title: '对话已压缩',
      description: `历史用量约减少 ${formatTokens(saved)} tokens。`,
      color: 'success',
      icon: 'i-lucide-check',
    })
  } catch (error) {
    toast.add({ title: '对话压缩失败', description: compactErrorMessage(error), color: 'error', icon: 'i-lucide-circle-alert' })
  }
}

function updateHoveredCell(event: PointerEvent) {
  if (!(event.target instanceof HTMLElement)) return
  const index = event.target.dataset.cellIndex
  if (index != null) hoveredCell.value = Number(index)
}

function stopHeadlineAnimation() {
  if (headlineFrame != null) cancelAnimationFrame(headlineFrame)
  headlineFrame = undefined
}

watch([popoverOpen, totalTokens], ([open, total]) => {
  stopHeadlineAnimation()
  if (!open || total == null) {
    displayedTokens.value = total
    return
  }

  const from = hasShownTokens ? displayedTokens.value ?? 0 : 0
  hasShownTokens = true
  if (from === total || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    displayedTokens.value = total
    return
  }

  const startedAt = performance.now()
  const tick = (time: number) => {
    const progress = Math.min(1, (time - startedAt) / 280)
    displayedTokens.value = Math.round(from + (total - from) * (1 - (1 - progress) ** 3))
    headlineFrame = progress < 1 ? requestAnimationFrame(tick) : undefined
  }
  displayedTokens.value = from
  headlineFrame = requestAnimationFrame(tick)
})

watch(popoverOpen, (open) => {
  if (open) return
  hoveredRow.value = null
  hoveredCell.value = null
  pinnedCategory.value = null
})

onBeforeUnmount(stopHeadlineAnimation)
</script>

<template>
  <UPopover v-model:open="popoverOpen" :content="{ side: 'top', align: 'end', sideOffset: 10 }" :ui="{ content: $style.popover }">
    <UButton
      :class="$style.trigger"
      color="neutral"
      variant="ghost"
      icon="i-lucide-chart-no-axes-column-increasing"
      :aria-label="triggerLabel"
    >
      <span :class="$style['trigger-label']">上下文</span>
      <span v-if="capacityUsage" :class="$style['trigger-percent']">{{ capacityUsage.percent }}%</span>
    </UButton>

    <template #content>
      <section :class="$style.panel" :aria-labelledby="titleId">
        <header :class="$style.header">
          <div :class="$style['title-row']">
            <h2 :id="titleId">Context window</h2>
            <span v-if="snapshot?.model_id" :class="$style.model" :title="snapshot.model_id">✳ {{ snapshot.model_id }}</span>
          </div>
          <div :class="$style['usage-row']">
            <strong v-if="displayedTokens != null">{{ formatTokens(displayedTokens, snapshot?.is_estimated) }}</strong>
            <strong v-else :class="$style['missing-usage']">{{ missingUsage }}</strong>
            <span v-if="capacity != null" :class="$style.capacity">of {{ formatTokens(capacity) }} tokens</span>
            <span v-else-if="displayedTokens != null" :class="$style.capacity">tokens</span>
            <span v-if="capacityUsage" :class="$style.percent">{{ capacityUsage.percent }}%</span>
            <span v-else :class="$style['missing-percent']" title="上下文占用百分比">暂无数据</span>
          </div>
        </header>

        <div
          :class="$style.grid"
          :data-focused="activeCategory && cells.includes(activeCategory) ? activeCategory : undefined"
          :data-compacting="compacting || undefined"
          aria-hidden="true"
          @pointerover="updateHoveredCell"
          @pointerleave="hoveredCell = null"
        >
          <span
            v-for="(category, index) in cells"
            :key="index"
            v-memo="[category, cellLabels[category]]"
            :class="[$style.cell, $style[`color-${category}`]]"
            :data-cell-index="index"
            :title="cellLabels[category]"
          />
        </div>

        <p v-if="!categories.length" :class="$style['missing-breakdown']">分项用量暂无数据</p>
        <div :class="$style.categories">
          <div
            v-for="category in categoryRows"
            :key="category.key"
            :class="$style.category"
            :data-focused="(hoveredRow ?? activeCategory) === category.key || undefined"
            @pointerenter="hoveredRow = category.key"
            @pointerleave="hoveredRow = null"
          >
            <button
              v-if="category.usage"
              type="button"
              :class="$style['category-main']"
              :aria-pressed="pinnedCategory === category.key"
              @click="pinnedCategory = pinnedCategory === category.key ? null : category.key"
            >
              <span :class="[$style.swatch, $style[`color-${category.key}`]]" aria-hidden="true" />
              <span>{{ category.label }}</span>
            </button>

            <span v-else :class="$style['category-label']">
              <span :class="[$style.swatch, $style[`color-${category.key}`]]" aria-hidden="true" />
              {{ category.label }}
            </span>

            <div :class="$style['category-meta']">
              <span
                v-if="category.key === 'conversation' && onCompact"
                :title="compacting ? '正在压缩对话' : compactDisabled ? '当前轮次结束后可压缩' : undefined"
              >
                <UButton
                  :class="$style.compact"
                  type="button"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-shrink"
                  :ui="{ leadingIcon: 'motion-reduce:animate-none' }"
                  :loading="compacting"
                  :disabled="compactDisabled"
                  :aria-label="compacting ? '正在压缩对话' : '压缩对话'"
                  :aria-busy="compacting || undefined"
                  @click="compactConversation"
                >
                  压缩
                </UButton>
              </span>
              <span v-if="category.usage" :class="$style.tokens">{{ formatTokens(category.usage.tokens, category.usage.is_estimated) }}</span>
              <span v-else :class="$style.tokens" title="用量暂无数据">—</span>
            </div>
          </div>
        </div>

        <footer :class="$style.footer">
          <span v-if="capacityUsage" :class="$style.remaining">剩余 {{ formatTokens(capacityUsage.remaining) }}</span>
          <span v-else :class="$style.capacity">剩余用量暂无数据</span>
        </footer>
      </section>
    </template>
  </UPopover>
</template>

<style module src="./index.module.css"></style>
