<script setup lang="ts">
import { computed } from 'vue'
import type { ActionExecutionLog, AutonomyActionStat } from '@/interfaces/ontology/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { formatPercent, promoteGuide, readableTargetSummary, recommendationNote } from '../../format'
import {
  buildLevelSteps,
  LEVEL_LABEL,
  SENTINEL_STATE_LABEL,
  TIMELINE_LABEL,
  type AutonomyLevelKey,
  type OperationsRow,
  type OperationsSentinelView,
  type TimelineDot,
} from '../../story-model'

defineOptions({ name: 'GovernanceOperationsBoard' })

type BoardRow = OperationsRow<AutonomyActionStat, ActionExecutionLog>

const props = defineProps<{
  rows: BoardRow[]
  timelines: Record<string, TimelineDot[]>
  /** 当前发布的待审批总数（标题旁徽标） */
  pendingCount: number
  loading: boolean
  error: string | null
}>()

const emit = defineEmits<{
  openPending: [log: ActionExecutionLog]
  openVersions: []
  retry: []
}>()

// 列宽比例照参考 OperationsBoard 的 GRID_COLS：自治等级列要放晋升/降级按钮，待审批列要放发起时间
const GRID_COLUMNS = 'minmax(160px, 1.25fr) minmax(160px, 1.4fr) minmax(140px, 1.1fr) minmax(170px, 1.6fr) minmax(120px, 1fr) minmax(130px, 1.15fr)'

const columns = [
  { key: 'action', label: '动作' },
  { key: 'level', label: '自治等级' },
  { key: 'sentinels', label: '绑定哨兵' },
  { key: 'pending', label: '待审批' },
  { key: 'approval', label: '近期批准率' },
  { key: 'timeline', label: '近期执行履历' },
]

/** 待审批目标（照参考）：有实例时用「类型 · 标签」，都没有时显示实例 ID 前 10 位；没有实例时显示动作名。 */
function targetText(log: ActionExecutionLog): string {
  if (log.object_instance_id) return readableTargetSummary(log, `${log.object_instance_id.slice(0, 10)}…`)
  return log.action_name || log.action_id
}

const sentinelTone: Record<OperationsSentinelView['status'], 'success' | 'warning' | 'muted'> = {
  online: 'success',
  muted: 'warning',
  disabled: 'muted',
}

const rateTone = (rate: number | null, threshold: number): 'success' | 'warning' | 'error' | 'muted' => {
  if (rate === null) return 'muted'
  if (rate >= threshold) return 'success'
  return rate >= 0.5 ? 'warning' : 'error'
}

/** 履历点的颜色：成功/失败/拒绝用状态色，待审批与执行中用主色区分。 */
const dotTone: Record<TimelineDot['status'], string> = {
  success: 'var(--status-success)',
  failed: 'var(--status-error)',
  rejected: 'var(--status-warning)',
  pending: 'var(--ui-border-accented)',
  executing: 'var(--status-info)',
}

function dotTip(dot: TimelineDot): string {
  const at = dot.at ? new Date(dot.at).toLocaleString('zh-CN', { hour12: false }) : '时间未知'
  const parts = [`${TIMELINE_LABEL[dot.status]} · ${at}`]
  if (dot.durationMs != null) parts.push(`耗时 ${dot.durationMs}ms`)
  if (dot.reason) parts.push(`原因：${dot.reason}`)
  if (dot.error) parts.push(`错误：${dot.error}`)
  return parts.join('；')
}

/** 自治等级胶囊（照参考 LevelStepper）：当前级按等级着色，已到达的用主色，未到达的描边。 */
const LEVEL_ICON: Record<AutonomyLevelKey, string> = {
  L0: 'i-lucide-eye',
  L1: 'i-lucide-hand-metal',
  L2: 'i-lucide-bolt',
}

const LEVEL_COLOR: Record<AutonomyLevelKey, 'neutral' | 'info' | 'success'> = {
  L0: 'neutral',
  L1: 'info',
  L2: 'success',
}

function levelPill(step: { key: AutonomyLevelKey; reached: boolean; current: boolean }) {
  if (step.current) return { color: LEVEL_COLOR[step.key], variant: 'subtle' as const }
  if (step.reached) return { color: 'primary' as const, variant: 'soft' as const }
  return { color: 'neutral' as const, variant: 'outline' as const }
}

const isEmpty = computed(() => !props.loading && !props.error && props.rows.length === 0)

