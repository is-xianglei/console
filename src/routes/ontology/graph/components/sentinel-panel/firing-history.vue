<script setup lang="ts">
import type { OntologyAction } from '@/interfaces/ontology/model'
import {
  actionResultText,
  firingKeyPreview,
  firingNoChangeExplanation,
  formatFiringTime,
  sentinelFiringStatusLabel,
  type SentinelFiringView,
} from '../../sentinel-firings'

defineOptions({ name: 'OntologySentinelFiringHistory' })

const props = defineProps<{ firings: SentinelFiringView[]; actions: OntologyAction[]; manualRunFiringIds: ReadonlySet<string> }>()

function statusColor(status: string) {
  if (status === 'fired') return 'success' as const
  if (status === 'error') return 'error' as const
  return 'neutral' as const
}

function actionName(actionId: string) {
  const action = props.actions.find((item) => item.id === actionId)
  return action ? action.display_name || action.name : actionId
}
</script>

<template>
  <p v-if="firings.length === 0" :class="$style.empty">还没有触发记录</p>
  <div v-for="firing in firings" :key="firing.id" :class="$style.card">
    <div :class="$style.cardHead">
      <span :class="$style.cardTitle">
        <span :class="$style.cardName">{{ firing.sentinelName }}</span>
      </span>
      <span :class="$style.cardActions">
        <UBadge v-if="manualRunFiringIds.has(firing.id)" label="本次手动触发" color="info" variant="subtle" size="sm" />
        <UBadge :label="sentinelFiringStatusLabel(firing.status)" :color="statusColor(firing.status)" variant="subtle" size="sm" />
      </span>
    </div>
    <div :class="$style.meta">
      <span :class="$style.metaLine">
        <span>来源：{{ firing.triggerSource }} · 命中 {{ firing.matchCount }} · 动作 {{ firing.actionResults.length }} · {{ firing.durationMs }}ms</span>
        <time v-if="firing.createdAt" :datetime="firing.createdAt" :title="firing.createdAt" :class="$style.time">{{ formatFiringTime(firing.createdAt) }}</time>
      </span>
    </div>
    <div :class="$style.badges">
      <UBadge :label="`新进入 ${firing.entered.length}`" color="success" variant="outline" size="sm" />
      <UBadge :label="`已离开 ${firing.left.length}`" color="warning" variant="outline" size="sm" />
      <UBadge v-if="firing.entered.length === 0 && firing.left.length === 0" label="边沿无变化" color="neutral" variant="outline" size="sm" />
    </div>
    <div :class="$style.meta">
      <span v-if="firing.entered.length > 0" :class="[$style.keys, $style.entered]" :title="firing.entered.join('、')">进入：{{ firingKeyPreview(firing.entered) }}</span>
      <span v-if="firing.left.length > 0" :class="[$style.keys, $style.left]" :title="firing.left.join('、')">离开：{{ firingKeyPreview(firing.left) }}</span>
      <span v-if="firingNoChangeExplanation(firing)">{{ firingNoChangeExplanation(firing) }}</span>
    </div>
    <div v-for="(result, index) in firing.actionResults" :key="index" :class="$style.actionResult">
      <div>{{ actionResultText(result, actionName(result.actionId)) }}</div>
      <div v-if="result.log?.error_message" :class="$style.errorText">{{ result.log.error_message }}</div>
      <div v-if="result.log?.validation_errors?.length" :class="$style.errorText">{{ result.log.validation_errors.join('；') }}</div>
    </div>
    <p v-if="firing.error" :class="$style.errorText">{{ firing.error }}</p>
  </div>
</template>

<style module src="./index.module.css"></style>
