<script setup lang="ts">
import { computed } from 'vue'
import type { TrialActionSample, TrialRunResult, TrialSentinelResult } from '@/interfaces/ontology/model'
import {
  EFFECT_LABEL,
  TRIAL_PLAN_LIMITS,
  activationLabel,
  displayTrialId,
  edgeLabel,
  effectCommitBadge,
  effectDescription,
  effectDetail,
  redactTrialText,
  safeJson,
  sampleContext,
  sampleTarget,
  trialPlanSummary,
  type EffectDetail,
} from '../versions-modal/trial-plan'

/**
 * 试跑动作计划审查：安全结论 + 四项摘要 + 按哨兵折叠的动作样本与效果明细。
 * 展示上限、默认展开与效果明细的分类型展示照参考 TrialActionPlanReview。
 */
defineOptions({ name: 'OntologyTrialPlanReview' })

const props = defineProps<{ result: TrialRunResult }>()

interface EffectItem {
  label: string
  icon: string
  badge: { label: string; tone: 'success' | 'error' }
  committed: boolean
  description: string | null
  detail: EffectDetail
}

interface SampleItem {
  sample: TrialActionSample
  name: string
  target: string
  invalid: boolean
  effectCount: number
  effects: EffectItem[]
  /** 超出展示上限、被折叠的效果数 */
  hiddenEffects: number
}

interface SentinelItem {
  label: string
  value: string
  sentinel: TrialSentinelResult
  planned: number
  /** 哨兵自身的校验错误数（样本的校验失败标在样本上） */
  errors: number
  samples: SampleItem[]
  /** 超出展示上限、被折叠的样本数 */
  hiddenSamples: number
}

function sampleItem(sample: TrialActionSample, index: number): SampleItem {
  const effects = Array.isArray(sample.effects) ? sample.effects : []
  return {
    sample,
    name: redactTrialText(sample.action_name || sample.action_id || `动作 ${index + 1}`),
    target: displayTrialId(sampleTarget(sample)),
    invalid: (sample.validation_errors?.length ?? 0) > 0 || Boolean(sample.error_message),
    effectCount: effects.length,
    effects: effects.slice(0, TRIAL_PLAN_LIMITS.effectsPerSample).map((effect) => {
      const badge = effectCommitBadge(effect)
      return {
        label: EFFECT_LABEL[effect.type] ?? redactTrialText(effect.type || '未命名效果'),
        icon: effectIcon(effect.type),
        badge,
        // 类型上 committed 恒为 false；响应真标成已提交属于异常，按徽标结论整块标红
        committed: badge.tone === 'error',
        description: effectDescription(effect),
        detail: effectDetail(effect),
      }
    }),
    hiddenEffects: Math.max(0, effects.length - TRIAL_PLAN_LIMITS.effectsPerSample),
  }
}

const summary = computed(() => trialPlanSummary(props.result))

const allSentinels = computed(() => props.result.sentinels ?? [])
const hiddenSentinels = computed(() => Math.max(0, allSentinels.value.length - TRIAL_PLAN_LIMITS.sentinels))

const sentinels = computed<SentinelItem[]>(() => allSentinels.value.slice(0, TRIAL_PLAN_LIMITS.sentinels).map((sentinel, index) => {
  const samples = Array.isArray(sentinel.planned_action_samples) ? sentinel.planned_action_samples : []
  return {
    label: redactTrialText(sentinel.name || sentinel.id || `哨兵 ${index + 1}`),
    value: sentinel.id || `sentinel-${index}`,
    sentinel: { ...sentinel, errors: Array.isArray(sentinel.errors) ? sentinel.errors : [] },
    planned: Number.isFinite(sentinel.planned_actions) && sentinel.planned_actions > 0 ? sentinel.planned_actions : samples.length,
    errors: Array.isArray(sentinel.errors) ? sentinel.errors.length : 0,
    samples: samples.slice(0, TRIAL_PLAN_LIMITS.samplesPerSentinel).map(sampleItem),
    hiddenSamples: Math.max(0, samples.length - TRIAL_PLAN_LIMITS.samplesPerSentinel),
  }
}))

// 第一个哨兵和有校验错误的哨兵默认展开
const expanded = computed(() => sentinels.value.filter((item, index) => index === 0 || item.errors > 0).map((item) => item.value))

const counters = computed(() => [
  { key: 'sentinels', label: '哨兵', value: summary.value.sentinels },
  { key: 'planned', label: '计划动作', value: summary.value.plannedActions },
  { key: 'samples', label: '可审查样本', value: summary.value.samples },
  { key: 'errors', label: '校验错误', value: summary.value.validationErrors },
])

