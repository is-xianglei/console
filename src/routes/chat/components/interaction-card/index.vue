<script setup lang="ts">
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import type {
  EnterPlanModeResolutionRequest,
  ExitPlanModeResolutionRequest,
  InteractionResolutionRequest,
  ToolApprovalResolutionRequest,
  UserQuestionResolutionRequest,
} from '@/interfaces/console/api'
import type { InteractionQuestion, InteractionStatus, SseInteraction } from '@/interfaces/console/model'
import { useConsoleStore } from '@/stores/console'
import { mcpToolRef } from '@/utils/mcp-tool'
import McpSourceBadge from '../mcp-source-badge/index.vue'

defineOptions({ name: 'InteractionCard' })

const props = defineProps<{
  interaction: SseInteraction
  status: InteractionStatus
  responseLabel?: string
}>()

const { state, respondInteraction, cancelInteraction } = useConsoleStore()
const toast = useToast()
const selectedAnswers = reactive<Record<string, string | string[]>>({})
const customAnswers = reactive<Record<string, string>>({})
const feedback = ref('')
const editedPlan = ref('')
const inputError = ref('')
const questionsSubmitAttempted = ref(false)
const activeQuestion = ref('0')
const questionFormId = `interaction-answers-${useId()}`
const cardId = `interaction-${useId()}`
const commandLabelId = `${cardId}-command-label`
const inputLabelId = `${cardId}-input-label`
interface QuestionTab {
  label: string
  value: string
  questions: Array<{ question: InteractionQuestion; index: number }>
}
const questionTabs = computed(() => {
  if (props.interaction.kind !== 'user_question') return []
  const tabs = new Map<string, QuestionTab>()
  props.interaction.request_payload.questions.forEach((question, index) => {
    const header = question.header.trim()
    const key = header ? `category:${header}` : `question:${index}`
    const tab: QuestionTab = tabs.get(key) ?? { label: header || `问题 ${index + 1}`, value: String(index), questions: [] }
    tab.questions.push({ question, index })
    tabs.set(key, tab)
  })
  return [...tabs.values()]
})
const toolInputJson = ref(
  props.interaction.kind === 'tool_approval'
    ? JSON.stringify(props.interaction.request_payload.tool.input, null, 2)
    : '',
)

const pending = computed(() => props.status === 'pending')
const open = ref(pending.value)
watch(
  () => props.status,
  (status) => {
    open.value = status === 'pending'
  },
  { immediate: true },
)
const title = computed(() => {
  switch (props.interaction.kind) {
    case 'tool_approval': return '工具调用审批'
    case 'user_question': return '需要你的回答'
    case 'enter_plan_mode': return '进入规划模式'
    case 'exit_plan_mode': return '执行计划确认'
    default: return '人工交互'
  }
})
const icon = computed(() => {
  switch (props.interaction.kind) {
    case 'tool_approval': return 'i-lucide-shield-alert'
    case 'user_question': return 'i-lucide-message-circle-question'
    case 'enter_plan_mode': return 'i-lucide-map'
    case 'exit_plan_mode': return 'i-lucide-clipboard-check'
    default: return 'i-lucide-message-circle-question'
  }
})
const suffix = computed(() => props.interaction.kind === 'user_question' ? undefined : props.interaction.kind)
const toolName = computed(() => {
  if (props.interaction.kind !== 'tool_approval') return ''
  const tool = props.interaction.request_payload.tool
  return mcpToolRef(tool.name, tool.source)?.toolName ?? tool.name
})
const toolServer = computed(() => {
  if (props.interaction.kind !== 'tool_approval') return undefined
  const tool = props.interaction.request_payload.tool
  return mcpToolRef(tool.name, tool.source)?.serverKey
})
const toolCommand = computed(() => {
  if (props.interaction.kind !== 'tool_approval') return ''
  const input = props.interaction.request_payload.tool.input
  const args = Object.entries(input)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(', ')
  return `${toolName.value}(${args})`
})
const toolInputEditable = computed(() => props.interaction.kind === 'tool_approval' && props.interaction.request_payload.can_update_input)
const toolStatusHint = computed(() => {
  if (pending.value) return '执行前需要你的明确授权'
  return props.status === 'cancelled' ? '这次工具调用已取消' : '这次工具调用已完成裁决'
})

function submit(payload: InteractionResolutionRequest, label: string) {
  if (!pending.value || state.busy) return
  respondInteraction(props.interaction.request_id, payload, label)
}

