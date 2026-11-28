<script setup lang="ts">
import { computed } from 'vue'
import { RelativeTime } from '@/components'
import type { ActionExecutionLog, InstanceFact } from '@/interfaces/ontology/model'
import {
  formatDateTime,
  formatDecisionValue,
  formatFactValue,
  readableTargetSummary,
} from '../../format'
import {
  buildBindingSentence,
  buildConditionSentence,
  buildEffectPreview,
  firingMatchedInstanceIds,
  SENTINEL_STATE_LABEL,
  sentinelState,
  type ActionDefLike,
  type EffectPreviewItem,
  type FiringLike,
  type SentinelLike,
} from '../../story-model'

defineOptions({ name: 'GovernancePendingStory' })

const props = defineProps<{
  log: ActionExecutionLog
  firing: FiringLike | null
  sentinel: SentinelLike | null
  actionDef: ActionDefLike | null
  facts: InstanceFact[]
  objectValues: Record<string, unknown> | null
  factsLoading: boolean
  objectTypeName: (objectTypeId: string) => string
  linkTypeName: (linkTypeId: string) => string
  propertyLabel: (name: string) => string
  factPropertyLabel: (name: string) => string
}>()

const target = computed(() => readableTargetSummary(props.log))
const sentinelTriggered = computed(() => Boolean(props.firing) || props.log.triggerSource?.startsWith('sentinel:') === true)
const matched = computed(() => (props.firing ? firingMatchedInstanceIds(props.firing) : { entered: [], others: [] }))
const sentinelLabel = computed(() => (props.sentinel?.displayName || props.sentinel?.name || '').trim())
const bindingSentence = computed(() => buildBindingSentence(props.sentinel, props.objectTypeName))
const conditionSentence = computed(() => buildConditionSentence(props.sentinel))

const effects = computed<EffectPreviewItem[]>(() => {
  const items = buildEffectPreview({
    action: props.actionDef,
    parameters: props.log.parameters,
    targetLabel: target.value,
    objectValues: props.objectValues,
    effects: props.log.effects,
    typeName: props.objectTypeName,
    linkName: props.linkTypeName,
    propertyLabel: props.propertyLabel,
  })
  // 发布快照里找不到动作定义时，退回日志里预演过的效果描述
  if (items.length === 1 && items[0]!.type === 'unknown' && props.log.effects?.length) {
    return props.log.effects.map((effect) => ({ type: effect.type, sentence: effect.description }))
  }
  return items
})

const parameters = computed(() => Object.entries(props.log.parameters ?? {}))

/** 目标实例的关键属性，最多四条；取不到时退回动作参数。 */
const evidence = computed(() => {
  const values = props.objectValues
  const entries = values
    ? Object.entries(values).filter(([, value]) => value !== null && value !== undefined && value !== '').slice(0, 4)
    : []
  return entries.length ? entries.map(([key, value]) => `${props.propertyLabel(key)}=${formatFactValue(value, 24)}`) : []
})

/** 最近变化：决策事实读成批准/拒绝，链接事实只留目标 id，其余显示值。 */
function factValueText(fact: InstanceFact): string {
  if (fact.present === false) return '(已删除)'
  const decision = formatDecisionValue(fact.value)
  if (decision) return decision.reason ? `${decision.decision === 'approved' ? '批准' : '拒绝'}：${decision.reason}` : decision.decision === 'approved' ? '批准' : '拒绝'
  const value = fact.value
  if (value && typeof value === 'object' && 'targetObjectId' in (value as Record<string, unknown>)) {
    return `关联 ${String((value as Record<string, unknown>).targetObjectId)}`
  }
  return formatFactValue(value, 30)
}


</script>