/** 效果类型图标（照参考 effectIcon）。 */
function effectIcon(type: string | undefined): string {
  if (type === 'notification') return 'i-lucide-bell'
  if (type === 'webhook') return 'i-lucide-webhook'
  if (type === 'create_link' || type === 'delete_link') return 'i-lucide-link-2'
  return 'i-lucide-braces'
}

</script>

<template>
  <section :class="$style.review" aria-label="动作计划审查">
    <div :class="$style.conclusion" :data-tone="summary.unsafe ? 'error' : 'success'">
      <UIcon :name="summary.unsafe ? 'i-lucide-triangle-alert' : 'i-lucide-circle-slash-2'" :class="$style.conclusionIcon" />
      <div>
        <p :class="$style.conclusionTitle">{{ summary.unsafe ? '试跑响应存在副作用异常' : '仅预览 · 无副作用' }}</p>
        <p :class="$style.conclusionText">
          {{ summary.unsafe
            ? summary.unsafeReason
            : '只生成可审查的动作计划；不会调用 Webhook、不会投递通知，也不会写入对象、属性或关系。' }}
        </p>
      </div>
    </div>

    <div :class="$style.counters">
      <div v-for="item in counters" :key="item.key" :class="$style.counter">
        <b>{{ item.value }}</b>
        <span>{{ item.label }}</span>
      </div>
    </div>

    <div :class="$style.meta">
      <span :class="$style.metaItem">
        <UIcon name="i-lucide-circle-check" :class="$style.metaOk" aria-hidden="true" />外部动作执行数：{{ result.actions_executed ?? 0 }}
      </span>
      <span :class="$style.metaItem">
        <UIcon name="i-lucide-external-link" aria-hidden="true" />副作用策略：{{ summary.sideEffectLabel }}
      </span>
    </div>

    <UAccordion
      v-if="sentinels.length"
      :items="sentinels"
      type="multiple"
      :default-value="expanded"
      :unmount-on-hide="false"
      :ui="{ item: 'border-0 border-b border-(--border-subtle)', label: 'min-w-0 flex-1' }"
    >
      <template #leading="{ item }">
        <UIcon name="i-lucide-shield-check" :class="[$style.sentinelIcon, item.errors ? $style.sentinelIconError : null]" />
      </template>
      <!-- 折叠行：哨兵名 + 激活状态，右侧命中 / 计划 / 错误（照参考） -->
      <template #default="{ item }">
        <span :class="$style.sentinelLabel">
          <span :class="$style.sentinelName">{{ item.label }}</span>
          <UBadge :label="activationLabel(item.sentinel.activation)" color="neutral" variant="soft" size="sm" />
        </span>
      </template>
      <template #trailing="{ item, ui }">
        <span :class="$style.trailing">
          <UBadge :label="`命中 ${item.sentinel.matched}`" color="info" variant="subtle" size="sm" />
          <UBadge :label="`计划 ${item.planned}`" color="warning" variant="subtle" size="sm" />
          <UBadge v-if="item.errors" :label="`错误 ${item.errors}`" color="error" variant="subtle" size="sm" />
        </span>
        <UIcon name="i-lucide-chevron-down" :class="ui.trailingIcon({ class: 'ms-0 size-4' })" />
      </template>
      <template #body="{ item }">
        <div :class="$style.sentinelBody">
          <p v-if="item.sentinel.candidate_cap_reached" :class="$style.warn" role="status">
            <UIcon name="i-lucide-triangle-alert" :class="$style.warnIcon" aria-hidden="true" />候选对象达到扫描上限；当前命中与动作计划可能只是部分结果。
          </p>
          <div v-if="item.sentinel.errors.length" :class="$style.errorBox" role="alert">
            <p>哨兵校验错误</p>
            <p v-for="(error, index) in item.sentinel.errors" :key="index">• {{ redactTrialText(error) }}</p>
          </div>

          <template v-if="item.samples.length">
            <!-- 样本默认收起，摘要行看动作、触发边、目标和是否校验失败 -->
            <details
              v-for="(row, index) in item.samples"
              :key="`${row.sample.action_id}-${index}`"
              :class="[$style.sample, row.invalid ? $style.sampleInvalid : null]"
            >
              <summary :class="$style.sampleHead">
                <UIcon name="i-lucide-chevron-right" :class="$style.sampleChevron" />
                <span :class="$style.sampleName">{{ row.name }}</span>
                <span :class="$style.sampleMeta">{{ edgeLabel(row.sample.edge) }}</span>
                <span :class="$style.sampleMeta">目标：{{ row.target }}</span>
                <span v-if="row.invalid" :class="$style.invalid">校验失败</span>
              </summary>

              <div :class="$style.sampleBody">
                <div :class="$style.context">
                  <div :class="$style.contextBlock">
                    <p :class="$style.contextLabel">目标与匹配上下文</p>
                    <pre :class="$style.json">{{ safeJson(sampleContext(row.sample)) }}</pre>
                  </div>
                  <div :class="$style.contextBlock">
                    <p :class="$style.contextLabel">动作参数（已脱敏）</p>
                    <pre :class="$style.json">{{ safeJson(row.sample.parameters ?? {}) }}</pre>
                  </div>
                </div>

                <div v-if="row.invalid" :class="$style.errorBox" role="alert">
                  <p>动作校验未通过</p>
                  <p v-for="(error, errorIndex) in row.sample.validation_errors ?? []" :key="errorIndex">• {{ redactTrialText(error) }}</p>
                  <p v-if="row.sample.error_message">• {{ redactTrialText(row.sample.error_message) }}</p>
                </div>

                <p :class="$style.contextLabel">计划效果 {{ row.effectCount }} 项</p>
                <div v-if="row.effects.length" :class="$style.effects">
                  <div
                    v-for="(effect, effectIndex) in row.effects"
                    :key="effectIndex"
                    :class="$style.effect"
                    :data-committed="effect.committed || undefined"
                  >
                    <div :class="$style.effectHead">
                      <p :class="$style.effectType">
                        <UIcon :name="effect.icon" :class="$style.effectIcon" aria-hidden="true" />{{ effect.label }}
                      </p>
                      <UBadge :label="effect.badge.label" :color="effect.badge.tone" variant="subtle" size="xs" />
                    </div>
                    <p v-if="effect.description" :class="$style.effectDesc">{{ effect.description }}</p>
                    <div v-if="effect.detail.kind === 'lines'" :class="$style.effectLines">
                      <p v-for="line in effect.detail.lines" :key="line">{{ line }}</p>
                      <p :class="$style.effectSafe">{{ effect.detail.safe }}</p>
                    </div>
                    <div v-else-if="effect.detail.kind === 'property'" :class="$style.context">
                      <div :class="$style.contextBlock">
                        <p :class="$style.contextLabel">原值</p>
                        <pre :class="$style.json">{{ effect.detail.oldValue }}</pre>
                      </div>
                      <div :class="$style.contextBlock">
                        <p :class="$style.contextLabel">计划值 · 属性 {{ effect.detail.property }}</p>
                        <pre :class="$style.json">{{ effect.detail.newValue }}</pre>
                      </div>
                    </div>
                    <template v-else-if="effect.detail.kind === 'object'">
                      <p :class="$style.effectDesc">{{ effect.detail.line }}</p>
                      <pre :class="$style.json">{{ effect.detail.json }}</pre>
                    </template>
                    <pre v-else :class="$style.json">{{ effect.detail.json }}</pre>
                  </div>
                  <p v-if="row.hiddenEffects" :class="$style.warn">
                    单个动作最多展示 {{ TRIAL_PLAN_LIMITS.effectsPerSample }} 项效果；另有 {{ row.hiddenEffects }} 项已折叠。
                  </p>
                </div>
                <p v-else :class="$style.none">此动作未返回效果明细。</p>
              </div>
            </details>
          </template>
          <p v-else-if="item.planned === 0" :class="$style.none">此哨兵未生成动作执行计划。</p>
          <p v-else :class="$style.warn">该试跑只报告了 {{ item.planned }} 个计划动作，未包含可逐项审查的样本。</p>

          <p v-if="item.hiddenSamples || item.sentinel.planned_actions_truncated" :class="$style.warn">
            每个哨兵最多展示 {{ TRIAL_PLAN_LIMITS.samplesPerSentinel }} 个动作样本。<template v-if="item.hiddenSamples">本页另有 {{ item.hiddenSamples }} 个样本已折叠。</template><template v-if="item.sentinel.planned_actions_truncated">服务端也已对样本取样，计划总数请以上方统计为准。</template>
          </p>
        </div>
      </template>
    </UAccordion>
    <p v-else :class="$style.none">本次没有生成哨兵动作计划。</p>
    <p v-if="hiddenSentinels" :class="$style.warn">
      本页最多展示 {{ TRIAL_PLAN_LIMITS.sentinels }} 个哨兵；另有 {{ hiddenSentinels }} 个已折叠。
    </p>
  </section>
</template>

<style module src="./index.module.css"></style>
