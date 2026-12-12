<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { ApprovalStatus } from '@/interfaces'
import { useConsoleStore } from '@/stores/console'
import { mcpToolRef } from '@/utils/mcp-tool'
import McpSourceBadge from '../mcp-source-badge/index.vue'

defineOptions({ name: 'ApprovalCard' })

const props = defineProps<{
  requestId: string
  toolName: string
  toolInput: Record<string, unknown>
  reason: string
  status: ApprovalStatus
}>()

const { state, respondApproval } = useConsoleStore()
const cardId = `approval-${useId()}`
const commandLabelId = `${cardId}-command-label`
const inputLabelId = `${cardId}-input-label`

const pending = computed(() => props.status === 'pending')
const open = ref(pending.value)
watch(
  () => props.status,
  (status) => {
    open.value = status === 'pending'
  },
  { immediate: true },
)
const denied = computed(() => props.status === 'deny')
const toolRef = computed(() => mcpToolRef(props.toolName))
const displayToolName = computed(() => toolRef.value?.toolName ?? props.toolName)
const mcpServer = computed(() => toolRef.value?.serverKey)

/** 完整调用签名只放在正文，避免标题被长参数撑坏。 */
const command = computed(() => {
  const args = Object.entries(props.toolInput)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value)}`)
    .join(', ')
  return `${displayToolName.value}(${args})`
})

const inputJson = computed(() => JSON.stringify(props.toolInput, null, 2))

const suffix = computed(() => {
  if (pending.value) return displayToolName.value
  if (denied.value) return '已拒绝'
  return '已允许'
})

const statusHint = computed(() => pending.value ? '执行前需要你的明确授权' : '这次工具调用已完成裁决')

const resolvedText = computed(() => {
  switch (props.status) {
    case 'allow_once': return '已允许本次执行'
    case 'always_allow': return '已允许，并记住本会话规则'
    case 'deny': return '已拒绝该工具调用'
    default: return ''
  }
})

function decide(decision: 'allow_once' | 'always_allow' | 'deny') {
  if (!pending.value || state.busy) return
  respondApproval(props.requestId, decision)
}
</script>

<template>
  <UChatTool
    text="工具调用审批"
    :suffix="suffix"
    icon="i-lucide-shield-alert"
    :error="denied"
    variant="card"
    chevron="leading"
    :open="open"
    :class="$style.card"
    @update:open="open = $event"
    :ui="{ body: $style.body, actions: $style.footer }"
  >
    <template #default>
      <div :class="$style.stack">
        <div :class="$style.statusLine">
          <UBadge v-if="pending" color="warning" variant="subtle" icon="i-lucide-shield-alert">需要确认</UBadge>
          <UBadge v-else-if="denied" color="error" variant="subtle" icon="i-lucide-circle-x">已拒绝</UBadge>
          <UBadge v-else color="success" variant="subtle" icon="i-lucide-circle-check">已处理</UBadge>
          <span :class="$style.statusHint">{{ statusHint }}</span>
        </div>

        <div v-if="mcpServer" :class="$style.source">
          <McpSourceBadge :server-key="mcpServer" />
        </div>

        <p :class="$style.reason">{{ reason || '该工具调用可能修改工作区或访问外部资源。' }}</p>

        <section :class="$style.section" :aria-labelledby="commandLabelId">
          <div :id="commandLabelId" :class="$style.sectionLabel">
            <UIcon name="i-lucide-terminal" aria-hidden="true" />
            <span>即将执行</span>
          </div>
          <pre :class="$style.command"><code>{{ command }}</code></pre>
        </section>

        <section :class="$style.section" :aria-labelledby="inputLabelId">
          <div :id="inputLabelId" :class="$style.sectionLabel">
            <UIcon name="i-lucide-braces" aria-hidden="true" />
            <span>调用参数</span>
            <span :class="$style.sectionMeta">JSON</span>
          </div>
          <pre :class="$style.json"><code>{{ inputJson }}</code></pre>
        </section>

        <p v-if="!pending" :class="$style.resolved" :data-denied="denied || undefined">
          <UIcon :name="denied ? 'i-lucide-circle-x' : 'i-lucide-circle-check'" aria-hidden="true" />
          {{ resolvedText }}
        </p>
      </div>
    </template>

    <template v-if="pending" #actions>
      <div :class="$style.actionRow">
        <div :class="$style.actionHint">
          <UIcon name="i-lucide-lock-keyhole" aria-hidden="true" />
          <span>确认后才会执行此调用</span>
        </div>
        <div :class="$style.actions" role="group" aria-label="工具调用审批操作">
          <UButton size="sm" icon="i-lucide-check" :loading="state.busy" @click="decide('allow_once')">允许一次</UButton>
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-check-check" :disabled="state.busy" @click="decide('always_allow')">始终允许</UButton>
          <UButton size="sm" color="error" variant="outline" icon="i-lucide-x" :disabled="state.busy" @click="decide('deny')">拒绝</UButton>
        </div>
      </div>
    </template>
  </UChatTool>
</template>

<style module src="./index.module.css"></style>