<template>
  <div :class="$style.story">
    <section :class="$style.act" aria-labelledby="story-cause">
      <p :class="$style.head">
        <span :class="$style.step">起因</span>
        <span id="story-cause" :class="$style.actTitle">哪个数据变了</span>
      </p>
      <p :class="$style.lead">
        <template v-if="sentinelTriggered && firing">
          {{ formatDateTime(firing.createdAt) }}，哨兵「{{ firing.sentinelName }}」侦测到数据变化：
          本批命中 <b>{{ firing.matchCount }}</b> 个实例<template v-if="matched.entered.length">，其中 <b>{{ matched.entered.length }}</b> 个新进入命中集合</template><template v-if="matched.others.length">（另有 {{ matched.others.length }} 个持续命中）</template>。
        </template>
        <template v-else-if="log.triggerSource === 'manual'">
          {{ log.actorId || '用户' }} 在 {{ formatDateTime(log.executedAt) }} 手动发起。
        </template>
        <template v-else-if="sentinelTriggered">
          哨兵在 {{ formatDateTime(log.executedAt) }} 侦测到数据变化后发起。
        </template>
        <template v-else>
          系统在 {{ formatDateTime(log.executedAt) }} 发起。
        </template>
      </p>

      <div :class="$style.evidence">
        <p :class="$style.evidenceTitle">{{ target }}</p>
        <div v-if="evidence.length" :class="$style.params">
          <span v-for="item in evidence" :key="item" :class="$style.param">{{ item }}</span>
        </div>
        <div v-else-if="parameters.length" :class="$style.params">
          <span v-for="[key, value] in parameters" :key="key" :class="$style.param">
            {{ key }}={{ formatFactValue(value, 24) }}
          </span>
        </div>
      </div>

      <div v-if="factsLoading || facts.length" :class="$style.facts">
        <p :class="$style.factsTitle">最近变化</p>
        <template v-if="factsLoading">
          <USkeleton :class="$style.factSkeleton" />
        </template>
        <p v-for="fact in facts" v-else :key="fact.id" :class="$style.fact">
          <span :class="$style.factProp" :title="fact.propertyName">{{ factPropertyLabel(fact.propertyName) }}</span>
          <span :class="$style.arrow">→</span>
          <span :class="$style.factValue" :title="factValueText(fact)">{{ factValueText(fact) }}</span>
          <RelativeTime :value="fact.recordedAt" :class="$style.factTime" />
        </p>
      </div>
    </section>

    <section :class="$style.act" aria-labelledby="story-verdict">
      <p :class="$style.head">
        <span :class="$style.step">判定</span>
        <span id="story-verdict" :class="$style.actTitle">哨兵为什么认为要动作</span>
      </p>
      <template v-if="sentinel">
        <p :class="$style.lead">
          <span :class="$style.sentinelState" :data-state="sentinelState(sentinel)">
            {{ SENTINEL_STATE_LABEL[sentinelState(sentinel)] }}
          </span>
          <b>{{ sentinelLabel }}</b> {{ bindingSentence }}
        </p>
        <div :class="$style.condition">
          <span :class="$style.conditionLabel">命中条件</span>
          <code :class="$style.conditionText">{{ conditionSentence }}</code>
        </div>
        <p v-if="firing" :class="$style.lead">
          本次评估命中 <b>{{ firing.matchCount }}</b> 组<template v-if="matched.entered.length">，新进入 {{ matched.entered.length }} 组</template><template v-if="firing.durationMs != null">，评估用时 {{ firing.durationMs }}ms</template>，因此把该动作提交给你裁决。
        </p>
      </template>
      <p v-else :class="$style.lead">
        {{ log.triggerSource === 'manual'
          ? '人工发起，不经过哨兵条件判定，由你直接评估是否执行。'
          : '未找到触发它的哨兵定义（可能已在后续版本中调整），请结合参数与目标评估。' }}
      </p>
    </section>

    <section :class="$style.act" aria-labelledby="story-effect">
      <p :class="$style.head">
        <span :class="$style.step">后果</span>
        <span id="story-effect" :class="$style.actTitle">批准会发生什么</span>
      </p>
      <ul :class="$style.effects">
        <li v-for="(item, index) in effects" :key="`${item.type}-${index}`" :class="$style.effect">
          <i class="icon icon-arrow-right" :class="$style.effectIcon" aria-hidden="true"></i>
          <span>
            {{ item.sentence }}
            <span v-if="item.detail" :class="$style.effectDetail">{{ item.detail }}</span>
          </span>
        </li>
      </ul>
      <p :class="$style.note">批准后立即执行，执行结果与本次决策都写入事实流；拒绝只记录决策，不改动数据。</p>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
