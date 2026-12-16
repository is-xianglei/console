<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatDuration, formatMoney, formatNumber, formatWhen, traceDuration } from '../../model'
import type { Trace } from '../../types'
import styles from './index.module.css'
import detailStyles from '../../detail.module.css'

defineOptions({ name: 'GovernanceTraceDetail' })

const props = defineProps<{ record: Trace }>()
const issuesOnly = ref(false)
const currentSpan = ref(0)
const duration = computed(() => traceDuration(props.record))
const issueCount = computed(() => props.record.spans.filter((span) => span.status !== 'success').length)
const spans = computed(() => props.record.spans.map((span, index) => ({ span, index }))
  .filter(({ span }) => !issuesOnly.value || span.status !== 'success'))
const active = computed(() => spans.value.find(({ index }) => index === currentSpan.value) ?? spans.value[0])
const spanStatus = { success: '成功', retry: '重试', failed: '失败' }
const spanType = { agent: 'Agent', model: '模型', skill: 'Skill', mcp: 'MCP', guard: '护栏' }

function placement(start: number, length: number) {
  const end = duration.value || 1
  return { '--span-start': `${start / end * 100}%`, '--span-width': `${length / end * 100}%` }
}
</script>

<template>
  <dl :class="detailStyles.facts">
    <div><dt>调用来源</dt><dd>{{ record.source }}</dd></div>
    <div><dt>开始时间</dt><dd>{{ formatWhen(record.at) }}</dd></div>
    <div><dt>总耗时</dt><dd>{{ formatDuration(duration) }}</dd></div>
    <div><dt>Tokens</dt><dd>{{ formatNumber(record.tokens) }}</dd></div>
    <div><dt>调用成本</dt><dd>{{ formatMoney(record.cost) }}</dd></div>
  </dl>

  <section :class="detailStyles.section">
    <div :class="detailStyles.sectionHeader">
      <div><h3>Span 调用链</h3><p>{{ record.spans.length }} 个节点 · {{ issueCount }} 个异常</p></div>
      <UCheckbox v-if="issueCount" v-model="issuesOnly" label="只看异常" />
    </div>
    <div v-if="spans.length" :class="styles.waterfall">
      <div :class="styles.scale" aria-hidden="true"><span>0 ms</span><span>{{ formatDuration(duration) }}</span></div>
      <button v-for="{ span, index } in spans" :key="index" type="button" :class="styles.spanRow" :aria-pressed="active?.index === index" @click="currentSpan = index">
        <span :class="styles.spanLabel"><strong>{{ span.name }}</strong><small>{{ spanType[span.kind] }} · {{ spanStatus[span.status] }}</small></span>
        <span :class="styles.spanTrack" aria-hidden="true"><span :class="[styles.spanBar, styles[span.status]]" :style="placement(span.start, span.duration)"></span></span>
        <span :class="styles.spanDuration">{{ formatDuration(span.duration) }}</span>
      </button>
    </div>
    <div v-if="active" :class="detailStyles.result" role="status">
      <div :class="detailStyles.sectionHeader"><div><h3>{{ active.span.name }}</h3><p>相对起点 {{ formatDuration(active.span.start) }} · 历时 {{ formatDuration(active.span.duration) }}</p></div></div>
      <p>{{ active.span.note }}</p>
    </div>
    <p v-else :class="detailStyles.muted">没有可显示的调用节点。</p>
  </section>
</template>
