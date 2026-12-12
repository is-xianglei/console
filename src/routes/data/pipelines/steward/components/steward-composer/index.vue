<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { StewardPipeline } from '@/interfaces/data-integration/model'
import {
  composerPlaceholder,
  filterStewardTargets,
  messageAnchorId,
  nodeCountText,
  targetButtonText,
  targetCountText,
  targetEmptyText,
  userMessages,
  type StewardChatMessage,
} from '../../steward-model'

/**
 * 对话输入区（照参考）：一个外框里依次是「操作目标」选择行、自增高输入框（1～10 行）、工具栏。
 * 操作目标从右侧可编排流水线里选（可搜名称、描述、ID），选中后可清除；工具栏左边上传附件与联网开关，右边发送与「我发送的消息」跳转。
 * Enter 发送、Shift+Enter 换行、输入法组字时不发送。sendDisabledReason / attachDisabledReason 有值时对应按钮置灰并悬停提示原因。
 */
defineOptions({ name: 'StewardComposer' })

const props = defineProps<{
  records: readonly StewardPipeline[]
  recordsLoading: boolean
  selectedRecordId: string | null
  messages: readonly StewardChatMessage[]
  busy: boolean
  n8nReady: boolean
  sendDisabledReason?: string
  attachDisabledReason?: string
}>()

const emit = defineEmits<{
  selectRecord: [recordId: string]
  clearRecord: []
  send: []
  attach: []
}>()

const input = defineModel<string>('input', { required: true })
const webSearch = defineModel<boolean>('webSearch', { required: true })

const targetSearch = ref('')
const historyOpen = ref(false)
const textarea = ref<{ textareaRef?: HTMLTextAreaElement | null } | null>(null)

const selectedRecord = computed(() => props.records.find((record) => record.id === props.selectedRecordId) ?? null)
const myMessages = computed(() => userMessages(props.messages))
const reversedMessages = computed(() => [...myMessages.value].reverse())
const targetItems = computed(() => filterStewardTargets(props.records, targetSearch.value).map((record) => ({
  value: record.id,
  label: record.name,
  hint: record.description || '暂未设置描述',
  count: nodeCountText(record),
})))
const placeholder = computed(() => composerPlaceholder(props.n8nReady, selectedRecord.value?.name))
const sendDisabled = computed(() => Boolean(props.sendDisabledReason) || props.busy || !input.value.trim())

function focusInput() {
  void nextTick(() => textarea.value?.textareaRef?.focus())
}

function onSelect(value: string | null | undefined) {
  if (!value) return
  targetSearch.value = ''
  emit('selectRecord', value)
  focusInput()
}

function onClear() {
  emit('clearRecord')
  focusInput()
}

function onEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  if (!sendDisabled.value) emit('send')
}

