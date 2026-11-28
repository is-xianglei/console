<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ActionExecutionLog, InstanceFact } from '@/interfaces/ontology/model'
import { formatFactValue, readableTargetSummary } from '../../format'
import type { ActionDefLike, FiringLike, SentinelLike } from '../../story-model'
import PendingStory from './story.vue'

defineOptions({ name: 'GovernancePendingDialog' })

const props = defineProps<{
  log: ActionExecutionLog | null
  firing: FiringLike | null
  sentinel: SentinelLike | null
  actionDef: ActionDefLike | null
  facts: InstanceFact[]
  objectValues: Record<string, unknown> | null
  factsLoading: boolean
  submitting: boolean
  error: string | null
  /** decision_already_made：这条已被处理，关闭后刷新即可，不再提供裁决按钮。 */
  alreadyDecided: boolean
  objectTypeName: (objectTypeId: string) => string
  linkTypeName: (linkTypeId: string) => string
  propertyLabel: (name: string) => string
  factPropertyLabel: (name: string) => string
}>()

const emit = defineEmits<{
  close: []
  decide: [decision: 'approved' | 'rejected', reason?: string]
}>()

const open = computed({
  get: () => props.log !== null,
  set: (value: boolean) => {
    if (!value && !props.submitting) emit('close')
  },
})

type Phase = 'story' | 'reject' | 'approve'
const phase = ref<Phase>('story')
const reason = ref('')
const reasonRef = ref<{ $el?: HTMLElement } | null>(null)

// 进入拒绝步骤时把焦点放到原因输入框
watch(phase, async (value) => {
  if (value !== 'reject') return
  await nextTick()
  const root = reasonRef.value?.$el
  root?.querySelector('textarea')?.focus()
})

// 换一条待审批时回到故事视图并清掉上次填的原因
watch(() => props.log?.id, () => {
  phase.value = 'story'
  reason.value = ''
})

const target = computed(() => (props.log ? readableTargetSummary(props.log) : ''))
const parameters = computed(() => Object.entries(props.log?.parameters ?? {}))
const title = computed(() => (props.log ? `待审批 · ${props.log.actionName || props.log.actionId}` : '待审批'))

function confirmReject() {
  if (props.submitting) return
  emit('decide', 'rejected', reason.value.trim() || undefined)
}

function confirmApprove() {
  if (props.submitting) return
  emit('decide', 'approved')
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :dismissible="!submitting"
    :close="!submitting"
    :ui="{ content: 'max-w-3xl', footer: 'justify-end' }"
    @update:open="(value: boolean) => { if (!value && !submitting) emit('close') }"
  >
    <template #body>
      <div :class="$style.body">
        <UAlert
          v-if="alreadyDecided"
          color="warning"
          variant="subtle"
          icon="i-lucide-info"
          title="这条待审批已被处理"
          description="列表已刷新；如果仍有其他待审批，可继续处理。"
        />

        <PendingStory
          v-if="log && phase === 'story'"
          :log="log"
          :firing="firing"
          :sentinel="sentinel"
          :action-def="actionDef"
          :facts="facts"
          :object-values="objectValues"
          :facts-loading="factsLoading"
          :object-type-name="objectTypeName"
          :link-type-name="linkTypeName"
          :property-label="propertyLabel"
          :fact-property-label="factPropertyLabel"
        />

        <template v-else-if="log">
          <dl :class="$style.summary">
            <div :class="$style.summaryRow">
              <dt :class="$style.summaryKey">动作</dt>
              <dd :class="$style.summaryValue">{{ log.actionName || log.actionId }}</dd>
            </div>
            <div :class="$style.summaryRow">
              <dt :class="$style.summaryKey">目标</dt>
              <dd :class="$style.summaryValue">
                {{ target }}
                <span v-if="log.objectInstanceId" :class="$style.instanceId">{{ log.objectInstanceId }}</span>
              </dd>
            </div>
            <div :class="$style.summaryRow">
              <dt :class="$style.summaryKey">参数</dt>
              <dd :class="$style.summaryValue">
                <span v-if="!parameters.length" :class="$style.dim">无参数</span>
                <span v-for="[key, value] in parameters" :key="key" :class="$style.param">{{ key }}={{ formatFactValue(value, 24) }}</span>
              </dd>
            </div>
          </dl>

          <div v-if="phase === 'reject'">
            <label for="governance-reject-reason" :class="$style.label">拒绝原因</label>
            <UTextarea
              id="governance-reject-reason"
              ref="reasonRef"
              v-model="reason"
              :rows="3"
              :disabled="submitting"
              placeholder="选填，例如：读数抖动，复核后不属实"
              :class="$style.reason"
            />
            <p :class="$style.hint">原因会与拒绝结果一起记录到决策事实，便于追溯。</p>
          </div>
          <p v-else :class="$style.hint">确认后立即执行该动作，并把执行结果写入事实流。</p>
        </template>

        <p v-if="error" role="alert" :class="$style.error">{{ error }}</p>
      </div>
    </template>

    <template #footer>
      <template v-if="phase === 'story'">
        <UButton label="关闭" color="neutral" variant="outline" :disabled="submitting" @click="emit('close')" />
        <UButton
          v-if="log && !alreadyDecided"
          label="拒绝"
          color="error"
          variant="outline"
          icon="i-lucide-x"
          :disabled="submitting"
          @click="phase = 'reject'"
        />
        <UButton
          v-if="log && !alreadyDecided"
          label="批准并执行"
          icon="i-lucide-check"
          :loading="submitting"
          @click="phase = 'approve'"
        />
      </template>
      <template v-else>
        <UButton label="取消" color="neutral" variant="outline" :disabled="submitting" @click="phase = 'story'" />
        <UButton
          v-if="phase === 'reject'"
          label="确认拒绝"
          color="error"
          :loading="submitting"
          @click="confirmReject"
        />
        <UButton
          v-else
          label="确认批准并执行"
          icon="i-lucide-check"
          :loading="submitting"
          @click="confirmApprove"
        />
      </template>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
