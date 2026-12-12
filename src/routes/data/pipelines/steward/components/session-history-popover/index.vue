<script setup lang="ts">
import type { StewardConversationDTO } from '@/interfaces/data-integration/model'
import { formatSessionTime, sessionTitle } from '../../steward-model'

/**
 * 会话记录弹层（照参考）：标题「历史会话」+ 总数 + 新建；列表每行是图标、标题、更新时间，悬停出现导出 JSON 与删除，当前会话带「当前」。
 * 没有会话时显示空态。actionsDisabled：会话接口未接入时切换、导出、删除置灰（新建只清空本地状态，始终可用）。
 * 默认插槽是触发按钮。
 */
defineOptions({ name: 'StewardSessionHistoryPopover' })

defineProps<{
  items: readonly StewardConversationDTO[]
  currentId: string | null
  exportingId?: string | null
  actionsDisabled?: boolean
  emptyDescription: string
}>()

const emit = defineEmits<{
  create: []
  select: [conversationId: string]
  export: [conversationId: string]
  delete: [conversationId: string]
}>()

const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <UPopover v-model:open="open" :content="{ side: 'bottom', align: 'end', sideOffset: 14 }">
    <slot />
    <template #content>
      <section role="dialog" aria-label="历史会话" :class="$style.panel">
        <header :class="$style.head">
          <span :class="$style.title">历史会话</span>
          <span :class="$style.count"><span :class="$style.dot" />共 <b>{{ items.length }}</b> 个</span>
          <UButton label="新建" icon="i-lucide-plus" color="primary" size="xs" :class="$style.create" @click="emit('create')" />
        </header>

        <div :class="$style.scroll">
          <div v-if="items.length === 0" :class="$style.empty">
            <span :class="$style.emptyIcon"><UIcon name="i-lucide-history" /></span>
            <p :class="$style.emptyTitle">还没有历史会话</p>
            <p :class="$style.emptyText">{{ emptyDescription }}</p>
          </div>
          <div v-else :class="$style.list">
            <div v-for="item in items" :key="item.id" :class="$style.item" :data-current="item.id === currentId || undefined">
              <button type="button" :class="$style.select" :disabled="actionsDisabled" @click="emit('select', item.id)">
                <span :class="$style.itemIcon"><UIcon name="i-lucide-sparkles" /></span>
                <span :class="$style.itemText">
                  <span :class="$style.itemTitle" :title="sessionTitle(item.title)">{{ sessionTitle(item.title) }}</span>
                  <span :class="$style.itemTime">{{ formatSessionTime(item.updatedAt) }}</span>
                </span>
              </button>
              <span :class="$style.itemActions">
                <UButton
                  :icon="exportingId === item.id ? 'i-lucide-loader-circle' : 'i-lucide-download'"
                  color="info"
                  variant="ghost"
                  square
                  :disabled="actionsDisabled || exportingId === item.id"
                  :title="`导出会话 ${sessionTitle(item.title)} 的完整 JSON`"
                  :aria-label="`导出会话 ${sessionTitle(item.title)} 的完整 JSON`"
                  :ui="{ leadingIcon: exportingId === item.id ? 'animate-spin' : undefined }"
                  :class="$style.hoverAction"
                  @click="emit('export', item.id)"
                />
                <UButton
                  icon="i-lucide-trash-2"
                  color="error"
                  variant="ghost"
                  square
                  :disabled="actionsDisabled"
                  :title="`删除会话 ${sessionTitle(item.title)}`"
                  :aria-label="`删除会话 ${sessionTitle(item.title)}`"
                  :class="$style.hoverAction"
                  @click="emit('delete', item.id)"
                />
                <UBadge v-if="item.id === currentId" label="当前" color="primary" variant="soft" size="xs" />
              </span>
            </div>
          </div>
        </div>
      </section>
    </template>
  </UPopover>
</template>

<style module>
.panel {
  width: min(380px, calc(100vw - 32px));
}

.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
}

.title {
  flex: none;
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 600;
}

.count {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ui-primary);
  font-size: var(--fs-sm);
  white-space: nowrap;
}

.count b {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--ui-primary);
}

.create {
  margin-left: auto;
}

.scroll {
  max-height: 420px;
  overflow-x: hidden;
  overflow-y: auto;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 56px 24px;
  text-align: center;
}

.emptyIcon {
  display: inline-flex;
  width: 48px;
  height: 48px;
  margin-bottom: 12px;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill);
  background: var(--bg-surface);
  color: var(--text-dim);
}

.emptyIcon :global(svg) {
  width: 21px;
  height: 21px;
}

.emptyTitle {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-base);
  font-weight: 500;
}

.emptyText {
  margin: 4px 0 0;
  color: var(--text-dim);
  font-size: var(--fs-sm);
  line-height: 20px;
}

.list > * + * {
  border-top: 1px solid var(--border);
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  transition: background var(--dur-fast);
}

.item:hover {
  background: var(--bg-hover);
}

.item[data-current] {
  background: var(--accent-agent-dim);
}

.select {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 12px;
  text-align: left;
}

.select:disabled {
  cursor: not-allowed;
}

.itemIcon {
  display: inline-flex;
  width: 32px;
  height: 32px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  background: var(--bg-surface);
  color: var(--text-muted);
}

.item[data-current] .itemIcon {
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.itemIcon :global(svg) {
  width: 16px;
  height: 16px;
}

.itemText {
  min-width: 0;
  flex: 1;
}

.itemTitle {
  display: block;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.itemTime {
  display: block;
  margin-top: 2px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.itemActions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}

@media (min-width: 640px) {
  .hoverAction {
    opacity: 0;
  }

  .item:hover .hoverAction,
  .hoverAction:focus-visible {
    opacity: 1;
  }
}
</style>