function jumpToMessage(messageId: string) {
  historyOpen.value = false
  requestAnimationFrame(() => {
    document.getElementById(messageAnchorId(messageId))?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}
</script>

<template>
  <div :class="$style.composer">
    <div :class="$style.shell">
      <div :class="$style.targetRow">
        <span :class="$style.targetLabel"><UIcon name="i-lucide-workflow" /> 操作目标</span>
        <USelectMenu
          v-model:search-term="targetSearch"
          :model-value="selectedRecordId ?? undefined"
          :items="targetItems"
          value-key="value"
          ignore-filter
          :disabled="busy"
          :loading="recordsLoading"
          color="neutral"
          variant="ghost"
          size="xs"
          selected-icon="i-lucide-circle-check"
          :search-input="{ placeholder: '搜索流水线名称或描述', icon: 'i-lucide-search' }"
          :content="{ side: 'top', sideOffset: 8, align: 'start' }"
          :ui="{ base: selectedRecord ? $style.targetTriggerActive : $style.targetTrigger, content: $style.targetMenu, item: $style.targetItem }"
          aria-label="选择操作目标流水线"
          @update:model-value="onSelect"
        >
          <span :class="$style.targetText">{{ targetButtonText(selectedRecord, recordsLoading) }}</span>
          <span v-if="targetCountText(records, selectedRecord, recordsLoading)" :class="$style.targetCount">{{ targetCountText(records, selectedRecord, recordsLoading) }}</span>

          <template #item-leading>
            <span :class="$style.targetItemIcon"><UIcon name="i-lucide-workflow" /></span>
          </template>
          <template #item-label="{ item }">
            <span :class="$style.targetItemLine">
              <span :class="$style.targetItemName">{{ item.label }}</span>
              <span v-if="item.count" :class="$style.targetItemCount">{{ item.count }}</span>
            </span>
            <span :class="$style.targetItemHint">{{ item.hint }}</span>
          </template>
          <template #empty>
            <span v-if="recordsLoading" :class="$style.targetEmpty"><UIcon name="i-lucide-loader-circle" class="animate-spin" /> 正在加载</span>
            <span v-else :class="$style.targetEmpty">{{ targetEmptyText(records.length) }}</span>
          </template>
        </USelectMenu>
        <UButton
          v-if="selectedRecord"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="xs"
          square
          :disabled="busy"
          title="清除目标流水线"
          aria-label="清除目标流水线"
          @click="onClear"
        />
      </div>

      <div :class="$style.inputWrap">
        <UTextarea
          ref="textarea"
          v-model="input"
          :rows="1"
          autoresize
          :maxrows="10"
          variant="none"
          :placeholder="placeholder"
          :disabled="busy"
          aria-label="数据管家消息"
          :ui="{ root: $style.textareaRoot, base: $style.textarea }"
          @keydown.enter="onEnter"
        />
      </div>

      <div :class="$style.toolbar">
        <div :class="$style.toolGroup">
          <UTooltip :text="attachDisabledReason || '上传会话附件（仅本会话可见）'">
            <span :class="$style.tipWrap">
              <UButton
                icon="i-lucide-paperclip"
                color="neutral"
                variant="ghost"
                square
                :disabled="Boolean(attachDisabledReason)"
                aria-label="上传会话附件"
                @click="emit('attach')"
              />
            </span>
          </UTooltip>
          <UButton
            :color="webSearch ? 'primary' : 'neutral'"
            :variant="webSearch ? 'soft' : 'ghost'"
            :aria-pressed="webSearch"
            :title="webSearch ? '联网搜索已开启，点击关闭' : '联网搜索已关闭，点击开启'"
            :class="$style.webSearch"
            @click="webSearch = !webSearch"
          >
            <UIcon name="i-lucide-earth" />
            <span>联网</span>
            <span :class="$style.webDot" :data-on="webSearch || undefined" />
          </UButton>
        </div>
        <div :class="$style.toolGroup">
          <UTooltip :text="sendDisabledReason || '发送消息'">
            <span :class="$style.tipWrap">
              <UButton
                :icon="busy ? 'i-lucide-loader-circle' : 'i-lucide-send'"
                color="primary"
                square
                :disabled="sendDisabled"
                :ui="{ leadingIcon: busy ? 'animate-spin' : undefined }"
                aria-label="发送消息"
                @click="emit('send')"
              />
            </span>
          </UTooltip>
          <UPopover v-model:open="historyOpen" :content="{ side: 'top', align: 'end', sideOffset: 8 }">
            <UButton
              icon="i-lucide-list"
              :color="historyOpen ? 'primary' : 'neutral'"
              :variant="historyOpen ? 'soft' : 'outline'"
              square
              :disabled="myMessages.length === 0"
              title="我发送的消息 · 快速跳转"
              aria-label="查看我发送的消息"
            />
            <template #content>
              <div :class="$style.history">
                <div :class="$style.historyHead">
                  <span :class="$style.historyTitle">我发送的消息</span>
                  <span :class="$style.historyCount">点击跳转 · 共 {{ myMessages.length }} 条</span>
                </div>
                <div :class="$style.historyList">
                  <button
                    v-for="(message, index) in reversedMessages"
                    :key="message.id"
                    type="button"
                    :title="message.content"
                    :class="$style.historyItem"
                    @click="jumpToMessage(message.id)"
                  >
                    <span :class="$style.historyIndex">#{{ myMessages.length - index }}</span>
                    <span :class="$style.historyText">{{ message.content }}</span>
                  </button>
                </div>
              </div>
            </template>
          </UPopover>
        </div>
      </div>
    </div>
  </div>
</template>

<style module>
.composer {
  flex: none;
  padding: 12px 16px 16px;
  background: var(--bg-panel);
}

.shell {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
  transition: box-shadow var(--dur-fast);
}

.shell:focus-within {
  box-shadow: 0 0 0 2px var(--accent-agent-dim);
}

/* 操作目标行 */
.targetRow {
  display: flex;
  min-height: 40px;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 14px;
  border-bottom: 1px solid var(--border);
}

.targetLabel {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.targetLabel :global(svg) {
  width: 12px;
  height: 12px;
  color: var(--ui-primary);
}

.targetTrigger,
.targetTriggerActive {
  min-width: 0;
  flex: 1;
  border-radius: var(--radius-lg);
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.targetTriggerActive {
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.targetText {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.targetCount {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.targetMenu {
  max-height: 20rem;
  border-radius: 16px;
}

.targetItem {
  align-items: center;
  padding: 8px 10px;
}

.targetItemIcon {
  display: inline-flex;
  width: 28px;
  height: 28px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  background: var(--bg-surface);
  color: var(--text-muted);
}

.targetItemIcon :global(svg) {
  width: 13px;
  height: 13px;
}

.targetItemLine {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.targetItemName {
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.targetItemCount {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.targetItemHint {
  display: block;
  margin-top: 2px;
  overflow: hidden;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.targetEmpty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 16px;
  color: var(--text-dim);
  font-size: var(--fs-sm);
  line-height: 20px;
}

/* 输入框 */
.inputWrap {
  padding: 10px 12px 8px;
}

.textareaRoot {
  width: 100%;
}

.textarea {
  min-height: 28px;
  padding: 4px 0;
  font-size: var(--fs-base);
  line-height: 20px;
  resize: none;
}

/* 工具栏 */
.toolbar {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
}

.toolGroup {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

/* 置灰按钮不响应指针事件，悬停提示挂在外层 span 上 */
.tipWrap {
  display: inline-flex;
}

.webSearch {
  gap: 6px;
  font-size: var(--fs-xs);
}

.webDot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  transition: background var(--dur-fast);
}

.webDot[data-on] {
  background: var(--ui-primary);
}

/* 我发送的消息 */
.history {
  width: 288px;
}

.historyHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
}

.historyTitle {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.historyCount {
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.historyList {
  max-height: 256px;
  padding: 4px 0;
  overflow: auto;
}

.historyItem {
  display: flex;
  width: 100%;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 12px;
  text-align: left;
  transition: background var(--dur-fast);
}

.historyItem:hover,
.historyItem:focus-visible {
  background: var(--bg-hover);
  outline: none;
}

.historyIndex {
  flex: none;
  margin-top: 2px;
  color: var(--text-dim);
  font-family: var(--font-code);
  font-size: var(--fs-micro);
}

.historyText {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
