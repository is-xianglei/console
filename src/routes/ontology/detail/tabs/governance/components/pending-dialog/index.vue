<script setup lang="ts">
import { computed } from 'vue'
import type { ActionExecutionLog, InstanceFact } from '@/interfaces/ontology/model'
import { NON_ADMIN_DECIDE_HINT } from '../../format'
import type { ActionDefLike, FiringLike, SentinelLike } from '../../story-model'
import PendingStory from './story.vue'

/**
 * 待审批详情：三幕故事（起因 → 判定 → 后果）。点「拒绝」「批准并执行」时由页面关掉本弹窗，
 * 再打开独立的确认弹窗（照参考 PendingStoryDialog）。
 */
defineOptions({ name: 'GovernancePendingDialog' })

const props = defineProps<{
  log: ActionExecutionLog | null
  firing: FiringLike | null
  sentinel: SentinelLike | null
  actionDef: ActionDefLike | null
  facts: InstanceFact[]
  objectValues: Record<string, unknown> | null
  factsLoading: boolean
  /** 轮询发现这条已不在待审批里：只能关闭，不再提供裁决按钮。 */
  alreadyDecided: boolean
  /** 非管理员：拒绝、批准按钮禁用，仍可查看前因后果。 */
  canDecide: boolean
  objectTypeName: (objectTypeId: string) => string
  linkTypeName: (linkTypeId: string) => string
  propertyLabel: (name: string) => string
  factPropertyLabel: (name: string) => string
}>()

const emit = defineEmits<{
  close: []
  approve: [log: ActionExecutionLog]
  reject: [log: ActionExecutionLog]
}>()

const open = computed({
  get: () => props.log !== null,
  set: (value: boolean) => {
    if (!value) emit('close')
  },
})

const title = computed(() => (props.log ? `待审批详情：${props.log.action_name || props.log.action_id}` : '待审批详情'))
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :ui="{ content: 'max-w-3xl', footer: 'justify-end' }"
  >
    <template #body>
      <div :class="$style.body">
        <UAlert
          v-if="alreadyDecided"
          color="warning"
          variant="subtle"
          icon="i-lucide-info"
          title="这条待审批已被处理"
        />

        <PendingStory
          v-if="log"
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

        <UAlert
          v-if="log && !canDecide && !alreadyDecided"
          color="info"
          variant="subtle"
          icon="i-lucide-info"
          role="status"
          :title="NON_ADMIN_DECIDE_HINT"
        />
      </div>
    </template>

    <template #footer>
      <UButton label="关闭" color="neutral" variant="outline" @click="emit('close')" />
      <template v-if="log && !alreadyDecided">
        <!-- 禁用的按钮收不到悬停事件，提示挂在外层 span 上 -->
        <UTooltip :text="NON_ADMIN_DECIDE_HINT" :disabled="canDecide">
          <span :class="$style.decideTrigger">
            <UButton
              label="拒绝"
              color="error"
              variant="outline"
              icon="i-lucide-x"
              :disabled="!canDecide"
              @click="emit('reject', log)"
            />
          </span>
        </UTooltip>
        <UTooltip :text="NON_ADMIN_DECIDE_HINT" :disabled="canDecide">
          <span :class="$style.decideTrigger">
            <UButton
              label="批准并执行"
              icon="i-lucide-check"
              color="success"
              :disabled="!canDecide"
              @click="emit('approve', log)"
            />
          </span>
        </UTooltip>
      </template>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