function onToolDecision(decision: 'allow_once' | 'always_allow' | 'deny') {
  if (props.interaction.kind !== 'tool_approval') return
  let updatedInput: Record<string, unknown> | undefined
  if (decision !== 'deny' && props.interaction.request_payload.can_update_input) {
    try {
      const parsed = JSON.parse(toolInputJson.value) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        inputError.value = '调用参数必须是 JSON 对象'
        return
      }
      updatedInput = parsed as Record<string, unknown>
      inputError.value = ''
    } catch {
      inputError.value = '调用参数不是合法 JSON'
      return
    }
  }
  const payload: ToolApprovalResolutionRequest = {
    kind: 'tool_approval',
    response_payload: {
      decision,
      updated_input: updatedInput,
      always_scope: decision === 'always_allow' ? 'session' : undefined,
    },
  }
  const label = decision === 'deny'
    ? '已拒绝该工具调用'
    : decision === 'always_allow'
      ? '已允许，并记住本会话规则'
      : '已允许本次执行'
  submit(payload, label)
}

async function onQuestionsSubmit() {
  if (props.interaction.kind !== 'user_question') return
  questionsSubmitAttempted.value = true
  const answers: Record<string, string> = {}
  for (const [index, question] of props.interaction.request_payload.questions.entries()) {
    const custom = customAnswers[question.question]?.trim()
    const selected = selectedAnswers[question.question]
    const value = custom || (Array.isArray(selected) ? selected.join('、') : selected)
    if (!value?.trim()) {
      activeQuestion.value = questionTabs.value.find((tab) => tab.questions.some((item) => item.index === index))?.value ?? String(index)
      await nextTick()
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const prompt = document.getElementById(`${questionFormId}-prompt-${index}`)
      prompt?.scrollIntoView({ block: 'center', inline: 'nearest' })
      prompt?.focus({ preventScroll: true })
      return
    }
    answers[question.question] = value
  }
  const payload: UserQuestionResolutionRequest = {
    kind: 'user_question',
    response_payload: { decision: 'submit', answers },
  }
  submit(payload, '回答已提交')
}

function questionHasAnswer(question: { question: string }) {
  const custom = customAnswers[question.question]?.trim()
  const selected = selectedAnswers[question.question]
  return Boolean(custom || (Array.isArray(selected) ? selected.length : selected?.trim()))
}

function onQuestionCancel() {
  const payload: UserQuestionResolutionRequest = {
    kind: 'user_question',
    response_payload: { decision: 'cancel' },
  }
  submit(payload, '已取消回答')
}

function onPlanDecision(decision: 'approve' | 'reject') {
  if (props.interaction.kind === 'enter_plan_mode') {
    const payload: EnterPlanModeResolutionRequest = {
      kind: 'enter_plan_mode',
      response_payload: {
        decision,
        feedback: decision === 'reject' ? feedback.value.trim() || undefined : undefined,
      },
    }
    submit(payload, decision === 'approve' ? '已进入规划模式' : '已拒绝进入规划模式')
  } else if (props.interaction.kind === 'exit_plan_mode') {
    const payload: ExitPlanModeResolutionRequest = {
      kind: 'exit_plan_mode',
      response_payload: {
        decision,
        feedback: decision === 'reject' ? feedback.value.trim() || undefined : undefined,
        edited_plan: decision === 'approve' ? editedPlan.value.trim() || undefined : undefined,
      },
    }
    submit(payload, decision === 'approve' ? '计划已批准执行' : '计划已退回修改')
  }
}

/** 交互已经决定时后端返回 409，原因直接展示。 */
async function onCancelRun() {
  const result = await cancelInteraction(props.interaction.request_id, props.interaction.suspension_id)
  if (!result.ok && result.message) toast.add({ title: result.message, color: 'error', icon: 'i-lucide-circle-alert' })
}
</script>

