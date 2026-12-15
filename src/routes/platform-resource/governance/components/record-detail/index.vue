<script setup lang="ts">
import { computed } from 'vue'
import { governanceLocation } from '@/constants/governance'
import { allScopes, recordStatus } from '../../catalog'
import { formatNumber, formatWhen, type RiskAction } from '../../model'
import { decisionLabels, operationLabels, type EditableRecord, type EvaluationRun, type GovernanceRecord, type Policy } from '../../types'
import EvaluationDetail from '../evaluation-detail/index.vue'
import QuotaDetail from '../quota-detail/index.vue'
import RiskDetail from '../risk-detail/index.vue'
import TraceDetail from '../trace-detail/index.vue'
import styles from '../../detail.module.css'

defineOptions({ name: 'GovernanceRecordDetail' })

const props = defineProps<{ record: GovernanceRecord; error: string }>()
const emit = defineEmits<{
  close: []
  edit: [record: EditableRecord]
  duplicate: [record: Policy]
  simulate: [record: Policy]
  toggle: [record: Policy]
  compare: [run: EvaluationRun]
  respond: [action: RiskAction, note: string]
}>()
const status = computed(() => recordStatus(props.record))
const history = computed(() => 'history' in props.record ? props.record.history : [])
</script>

<template>
  <USlideover
    :open="true"
    :title="record.name"
    :description="record.id"
    :ui="{ content: styles.detailPanel, body: styles.detailBody, footer: styles.detailFooter }"
    @update:open="!$event && emit('close')"
  >
    <template #body>
      <div :class="styles.intro">
        <UBadge :color="status.color" :label="status.label" variant="subtle" />
        <p v-if="record.description">{{ record.description }}</p>
      </div>
      <UAlert v-if="error && record.kind !== 'risks'" :title="error" icon="i-lucide-circle-alert" color="error" variant="soft" />
      <dl v-if="record.kind === 'policies'" :class="styles.facts">
        <div><dt>负责人</dt><dd>{{ record.owner }}</dd></div>
        <div><dt>适用范围</dt><dd>{{ allScopes[record.scope] }}</dd></div>
        <div><dt>匹配操作</dt><dd>{{ operationLabels[record.operation] }}</dd></div>
        <div><dt>处置方式</dt><dd>{{ decisionLabels[record.decision] }}</dd></div>
        <div><dt>优先级</dt><dd>{{ record.priority }}</dd></div>
        <div><dt>示例命中</dt><dd>{{ formatNumber(record.matches) }} 次</dd></div>
        <div><dt>发布版本</dt><dd>{{ record.version ? `v${record.version}` : '尚未启用' }}</dd></div>
      </dl>
      <EvaluationDetail v-else-if="record.kind === 'evaluations'" :record="record" @compare="emit('compare', $event)" />
      <RiskDetail v-else-if="record.kind === 'risks'" :record="record" :error="error" @respond="(action, note) => emit('respond', action, note)" />
      <TraceDetail v-else-if="record.kind === 'traces'" :record="record" />
      <QuotaDetail v-else-if="record.kind === 'quotas'" :record="record" />
      <template v-else>
        <dl :class="styles.facts">
          <div><dt>操作者</dt><dd>{{ record.actor }}</dd></div>
          <div><dt>事件来源</dt><dd>{{ record.source }}</dd></div>
          <div><dt>关联资源</dt><dd>{{ record.object }}</dd></div>
          <div><dt>发生时间</dt><dd>{{ formatWhen(record.at) }}</dd></div>
        </dl>
        <section :class="styles.section" aria-label="审计字段差异">
          <div :class="styles.sectionHeader"><h3>字段变更</h3><span :class="styles.muted">{{ record.changes.length }} 项</span></div>
          <div v-for="(change, index) in record.changes" :key="index" :class="styles.diff">
            <h4>{{ change.field }}</h4>
            <div :class="styles.diffGrid">
              <div :class="styles.before"><span>变更前</span><strong>{{ change.before }}</strong></div>
              <div :class="styles.after"><span>变更后</span><strong>{{ change.after }}</strong></div>
            </div>
          </div>
          <UButton v-if="record.related" :to="governanceLocation(record.related.resource, record.related.id)" label="查看关联资源" icon="i-lucide-arrow-up-right" color="neutral" variant="outline" />
        </section>
      </template>

      <section v-if="history.length || record.kind === 'policies' || record.kind === 'quotas'" :class="styles.section">
        <div :class="styles.sectionHeader"><h3>{{ record.kind === 'risks' ? '事件时间线' : '变更记录' }}</h3></div>
        <ol v-if="history.length" :class="styles.timeline">
          <li v-for="(change, index) in history" :key="index"><strong>{{ change.action }}</strong><time :datetime="change.at">{{ formatWhen(change.at) }}</time><p>{{ change.note }}</p></li>
        </ol>
        <p v-else :class="styles.muted">暂无本地变更。</p>
      </section>
    </template>

    <template v-if="record.kind === 'policies' || record.kind === 'evaluations' || record.kind === 'quotas'" #footer>
      <template v-if="record.kind === 'policies'">
        <UButton label="模拟策略" icon="i-lucide-flask-conical" variant="outline" color="neutral" @click="emit('simulate', record)" />
        <UButton v-if="record.status === 'active'" label="复制为草稿" icon="i-lucide-copy" variant="outline" color="neutral" @click="emit('duplicate', record)" />
        <UButton v-else label="编辑配置" icon="i-lucide-pencil" variant="outline" color="neutral" @click="emit('edit', record)" />
        <UButton :label="record.status === 'active' ? '停用策略' : record.status === 'paused' ? '恢复策略' : '启用策略'" :icon="record.status === 'active' ? 'i-lucide-pause' : 'i-lucide-check'" :color="record.status === 'active' ? 'neutral' : 'primary'" :variant="record.status === 'active' ? 'outline' : 'solid'" @click="emit('toggle', record)" />
      </template>
      <UButton v-else-if="record.kind === 'evaluations' || record.kind === 'quotas'" :label="record.kind === 'quotas' ? '编辑配额' : '编辑评测集'" icon="i-lucide-pencil" @click="emit('edit', record)" />
    </template>
  </USlideover>
</template>
