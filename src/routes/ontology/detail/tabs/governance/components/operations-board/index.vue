<script setup lang="ts">
import { computed } from 'vue'
import type { ActionExecutionLog, AutonomyActionStat } from '@/interfaces/ontology/model'
import { formatPercent } from '../../format'
import {
  buildLevelSteps,
  LEVEL_DESCRIPTION,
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
  loading: boolean
  error: string | null
}>()

const emit = defineEmits<{
  openPending: [log: ActionExecutionLog]
  openVersions: []
  retry: []
}>()

const GRID_COLUMNS = 'minmax(168px, 1.2fr) minmax(132px, 1fr) minmax(150px, 1.1fr) minmax(150px, 1.1fr) minmax(150px, 1fr) minmax(150px, 1fr)'

const columns = [
  { key: 'action', label: '动作' },
  { key: 'level', label: '自治等级' },
  { key: 'sentinels', label: '绑定哨兵' },
  { key: 'pending', label: '待审批' },
  { key: 'approval', label: '近期批准率' },
  { key: 'timeline', label: '近期执行履历' },
]

/** 待审批目标：实例标签缺失时退回动作名。 */
function targetText(log: ActionExecutionLog): string {
  const label = log.objectInstanceLabel?.trim()
  const type = log.objectTypeName?.trim()
  if (label && type && !label.startsWith(`${type} · `)) return `${type} · ${label}`
  return label || type || log.actionName || log.actionId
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

const levelTone: Record<AutonomyLevelKey, string> = {
  L0: 'var(--text-dim)',
  L1: 'var(--status-warning)',
  L2: 'var(--status-success)',
}

const isEmpty = computed(() => !props.loading && !props.error && props.rows.length === 0)

function rowTimeline(actionId: string): TimelineDot[] {
  return props.timelines[actionId] ?? []
}
</script>

<template>
  <section :class="$style.group" aria-labelledby="governance-board-title">
    <div :class="$style.groupHeader">
      <h2 id="governance-board-title" :class="$style.groupTitle">治理工作台</h2>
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
          v-for="row in rows"
          :key="row.stat.actionId"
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
                {{ row.stat.actionName }}
              </span>
              <span :class="$style.meta">
                批准 {{ row.stat.decisions.approved }} · 拒绝 {{ row.stat.decisions.rejected }}
              </span>
            </div>
          </div>

          <!-- 自治等级：三段指示 + 晋升出口 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">自治等级</span>
            <div :class="$style.cellBody">
              <UTooltip :text="LEVEL_DESCRIPTION[row.stat.level]">
                <span :class="$style.level" :aria-label="`自治等级 ${row.stat.level} ${LEVEL_LABEL[row.stat.level]}`">
                  <span
                    v-for="step in buildLevelSteps(row.stat.level)"
                    :key="step.key"
                    :class="[$style.levelStep, { [$style.levelCurrent]: step.current }]"
                    :style="step.reached ? { background: levelTone[step.key] } : undefined"
                  ></span>
                  <span :class="$style.levelText">{{ row.stat.level }}</span>
                </span>
              </UTooltip>
              <UButton
                v-if="row.stat.recommendation === 'promote'"
                label="去草稿提升自治等级"
                color="success"
                variant="ghost"
                size="xs"
                icon="i-lucide-arrow-up-circle"
                :class="$style.promote"
                @click="emit('openVersions')"
              />
            </div>
          </div>

          <!-- 绑定哨兵 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">绑定哨兵</span>
            <div :class="$style.cellBody">
              <span v-if="!row.sentinelViews.length" :class="$style.muted">未绑定哨兵</span>
              <span v-for="sentinel in row.sentinelViews" :key="sentinel.id" :class="$style.sentinel">
                <UTooltip :text="SENTINEL_STATE_LABEL[sentinel.status]">
                  <span :class="$style.sentinelDot" :data-tone="sentinelTone[sentinel.status]">
                    <span class="sr-only">{{ SENTINEL_STATE_LABEL[sentinel.status] }}</span>
                  </span>
                </UTooltip>
                <span :class="$style.sentinelName">{{ sentinel.name }}</span>
                <span v-if="sentinel.recentHits" :class="$style.hits">{{ sentinel.recentHits }}</span>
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
                :label="targetText(log)"
                icon="i-lucide-hand"
                color="warning"
                variant="soft"
                size="xs"
                :ui="{ base: 'max-w-full justify-start' }"
                :class="$style.pending"
                @click="emit('openPending', log)"
              />
            </div>
          </div>

          <!-- 近期批准率：进度条上的竖线是晋升线 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">近期批准率</span>
            <div :class="$style.cellBody">
              <div :class="$style.rate">
                <div :class="$style.rateTrack">
                  <UProgress
                    :model-value="(row.stat.decisions.recentApprovalRate ?? 0) * 100"
                    :max="100"
                    size="sm"
                    :color="rateTone(row.stat.decisions.recentApprovalRate, row.stat.thresholds.promoteRate)"
                  />
                  <span
                    :class="$style.rateMark"
                    :style="{ left: `${row.stat.thresholds.promoteRate * 100}%` }"
                    :title="`晋升线 ${formatPercent(row.stat.thresholds.promoteRate)}`"
                  ></span>
                </div>
                <span :class="$style.rateText">{{ formatPercent(row.stat.decisions.recentApprovalRate) }}</span>
              </div>
              <span :class="$style.meta">近 {{ row.stat.decisions.recentCount }} 次 · 晋升线 {{ formatPercent(row.stat.thresholds.promoteRate) }}</span>
            </div>
          </div>

          <!-- 近期执行履历 -->
          <div :class="$style.cell" role="cell">
            <span :class="$style.cellLabel">近期执行履历</span>
            <div :class="$style.cellBody">
              <div v-if="rowTimeline(row.stat.actionId).length" :class="$style.dots">
                <UTooltip v-for="dot in rowTimeline(row.stat.actionId)" :key="dot.id" :text="dotTip(dot)">
                  <span :class="$style.dot" :style="{ background: dotTone[dot.status] }">
                    <span class="sr-only">{{ dotTip(dot) }}</span>
                  </span>
                </UTooltip>
              </div>
              <span v-else :class="$style.muted">没有执行履历</span>
            </div>
          </div>
        </div>
      </div>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
