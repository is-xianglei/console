<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { StewardArtifact } from '@/interfaces/data-integration/model'
import { formatFileSize } from '../../../file-asset-model'
import { renderMarkdown } from '@/utils'
import { SUGGESTED_PROMPTS, messageAnchorId, type StewardTimelineItem } from '../../steward-model'
import StepTrace from './step-trace.vue'

/**
 * 对话时间线（照参考）：空态是机器人图标、标题、一句话与推荐问题；
 * 有内容时按时间排列附件卡（右侧，悬停出现下载 / 移除）、用户消息（右侧气泡，带操作目标）、
 * 助手消息（左侧，工具步骤 + 失败提示或 markdown 正文）。内容变化后平滑滚到底部。
 * suggestionsDisabled：对话服务未接入时推荐问题置灰，悬停提示 disabledTip。
 */
defineOptions({ name: 'StewardConversationTimeline' })

const props = defineProps<{
  timeline: readonly StewardTimelineItem[]
  busy: boolean
  suggestionsDisabled?: boolean
  disabledTip?: string
}>()

const emit = defineEmits<{
  suggested: [prompt: string]
  downloadFile: [file: StewardArtifact]
  removeFile: [artifactId: string]
}>()

const bottom = ref<HTMLDivElement | null>(null)

watch(() => props.timeline, () => {
  void nextTick(() => bottom.value?.scrollIntoView({ behavior: 'smooth' }))
})
</script>

<template>
  <div v-if="timeline.length === 0" :class="$style.empty">
    <span :class="$style.emptyIcon" aria-hidden="true"><UIcon name="i-lucide-bot" /></span>
    <h2 :class="$style.emptyTitle">让数据管家替你编排流水线</h2>
    <p :class="$style.emptyText">数据管家Agent可以帮助您托管和编排流水线</p>
    <div :class="$style.suggestions">
      <UTooltip v-for="prompt in SUGGESTED_PROMPTS" :key="prompt" :text="suggestionsDisabled ? disabledTip : undefined" :disabled="!suggestionsDisabled || !disabledTip">
        <span>
          <UButton
            :label="prompt"
            color="neutral"
            variant="outline"
            size="xs"
            :disabled="busy || suggestionsDisabled"
            :class="$style.suggestion"
            @click="emit('suggested', prompt)"
          />
        </span>
      </UTooltip>
    </div>
  </div>

  <div v-else :class="$style.list">
    <template v-for="item in timeline" :key="item.key">
      <div v-if="item.kind === 'file' || item.kind === 'upload'" :class="$style.row" data-side="user">
        <span :class="$style.avatar" aria-hidden="true"><UIcon name="i-lucide-paperclip" /></span>
        <div :class="$style.fileCard" :data-uploading="item.kind === 'upload' ? '' : undefined">
          <span :class="$style.fileIcon">
            <UIcon :name="item.kind === 'upload' ? 'i-lucide-loader-circle' : 'i-lucide-file-text'" :class="{ 'animate-spin': item.kind === 'upload' }" />
          </span>
          <div :class="$style.fileText">
            <div :class="$style.fileName" :title="item.kind === 'upload' ? item.upload.name : item.file.filename">
              {{ item.kind === 'upload' ? item.upload.name : item.file.filename }}
            </div>
            <div :class="$style.fileMeta">
              {{ item.kind === 'upload' ? '上传中…' : `会话附件 · ${formatFileSize(item.file.size)} · 仅本会话可见` }}
            </div>
          </div>
          <div v-if="item.kind === 'file'" :class="$style.fileActions">
            <UButton icon="i-lucide-download" color="neutral" variant="ghost" size="xs" square title="下载文件" aria-label="下载文件" @click="emit('downloadFile', item.file)" />
            <UButton icon="i-lucide-x" color="error" variant="ghost" size="xs" square title="移除附件" aria-label="移除附件" @click="emit('removeFile', item.file.id)" />
          </div>
        </div>
      </div>

      <div v-else-if="item.message.role === 'user'" :id="messageAnchorId(item.message.id)" :class="[$style.row, $style.userRow]" data-side="user">
        <span :class="$style.avatar" aria-hidden="true"><UIcon name="i-lucide-user" /></span>
        <div :class="$style.userBubble">
          <p v-if="item.message.targetName" :class="$style.target">
            <UIcon name="i-lucide-workflow" /> 操作目标 · {{ item.message.targetName }}
          </p>
          <p :class="$style.userText">{{ item.message.content }}</p>
        </div>
      </div>

      <div v-else :class="$style.row">
        <span :class="$style.avatar" data-role="assistant" aria-hidden="true"><UIcon name="i-lucide-bot" /></span>
        <div :class="$style.assistantBody">
          <StepTrace :steps="item.message.steps" :running="item.message.loading" />
          <div v-if="item.message.error" :class="$style.errorBox" role="alert">
            <UIcon name="i-lucide-triangle-alert" />
            <span>{{ item.message.error }}</span>
          </div>
          <div v-else-if="item.message.content" class="md" v-html="renderMarkdown(item.message.content)"></div>
        </div>
      </div>
    </template>
    <div ref="bottom" />
  </div>
</template>

<style module src="./timeline.module.css"></style>