<template>
  <UChatTool
    :text="title"
    :suffix="interaction.kind === 'tool_approval' ? toolName : suffix"
    :icon="icon"
    :error="status === 'cancelled'"
    variant="card"
    chevron="leading"
    :open="open"
    :class="$style.card"
    @update:open="open = $event"
    :ui="interaction.kind === 'user_question'
      ? { body: $style.questionBody, actions: $style.questionFooter }
      : interaction.kind === 'tool_approval'
        ? { body: $style.approvalBody, actions: $style.approvalFooter }
        : undefined"
  >
    <template #default>
      <div v-if="interaction.kind === 'tool_approval'" :class="$style.stack">
        <div :class="$style.statusLine">
          <UBadge v-if="pending" color="warning" variant="subtle" icon="i-lucide-shield-alert">需要确认</UBadge>
          <UBadge v-else-if="status === 'cancelled'" color="neutral" variant="subtle" icon="i-lucide-circle-x">已取消</UBadge>
          <UBadge v-else color="success" variant="subtle" icon="i-lucide-circle-check">已处理</UBadge>
          <span :class="$style.statusHint">{{ toolStatusHint }}</span>
        </div>
        <div v-if="toolServer" :class="$style.source">
          <McpSourceBadge :server-key="toolServer" />
        </div>
        <p :class="$style.text">{{ interaction.request_payload.reason || '该工具调用可能修改工作区或访问外部资源。' }}</p>
        <section :class="$style.section" :aria-labelledby="commandLabelId">
          <div :id="commandLabelId" :class="$style.sectionLabel">
            <UIcon name="i-lucide-terminal" aria-hidden="true" />
            <span>即将执行</span>
          </div>
          <pre :class="$style.command"><code>{{ toolCommand }}</code></pre>
        </section>
        <section :class="$style.section" :aria-labelledby="inputLabelId">
          <div :id="inputLabelId" :class="$style.sectionLabel">
            <UIcon name="i-lucide-braces" aria-hidden="true" />
            <span>调用参数</span>
            <span :class="$style.sectionMeta">JSON</span>
          </div>
          <UTextarea v-if="toolInputEditable" v-model="toolInputJson" :class="$style.code" autoresize :maxrows="10" aria-label="调用参数 JSON" />
          <pre v-else :class="$style.json"><code>{{ toolInputJson }}</code></pre>
        </section>
        <UAlert v-if="inputError" color="error" variant="subtle" :description="inputError" />
      </div>

      <UForm
        v-else-if="interaction.kind === 'user_question'"
        :id="questionFormId"
        :state="selectedAnswers"
        :aria-labelledby="`${questionFormId}-title`"
        :class="$style.questionForm"
        @submit="onQuestionsSubmit"
      >
        <h2 :id="`${questionFormId}-title`" :class="$style.visuallyHidden">请回答以下问题</h2>
        <UTabs
          v-model="activeQuestion"
          :items="questionTabs"
          variant="link"
          size="sm"
          :ui="{ root: $style.questionTabs, list: $style.questionTabList, trigger: $style.questionTabTrigger, indicator: $style.questionTabIndicator }"
        >
          <template #trailing="{ item }">
            <template v-if="item.questions.every(({ question }) => questionHasAnswer(question))">
              <UIcon name="i-lucide-check" :class="$style.answeredIcon" aria-hidden="true" />
              <span :class="$style.visuallyHidden">已回答</span>
            </template>
          </template>
          <template #content="{ item }">
            <article
              v-for="{ question, index } in item.questions"
              :key="index"
              :class="$style.questionBlock"
              :aria-labelledby="`${questionFormId}-prompt-${index}`"
            >
              <header :class="$style.questionHeading">
                <h3 :id="`${questionFormId}-prompt-${index}`" :class="$style.questionPrompt" tabindex="-1">{{ question.question }}</h3>
                <span v-if="question.multiSelect" :class="$style.questionHint">可多选</span>
              </header>
              <URadioGroup
                v-if="!question.multiSelect && question.options.length"
                v-model="selectedAnswers[question.question] as string"
                :name="`${questionFormId}-choice-${index}`"
                :legend="question.question"
                :aria-invalid="questionsSubmitAttempted && !questionHasAnswer(question) || undefined"
                :aria-describedby="questionsSubmitAttempted && !questionHasAnswer(question) ? `${questionFormId}-error-${index}` : undefined"
                :items="question.options.map((option) => ({ label: option.label, value: option.label, description: option.description }))"
                variant="card"
                color="primary"
                size="sm"
                :ui="{ fieldset: $style.optionList, item: $style.optionItem, wrapper: $style.optionCopy, label: $style.optionLabel, description: $style.optionDescription, legend: $style.visuallyHidden }"
              />
              <UCheckboxGroup
                v-else-if="question.options.length"
                v-model="selectedAnswers[question.question] as string[]"
                :name="`${questionFormId}-choice-${index}`"
                :legend="question.question"
                :aria-invalid="questionsSubmitAttempted && !questionHasAnswer(question) || undefined"
                :aria-describedby="questionsSubmitAttempted && !questionHasAnswer(question) ? `${questionFormId}-error-${index}` : undefined"
                :items="question.options.map((option) => ({ label: option.label, value: option.label, description: option.description }))"
                variant="card"
                color="primary"
                size="sm"
                :ui="{ fieldset: $style.optionList, item: $style.optionItem, wrapper: $style.optionCopy, label: $style.optionLabel, description: $style.optionDescription, legend: $style.visuallyHidden }"
              />
              <UFormField label="其他回答" :class="$style.otherAnswerField">
                <UInput
                  v-model="customAnswers[question.question]"
                  :name="`${questionFormId}-custom-${index}`"
                  :class="$style.otherAnswerInput"
                  :aria-invalid="questionsSubmitAttempted && !questionHasAnswer(question) || undefined"
                  :aria-describedby="questionsSubmitAttempted && !questionHasAnswer(question) ? `${questionFormId}-error-${index}` : undefined"
                  placeholder="填写后将替代所选答案"
                />
              </UFormField>
              <p v-if="questionsSubmitAttempted && !questionHasAnswer(question)" :id="`${questionFormId}-error-${index}`" :class="$style.questionError" role="alert">
                请先选择一个选项，或填写其他回答。
              </p>
            </article>
          </template>
        </UTabs>
      </UForm>

      <div v-else :class="$style.stack">
        <p v-if="interaction.kind === 'enter_plan_mode'" :class="$style.text">{{ interaction.request_payload.message }}</p>
        <template v-else>
          <div :class="[$style.planMeta, 'mono']">计划版本 {{ interaction.request_payload.plan_version }}</div>
          <pre :class="$style.plan">{{ interaction.request_payload.plan }}</pre>
          <UFormField label="编辑后的计划" hint="可选">
            <UTextarea v-model="editedPlan" autoresize :maxrows="12" placeholder="保持为空则按原计划执行" />
          </UFormField>
        </template>
        <UFormField label="反馈" hint="拒绝时可填写">
          <UTextarea v-model="feedback" autoresize :maxrows="5" />
        </UFormField>
      </div>

      <p v-if="!pending" :class="$style.result" :data-cancelled="status === 'cancelled' || undefined">
        <UIcon :name="status === 'cancelled' ? 'i-lucide-circle-x' : 'i-lucide-circle-check'" />
        {{ responseLabel || (status === 'cancelled' ? '交互已取消' : '交互已处理') }}
      </p>
    </template>

    <template v-if="pending" #actions>
      <template v-if="interaction.kind === 'tool_approval'">
        <div :class="$style.actionRow">
          <div :class="$style.actionHint">
            <UIcon name="i-lucide-lock-keyhole" aria-hidden="true" />
            <span>确认后才会执行此调用</span>
          </div>
          <div :class="$style.actions" role="group" aria-label="工具调用审批操作">
            <UButton size="sm" icon="i-lucide-check" label="允许一次" :loading="state.busy" @click="onToolDecision('allow_once')" />
            <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-check-check" label="始终允许" :disabled="state.busy" @click="onToolDecision('always_allow')" />
            <UButton size="sm" color="error" variant="outline" icon="i-lucide-x" label="拒绝" :disabled="state.busy" @click="onToolDecision('deny')" />
            <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-circle-stop" label="取消本次运行" :disabled="state.busy" @click="onCancelRun" />
          </div>
        </div>
      </template>
      <template v-else-if="interaction.kind === 'enter_plan_mode' || interaction.kind === 'exit_plan_mode'">
        <UButton size="xs" icon="i-lucide-check" :label="interaction.kind === 'enter_plan_mode' ? '进入规划模式' : '批准执行'" :loading="state.busy" @click="onPlanDecision('approve')" />
        <UButton size="xs" color="error" variant="outline" icon="i-lucide-undo-2" label="退回" :disabled="state.busy" @click="onPlanDecision('reject')" />
      </template>
      <template v-else-if="interaction.kind === 'user_question'">
        <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-circle-stop" label="停止运行" :disabled="state.busy" @click="onCancelRun" />
        <span :class="$style.questionActionSpacer"></span>
        <UButton type="button" size="xs" color="neutral" variant="outline" label="暂不回答" :disabled="state.busy" @click="onQuestionCancel" />
        <UButton type="submit" :form="questionFormId" size="xs" icon="i-lucide-send" label="提交回答" :loading="state.busy" />
      </template>
      <UButton v-if="interaction.kind !== 'user_question' && interaction.kind !== 'tool_approval'" size="xs" color="neutral" variant="ghost" icon="i-lucide-circle-stop" label="取消本次运行" :disabled="state.busy" @click="onCancelRun" />
    </template>
  </UChatTool>
</template>

<style module src="./index.module.css"></style>