/** 每行的晋升入口与建议原因，模板里只读不算。 */
const viewRows = computed(() => props.rows.map((row) => ({
  ...row,
  promote: promoteGuide(row.stat),
  note: recommendationNote(row.stat),
})))

function rowTimeline(actionId: string): TimelineDot[] {
  return props.timelines[actionId] ?? []
}
</script>

<template>
  <section :class="$style.group" aria-labelledby="governance-board-title">
    <div :class="$style.groupHeader">
      <div :class="$style.groupTitleWrap">
        <h2 id="governance-board-title" :class="$style.groupTitle">治理工作台</h2>
        <UBadge v-if="pendingCount > 0" :label="`${pendingCount} 项待审批`" color="warning" variant="subtle" size="xs" />
      </div>
      <UButton label="在版本草稿中调整" color="neutral" variant="ghost" size="sm" icon="i-lucide-git-branch" @click="emit('openVersions')" />
    </div>

    <UCard variant="outline" :ui="{ body: 'py-0 sm:py-0' }">
      <div v-if="loading" :class="$style.state" aria-busy="true">
        <USkeleton v-for="index in 3" :key="index" :class="$style.skeleton" />
      </div>

      <div v-else-if="error" :class="$style.state">
        <UEmpty variant="naked" size="sm" icon="i-lucide-cloud-off" title="治理工作台加载失败" :description="error">
          <template #actions>
            <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="emit('retry')" />
          </template>
        </UEmpty>
      </div>

      <div v-else-if="isEmpty" :class="$style.state">
        <UEmpty variant="naked" size="sm" icon="i-lucide-rocket" title="还没有动作">
          <template #actions>
            <UButton label="去版本草稿创建动作" color="neutral" variant="outline" size="sm" @click="emit('openVersions')" />
          </template>
        </UEmpty>
      </div>

      <div v-else :class="$style.table" role="table" aria-label="动作治理一览">
        <div :class="$style.head" :style="{ gridTemplateColumns: GRID_COLUMNS }" role="row">
          <span v-for="column in columns" :key="column.key" role="columnheader">{{ column.label }}</span>
        </div>

        <div
          v-for="row in viewRows"
          :key="row.stat.action_id"
          :class="[$style.row, { [$style.rowPending]: row.pendings.length > 0 }]"
          :style="{ gridTemplateColumns: GRID_COLUMNS }"
          role="row"
        >
          <!-- 动作 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">动作</span>
            <div :class="$style.cellBody">
              <span :class="$style.actionName">
                <i class="icon icon-rocket" :class="$style.actionIcon" aria-hidden="true"></i>
                {{ row.stat.action_name }}
              </span>
              <span :class="[$style.meta, $style.metaWrap]">
                累计 批准 {{ row.stat.decisions.approved }} · 拒绝 {{ row.stat.decisions.rejected }} · 自动执行 {{ row.stat.auto_runs.total }}<span
                  v-if="row.stat.auto_runs.failed > 0"
                  :class="$style.failed"
                >（失败 {{ row.stat.auto_runs.failed }}）</span>
              </span>
            </div>
          </div>

          <!-- 自治等级：L0 / L1 / L2 胶囊 + 晋升/降级出口（都只打开历史版本弹窗） -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">自治等级</span>
            <div :class="$style.cellBody">
              <div :class="$style.levelRow">
                <span :class="$style.level" role="img" :aria-label="`当前自治等级 ${row.stat.level} ${LEVEL_LABEL[row.stat.level]}`">
                  <template v-for="(step, index) in buildLevelSteps(row.stat.level)" :key="step.key">
                    <span
                      v-if="index > 0"
                      :class="$style.levelLink"
                      :data-reached="step.reached || undefined"
                      aria-hidden="true"
                    ></span>
                    <UBadge
                      :label="step.key"
                      :icon="LEVEL_ICON[step.key]"
                      v-bind="levelPill(step)"
                      size="sm"
                      :class="[$style.levelPill, { [$style.levelCurrent]: step.current }]"
                      aria-hidden="true"
                    />
                  </template>
                </span>
                <span v-if="row.stat.level === 'L0'" :class="$style.muted">影子观察中</span>
              </div>

              <template v-if="row.stat.level === 'L1'">
                <UButton
                  label="去草稿提升自治等级"
                  :color="row.promote.enabled ? 'success' : 'neutral'"
                  :variant="row.promote.enabled ? 'solid' : 'outline'"
                  size="xs"
                  icon="i-lucide-circle-arrow-up"
                  :disabled="!row.promote.enabled"
                  :aria-describedby="`governance-promote-${row.stat.action_id}`"
                  :ui="{ base: 'self-start', label: 'whitespace-normal text-left' }"
                  @click="emit('openVersions')"
                />
                <span
                  :id="`governance-promote-${row.stat.action_id}`"
                  :class="[$style.hint, { [$style.hintReady]: row.promote.enabled }]"
                >{{ row.promote.hint }}</span>
              </template>
              <UButton
                v-else-if="row.stat.level === 'L2'"
                label="去草稿降低/调整自治等级"
                color="info"
                variant="outline"
                size="xs"
                icon="i-lucide-circle-arrow-down"
                :ui="{ base: 'self-start', label: 'whitespace-normal text-left' }"
                @click="emit('openVersions')"
              />

              <span
                v-if="row.note"
                :class="[$style.hint, { [$style.hintError]: row.note.tone === 'error' }]"
              >{{ row.note.text }}</span>
            </div>
          </div>

          <!-- 绑定哨兵 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">绑定哨兵</span>
            <div :class="$style.cellBody">
              <span v-if="!row.sentinelViews.length" :class="$style.muted">未绑定哨兵</span>
              <span v-for="sentinel in row.sentinelViews" :key="sentinel.id" :class="$style.sentinel">
                <span :class="$style.sentinelDot" :data-tone="sentinelTone[sentinel.status]" aria-hidden="true"></span>
                <span :class="$style.sentinelName" :title="sentinel.name">{{ sentinel.name }}</span>
                <span :class="$style.sentinelState" :data-tone="sentinelTone[sentinel.status]">{{ SENTINEL_STATE_LABEL[sentinel.status] }}</span>
                <span v-if="sentinel.recentHits" :class="$style.hits">命中 {{ sentinel.recentHits }}</span>
              </span>
            </div>
          </div>

          <!-- 待审批 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">待审批</span>
            <div :class="$style.cellBody">
              <span v-if="!row.pendings.length" :class="$style.muted">—</span>
              <UButton
                v-for="log in row.pendings"
                :key="log.id"
                icon="i-lucide-hand"
                color="warning"
                variant="soft"
                size="xs"
                :ui="{ base: 'w-full justify-start' }"
                :class="$style.pendingItem"
                :aria-label="`查看待审批详情：${log.action_name || log.action_id}`"
                @click="emit('openPending', log)"
              >
                <span :class="$style.pendingTarget" :title="targetText(log)">{{ targetText(log) }}</span>
                <span :class="$style.pendingTime">{{ formatDateTime(log.executed_at) }}</span>
                <span :class="$style.pendingMore" aria-hidden="true">查看详情</span>
              </UButton>
            </div>
          </div>

          <!-- 近期批准率：进度条上的竖线是晋升线 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">近期批准率</span>
            <div :class="$style.cellBody">
              <div :class="$style.rate">
                <div :class="$style.rateTrack">
                  <UProgress
                    :model-value="(row.stat.decisions.recent_approval_rate ?? 0) * 100"
                    :max="100"
                    size="sm"
                    :color="rateTone(row.stat.decisions.recent_approval_rate, row.stat.thresholds.promote_rate)"
                  />
                  <span
                    :class="$style.rateMark"
                    :style="{ left: `${row.stat.thresholds.promote_rate * 100}%` }"
                    :title="`晋升线 ${formatPercent(row.stat.thresholds.promote_rate)}`"
                  ></span>
                </div>
                <span :class="$style.rateText">{{ formatPercent(row.stat.decisions.recent_approval_rate) }}</span>
              </div>
              <span :class="$style.meta">（{{ row.stat.decisions.recent_count }}/{{ row.stat.thresholds.promote_min_decisions }} 次）</span>
            </div>
          </div>

          <!-- 近期执行履历 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">近期执行履历</span>
            <div :class="$style.cellBody">
              <div v-if="rowTimeline(row.stat.action_id).length" :class="$style.dots">
                <UTooltip v-for="dot in rowTimeline(row.stat.action_id)" :key="dot.id" :text="dotTip(dot)">
                  <span :class="$style.dot" :style="{ background: dotTone[dot.status] }">
                    <span class="sr-only">{{ dotTip(dot) }}</span>
                  </span>
                </UTooltip>
                <span :class="$style.order">新 → 旧</span>
              </div>
              <span v-else :class="$style.muted">还没有执行履历</span>
            </div>
          </div>
        </div>
      </div>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
