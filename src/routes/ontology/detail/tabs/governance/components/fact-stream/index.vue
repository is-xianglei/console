<script setup lang="ts">
import { computed } from 'vue'
import type { RecentFact } from '@/interfaces/ontology/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import {
  FACT_KINDS,
  factKindLabel,
  factMarkers,
  formatDecisionValue,
  formatFactSource,
  formatFactValue,
  rawFactValue,
  type FactSourceNames,
} from '../../format'

defineOptions({ name: 'GovernanceFactStream' })

const props = defineProps<{
  facts: RecentFact[]
  kind: string
  loading: boolean
  error: string | null
  sourceNames: FactSourceNames
  /** 内部键（decision:… / link:…）翻成可读名字。 */
  propertyLabel: (name: string) => string
}>()

const emit = defineEmits<{
  changeKind: [kind: string]
  retry: []
}>()

const filters = computed(() => [{ kind: '', label: '全部' }, ...FACT_KINDS])

function source(fact: RecentFact): string {
  return formatFactSource(fact.source, props.sourceNames)
}

/** 决策事实把「批准/拒绝 + 原因」读成一句话，原始值留在悬停提示里。 */
function decision(fact: RecentFact) {
  return fact.kind === 'decision' ? formatDecisionValue(fact.value) : null
}

/** 链接事实的值是 { link_id, target_object_id }，只显示对端；缺席事实只关心空/非空。 */
function displayValue(fact: RecentFact): string {
  if (fact.present === false) return '(已删除)'
  const value = fact.value
  if (fact.kind === 'link' && value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return String(record.target_object_id ?? record.link_id ?? '')
  }
  if (fact.kind === 'absence' && value && typeof value === 'object') {
    const empty = (value as Record<string, unknown>).empty
    return typeof empty === 'boolean' ? (empty ? '无匹配' : '有匹配') : formatFactValue(value)
  }
  return formatFactValue(value)
}

const isEmpty = computed(() => !props.loading && !props.error && props.facts.length === 0)
</script>

<template>
  <section :class="$style.group" aria-labelledby="governance-facts-title">
    <div :class="$style.groupHeader">
      <h2 id="governance-facts-title" :class="$style.groupTitle">事实流</h2>
      <div :class="$style.filters" role="group" aria-label="按事实类型筛选">
        <UButton
          v-for="item in filters"
          :key="item.kind || 'all'"
          :label="item.label"
          :color="kind === item.kind ? 'primary' : 'neutral'"
          :variant="kind === item.kind ? 'soft' : 'ghost'"
          size="xs"
          @click="emit('changeKind', item.kind)"
        />
      </div>
    </div>

    <UCard variant="outline" :class="$style.card" :ui="{ root: 'flex flex-col', body: 'py-0 sm:py-0 flex flex-1 flex-col' }">
      <div v-if="loading" :class="$style.state" aria-busy="true">
        <USkeleton v-for="index in 4" :key="index" :class="$style.skeleton" />
      </div>

      <div v-else-if="error" :class="$style.state">
        <UEmpty variant="naked" size="sm" icon="i-lucide-cloud-off" title="事实流加载失败" :description="error">
          <template #actions>
            <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="emit('retry')" />
          </template>
        </UEmpty>
      </div>

      <p v-else-if="isEmpty" :class="$style.empty">
        暂无{{ kind ? `「${factKindLabel(kind)}」类` : '' }}事实。
      </p>

      <ul v-else :class="$style.list">
        <li v-for="fact in facts" :key="fact.id" :class="$style.row">
          <span :class="$style.kind" :data-kind="fact.kind">{{ factKindLabel(fact.kind) }}</span>
          <span :class="$style.subject" :title="fact.subject_label">{{ fact.subject_label }}</span>
          <span :class="$style.property" :title="fact.property_name">{{ propertyLabel(fact.property_name) }}</span>
          <span :class="$style.equals">=</span>

          <template v-if="decision(fact)">
            <span :class="$style.value" :title="rawFactValue(fact.value)">
              <UBadge
                :label="decision(fact)!.decision === 'approved' ? '批准' : '拒绝'"
                :color="decision(fact)!.decision === 'approved' ? 'success' : 'error'"
                variant="subtle"
                size="sm"
              />
              <span v-if="decision(fact)!.reason" :class="$style.reason">{{ decision(fact)!.reason }}</span>
            </span>
          </template>
          <span v-else :class="[$style.value, $style.mono]" :title="rawFactValue(fact.value)">
            {{ displayValue(fact) }}
          </span>

          <span
            v-for="marker in factMarkers(fact)"
            :key="marker.key"
            :class="$style.marker"
            :data-marker="marker.key"
            :title="marker.tip"
          >{{ marker.label }}</span>
          <span :class="$style.source" :title="fact.source">{{ source(fact) }}</span>
          <time :class="$style.time" :datetime="fact.recorded_at">{{ formatDateTime(fact.recorded_at) }}</time>
        </li>
      </ul>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
