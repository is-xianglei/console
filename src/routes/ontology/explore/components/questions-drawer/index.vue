<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { resolveExplorationQuestion } from '@/http/ontology/exploration'
import type {
  ExplorationQuestion,
  ExplorationSessionDetail,
} from '@/interfaces/ontology/exploration'
import { useConsoleStore } from '@/stores/console'

defineOptions({ name: 'ExplorationQuestionsDrawer' })

const props = defineProps<{
  open: boolean
  detail: ExplorationSessionDetail
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  answered: []
}>()

const consoleStore = useConsoleStore()
const toast = useToast()
const answers = reactive<Record<number, string>>({})
const busyId = ref<number | null>(null)

const questions = computed(() =>
  props.detail.questions
    .filter((question) => question.status === 'open')
    .sort((left, right) => Number(right.kind === 'blocking') - Number(left.kind === 'blocking')),
)

const title = computed(() =>
  questions.value.length ? `待拍板 · ${questions.value.length}` : '待拍板',
)

function options(question: ExplorationQuestion): string[] {
  return question.suggestion && !question.options.includes(question.suggestion)
    ? [...question.options, question.suggestion]
    : question.options
}

async function submit(question: ExplorationQuestion, answer: string) {
  const text = answer.trim()
  if (!text || busyId.value !== null || !props.detail.editable) return
  busyId.value = question.id
  try {
    await resolveExplorationQuestion(
      props.detail.ontology_id,
      props.detail.session_id,
      question.id,
      text,
    )
    delete answers[question.id]
    emit('answered')
    if (!consoleStore.dispatch(`关于「${question.question}」，选择：${text}`)) {
      toast.add({ title: '答案已记录；当前会话暂不可发送', color: 'neutral' })
    }
  } catch (error) {
    toast.add({
      title: error instanceof Error ? error.message : '回答失败',
      color: 'error',
    })
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <USlideover
    :open="open"
    :title="title"
    side="right"
    :ui="{ content: 'sm:max-w-[480px]' }"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <div :class="$style.body">
        <p v-if="!questions.length" :class="$style.empty">
          <UIcon name="i-lucide-check" />
          没有待拍板的问题
        </p>
        <article v-for="question in questions" :key="question.id" :class="$style.question">
          <p :class="$style.text">
            <UIcon
              :name="question.kind === 'blocking' ? 'i-lucide-circle-alert' : 'i-lucide-circle-help'"
              :class="[$style.icon, question.kind === 'blocking' ? $style.blocking : $style.advisory]"
            />
            {{ question.question }}
          </p>
          <div v-if="options(question).length" :class="$style.options">
            <UButton
              v-for="option in options(question)"
              :key="option"
              :label="option"
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="busyId !== null || !detail.editable"
              @click="submit(question, option)"
            />
          </div>
          <div :class="$style.answer">
            <UInput
              v-model="answers[question.id]"
              size="sm"
              :disabled="busyId !== null || !detail.editable"
              placeholder="输入答案"
              :class="$style.input"
              @keydown.enter.prevent="submit(question, answers[question.id] ?? '')"
            />
            <UButton
              label="回答"
              size="sm"
              :loading="busyId === question.id"
              :disabled="!answers[question.id]?.trim() || busyId !== null || !detail.editable"
              @click="submit(question, answers[question.id] ?? '')"
            />
          </div>
        </article>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
