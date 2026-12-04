<script setup lang="ts">
import { computed, ref } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { useStickToBottom } from '@/hooks'
import { resolveExplorationQuestion } from '@/http/ontology/exploration'
import type {
  ExplorationQuestion,
  ExplorationSessionDetail,
} from '@/interfaces/ontology/exploration'
import ConversationMessage from '@/routes/chat/components/conversation-message/index.vue'
import TaskBar from '@/routes/chat/components/task-bar/index.vue'
import { useConsoleStore } from '@/stores/console'

defineOptions({ name: 'ExplorationChatPanel' })

const props = defineProps<{ detail: ExplorationSessionDetail }>()
const emit = defineEmits<{ answered: []; questions: [] }>()

const consoleStore = useConsoleStore()
const toast = useToast()
const { state, dispatch, stopExecution } = consoleStore

const draft = ref('')
const scroller = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
useStickToBottom(scroller, inner)

const openBlocking = computed(() =>
  props.detail.questions.filter(
    (question) => question.kind === 'blocking' && question.status === 'open',
  ),
)
const openQuestions = computed(() =>
  props.detail.questions.filter((question) => question.status === 'open'),
)
const visibleQuestions = computed(() => openBlocking.value.slice(0, 2))

function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
  // 中文输入法确认候选词时仍会触发 Enter，不能将尚在组合的文字发出。
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  send()
}

function send() {
  const text = draft.value.trim()
  if (!text || !props.detail.editable) return
  if (!dispatch(text)) {
    toast.add({ title: '当前会话不可写，请确认你有权限', color: 'error' })
    return
  }
  draft.value = ''
}

async function answer(question: ExplorationQuestion, option: string) {
  if (!props.detail.editable) return
  try {
    await resolveExplorationQuestion(
      props.detail.ontology_id,
      props.detail.session_id,
      question.id,
      option,
    )
    emit('answered')
    if (!dispatch(`关于「${question.question}」，选择：${option}`)) {
      toast.add({ title: '答案已记录；当前会话暂不可发送', color: 'neutral' })
    }
  } catch (error) {
    toast.add({
      title: error instanceof Error ? error.message : '回答失败',
      color: 'error',
    })
  }
}
</script>

<template>
  <section :class="$style.chat" aria-label="探索对话">
    <header :class="$style.head">
      <span :class="$style.headMark" aria-hidden="true">
        <UIcon name="i-lucide-compass" />
      </span>
      <div :class="$style.heading">
        <h2>探索对话</h2>
        <p>对话梳理业务，沉淀模型与需求</p>
      </div>
      <span
        :class="$style.version"
        :title="`本会话绑定版本：${detail.ontology_name} ${detail.version_number}`"
      >
        <UIcon name="i-lucide-git-branch" />
        <span>{{ detail.ontology_name }} <code>{{ detail.version_number }}</code></span>
      </span>
    </header>

    <div v-if="openQuestions.length || state.busy" :class="$style.headActions">
      <UButton
        v-if="openQuestions.length"
        :label="`待拍板 ${openQuestions.length}`"
        icon="i-lucide-list-checks"
        color="neutral"
        variant="ghost"
        size="xs"
        @click="emit('questions')"
      />
      <span v-if="state.busy" :class="$style.busy" role="status">
        <UIcon name="i-lucide-loader-circle" :class="$style.spinner" />
        正在处理
      </span>
    </div>

    <div
      ref="scroller"
      :class="$style.scroll"
      role="log"
      aria-live="polite"
      :aria-busy="state.busy"
    >
      <div ref="inner" :class="$style.inner">
        <UEmpty
          v-if="!state.messages.length"
          variant="naked"
          title="从一个业务场景开始"
          description="描述谁参与、处理什么事项，以及希望达成的结果。我会帮你逐步梳理业务模型。"
          :class="$style.empty"
          role="status"
        >
          <template #leading>
            <span :class="$style.emptyMark" aria-hidden="true">
              <UIcon name="i-lucide-messages-square" />
            </span>
          </template>
        </UEmpty>
        <ConversationMessage
          v-for="message in state.messages"
          :key="message.id"
          :message="message"
          :busy="state.busy"
        />
      </div>
    </div>

    <div v-if="visibleQuestions.length" :class="$style.questions" aria-label="待回答的阻塞问题">
      <article v-for="question in visibleQuestions" :key="question.id" :class="$style.question">
        <p>{{ question.question }}</p>
        <div v-if="question.options.length" :class="$style.options">
          <UButton
            v-for="option in question.options"
            :key="option"
            :label="option"
            size="xs"
            color="neutral"
            variant="outline"
            :disabled="!detail.editable"
            @click="answer(question, option)"
          />
        </div>
        <p v-else-if="question.suggestion" :class="$style.suggestion">
          建议：{{ question.suggestion }}
        </p>
      </article>
    </div>

    <TaskBar />

    <div :class="$style.composer">
      <UTextarea
        v-model="draft"
        :rows="2"
        :maxrows="6"
        autoresize
        :disabled="!detail.editable"
        aria-label="业务探索消息"
        :placeholder="detail.editable ? '描述业务、回答澄清问题…' : '当前版本为只读，无法发送消息'"
        :class="$style.input"
        :ui="{ base: $style.inputBase }"
        @keydown="onComposerKeydown"
      />
      <div :class="$style.composerFooter">
        <span :class="$style.hint">
          <template v-if="detail.editable">Enter 发送<span :class="$style.newlineHint">，Shift + Enter 换行</span></template>
          <template v-else><UIcon name="i-lucide-lock" /> 当前版本只读</template>
        </span>
        <div :class="$style.actions">
          <UButton
            v-if="state.busy"
            label="停止"
            icon="i-lucide-square"
            color="error"
            variant="soft"
            size="sm"
            @click="stopExecution"
          />
          <UButton
            label="发送"
            icon="i-lucide-arrow-up"
            size="sm"
            :disabled="!draft.trim() || !detail.editable"
            @click="send"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
