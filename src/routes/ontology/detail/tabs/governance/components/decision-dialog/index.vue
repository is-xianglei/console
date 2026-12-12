<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ActionExecutionLog } from '@/interfaces/ontology/model'
import { formatFactValue, readableTargetSummary } from '../../format'

/**
 * 批准 / 拒绝确认弹窗（照参考 DecisionDialogs 的 ApproveDialog / RejectDialog）：
 * 从待审批详情点「批准并执行」「拒绝」后，详情先关掉再打开这里；取消就全部关闭。
 */
defineOptions({ name: 'GovernanceDecisionDialog' })

const props = defineProps<{
  log: ActionExecutionLog | null
  decision: 'approved' | 'rejected'
  submitting: boolean
  /** 服务端给的失败原因；弹窗里拼成「批准/拒绝提交失败：原因。请核对待办状态后重试。」 */
  error: string | null
  /** decision_already_made 或轮询发现条目已消失：只能关闭。 */
  alreadyDecided: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [reason?: string]
}>()

const open = computed({
  get: () => props.log !== null,
  set: (value: boolean) => {
    if (!value && !props.submitting) emit('close')
  },
})

const reason = ref('')

// 换一条目标时清掉上次填的原因
watch(() => props.log?.id, () => {
  reason.value = ''
})

const rejecting = computed(() => props.decision === 'rejected')
const actionName = computed(() => props.log?.action_name || props.log?.action_id || '')
const title = computed(() => `${rejecting.value ? '拒绝动作' : '批准动作'}：${actionName.value}`)
const target = computed(() => (props.log ? readableTargetSummary(props.log) : ''))
/** 参数只列前 3 个（照参考 DecisionTargetCard）。 */
const parameters = computed(() => Object.entries(props.log?.parameters ?? {}).slice(0, 3))

function confirm() {
  if (props.submitting || props.alreadyDecided) return
  emit('confirm', rejecting.value ? reason.value.trim() || undefined : undefined)
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :dismissible="!submitting"
    :close="!submitting"
    :ui="{ content: 'max-w-lg', footer: 'justify-end' }"
  >
    <template #body>
      <div v-if="log" :class="$style.body">
        <UAlert
          v-if="alreadyDecided"
          color="warning"
          variant="subtle"
          icon="i-lucide-info"
          title="这条待审批已被处理"
        />

        <dl :class="$style.summary">
          <div :class="$style.summaryRow">
            <dt :class="$style.summaryKey">动作</dt>
            <dd :class="$style.summaryValue">{{ actionName }}</dd>
          </div>
          <div :class="$style.summaryRow">
            <dt :class="$style.summaryKey">目标摘要</dt>
            <dd :class="[$style.summaryValue, $style.summaryStack]">
              <span>{{ target }}</span>
              <span v-if="log.object_instance_id" :class="$style.instance">实例 {{ log.object_instance_id }}</span>
              <span :class="$style.param">
                {{ parameters.map(([key, value]) => `${key}=${formatFactValue(value, 30)}`).join('，') || '无参数' }}
              </span>
            </dd>
          </div>
        </dl>

        <div v-if="rejecting">
          <label for="governance-reject-reason" :class="$style.label">拒绝原因</label>
          <UTextarea
            id="governance-reject-reason"
            v-model="reason"
            :rows="3"
            autofocus
            :disabled="submitting"
            :aria-invalid="Boolean(error)"
            placeholder="例如：当前风险信息不足，请补充证据后重新提交"
            :class="$style.reason"
          />
        </div>

        <p v-if="error" role="alert" :class="$style.error">
          {{ rejecting ? '拒绝' : '批准' }}提交失败：{{ error }}。请核对待办状态后重试。
        </p>
      </div>
    </template>

    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="submitting" @click="emit('close')" />
      <template v-if="!alreadyDecided">
        <UButton
          v-if="rejecting"
          label="确认拒绝"
          color="error"
          :loading="submitting"
          @click="confirm"
        />
        <UButton
          v-else
          label="批准并执行"
          icon="i-lucide-check"
          color="success"
          :loading="submitting"
          @click="confirm"
        />
      </template>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
