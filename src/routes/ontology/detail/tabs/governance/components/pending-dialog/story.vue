<script setup lang="ts">
import { computed } from 'vue'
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
const sentinelTriggered = computed(() => Boolean(props.firing) || props.log.trigger_source?.startsWith('sentinel:') === true)
const matched = computed(() => (props.firing ? firingMatchedInstanceIds(props.firing) : { entered: [], others: [] }))
const sentinelLabel = computed(() => (props.sentinel?.display_name || props.sentinel?.name || '').trim())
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
  if (value && typeof value === 'object' && 'target_object_id' in (value as Record<string, unknown>)) {
    return `关联 ${String((value as Record<string, unknown>).target_object_id)}`
  }
  return formatFactValue(value, 30)
}

/** 判定幕的哨兵徽标（照参考）：影子注明只记录不执行。 */
const SENTINEL_BADGE = {
  online: { label: '在线', icon: 'i-lucide-bolt', color: 'success' },
  muted: { label: '影子（只记录不执行）', icon: 'i-lucide-eye', color: 'warning' },
  disabled: { label: '停用', icon: 'i-lucide-circle-off', color: 'neutral' },
} as const


</script>

<template>
  <div :class="$style.story">
    <section :class="$style.act" aria-labelledby="story-cause">
      <p :class="$style.head">
        <span :class="$style.step">第一幕 · 起因</span>
        <span id="story-cause" :class="$style.actTitle">起因 · 哪个数据变了</span>
      </p>
      <p :class="$style.lead">
        <template v-if="sentinelTriggered && firing">
          {{ formatDateTime(firing.created_at) }}，哨兵「{{ firing.sentinel_name }}」侦测到数据变化：
          本批扫描命中 <b>{{ firing.match_count }}</b> 个实例<template v-if="matched.entered.length">，其中 <b>{{ matched.entered.length }}</b> 个新进入命中集合</template><template v-if="matched.others.length">（另有 {{ matched.others.length }} 个持续命中）</template>。
        </template>
        <template v-else-if="log.trigger_source === 'manual'">
          由 {{ log.actor_id || '用户' }} 在 {{ formatDateTime(log.executed_at) }} 手动发起。
        </template>
        <template v-else-if="sentinelTriggered">
          由哨兵在 {{ formatDateTime(log.executed_at) }} 侦测到数据变化后发起。
        </template>
        <template v-else>
          由系统在 {{ formatDateTime(log.executed_at) }} 发起。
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

      <!-- 取最近 5 条事实，只显示前 3 条（照参考 PendingStoryChapters） -->
      <div v-if="factsLoading || facts.length" :class="$style.facts">
        <p :class="$style.factsTitle">最近变化</p>
        <template v-if="factsLoading">
          <USkeleton :class="$style.factSkeleton" />
        </template>
        <p v-for="fact in facts.slice(0, 3)" v-else :key="fact.id" :class="$style.fact">
          <span :class="$style.factProp" :title="fact.property_name">{{ factPropertyLabel(fact.property_name) }}</span>
          <span :class="$style.arrow">→</span>
          <span :class="$style.factValue" :title="factValueText(fact)">{{ factValueText(fact) }}</span>
          <time :class="$style.factTime" :datetime="fact.recorded_at">{{ formatDateTime(fact.recorded_at) }}</time>
        </p>
      </div>
    </section>

    <section :class="$style.act" aria-labelledby="story-verdict">
      <p :class="$style.head">
        <span :class="$style.step">第二幕 · 判定</span>
        <span id="story-verdict" :class="$style.actTitle">判定 · 哨兵为什么认为要动作</span>
      </p>
      <template v-if="sentinel">
        <p :class="$style.lead">
          <UBadge
            v-bind="SENTINEL_BADGE[sentinelState(sentinel)]"
            variant="subtle"
            size="sm"
            :class="$style.sentinelState"
          />
          <b>{{ sentinelLabel }}</b> {{ bindingSentence }}
        </p>
        <div :class="$style.condition">
          <span :class="$style.conditionLabel">命中条件</span>
          <code :class="$style.conditionText">{{ conditionSentence }}</code>
        </div>
        <p v-if="firing" :class="$style.lead">
          本次评估：命中 <b>{{ firing.match_count }}</b> 组<template v-if="matched.entered.length">，新进入 {{ matched.entered.length }} 组</template><template v-if="firing.duration_ms != null">，评估用时 {{ firing.duration_ms }}ms</template>，因此把该动作提交给你裁决。
        </p>
      </template>
      <p v-else :class="$style.lead">
        {{ log.trigger_source === 'manual'
          ? '人工发起，不经过哨兵条件判定，由你直接评估是否执行。'
          : '未找到触发它的哨兵定义（可能已在后续版本中调整），请结合参数与目标评估。' }}
      </p>
    </section>

    <section :class="$style.act" aria-labelledby="story-effect">
      <p :class="$style.head">
        <span :class="$style.step">第三幕 · 后果</span>
        <span id="story-effect" :class="$style.actTitle">后果 · 批准会发生什么</span>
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
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
