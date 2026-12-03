<script setup lang="ts">
import { computed } from 'vue'
import type { ScriptExecutionResult } from '@/interfaces/data-integration/model'
import { displayCellValue } from '../../../preview-model'
import {
  PREVIEW_ROWS,
  TYPE_LABELS,
  elapsedText,
  metricCards,
  resultBadge,
  stdoutLineCount,
  type CheckItem,
  type InferredType,
  type ResultKind,
} from '../../script-model'

/**
 * 脚本输出：执行 / 保存中显示加载卡；否则依次是校验结果卡、下一步横幅、四张指标卡、样本表（前 20 行）、
 * stdout 折叠块，还没有结果时是空态。
 */
defineOptions({ name: 'ScriptResultPanel' })

const props = defineProps<{
  result: ScriptExecutionResult | null
  resultKind: ResultKind
  executing: boolean
  saving: boolean
  elapsedSeconds: number
  timeoutLimit: number | null
  sampleColumns: readonly string[]
  columnTypes: Record<string, InferredType>
  tracebackLines: readonly number[]
  checks: readonly CheckItem[]
  nextStep: 'publish' | 'save' | null
}>()

const emit = defineEmits<{
  cancel: []
  jump: [line: number]
  'open-wizard': []
  'dismiss-next': []
}>()

const badge = computed(() => resultBadge(props.result, props.resultKind))
const metrics = computed(() => (props.result?.ok ? metricCards(props.result, props.sampleColumns, props.columnTypes) : []))
const sampleRows = computed(() => props.result?.sample.slice(0, PREVIEW_ROWS) ?? [])

const CHECK_ICONS: Record<CheckItem['tone'], string> = {
  pass: 'i-lucide-circle-check',
  fail: 'i-lucide-circle-x',
  warn: 'i-lucide-triangle-alert',
  idle: 'i-lucide-circle',
}
</script>

<template>
  <div v-if="executing || saving" :class="$style.busy" role="status">
    <p :class="$style.busyLine">
      <UIcon name="i-lucide-loader-circle" :class="[$style.busyIcon, 'animate-spin']" />
      {{ executing ? '正在内核中执行脚本，请稍候…' : '正在重新执行并校验输出格式…' }}
    </p>
    <div v-if="executing" :class="$style.busyMeta">
      <span class="mono">{{ elapsedText(elapsedSeconds, timeoutLimit, 'panel') }}</span>
      <UButton label="取消" icon="i-lucide-square" color="error" variant="outline" size="xs" @click="emit('cancel')" />
    </div>
  </div>

  <div v-else :class="$style.stack">
    <section :class="$style.card">
      <div :class="$style.cardHead">
        <h4 :class="$style.cardTitle">当前脚本校验结果</h4>
        <span :class="$style.badge" :data-tone="badge.tone">
          <UIcon :name="badge.icon" />
          {{ badge.label }}
        </span>
      </div>
      <ul :class="$style.checks">
        <li v-for="check in checks" :key="check.label" :data-tone="check.tone">
          <UIcon :name="CHECK_ICONS[check.tone]" />
          {{ check.label }}
        </li>
      </ul>
      <p v-if="result?.error" :class="$style.message" data-tone="error">{{ result.error }}</p>
      <div v-if="result?.traceback" :class="$style.traceback">
        <div v-if="tracebackLines.length" :class="$style.jumpBar">
          <span>定位到编辑器：</span>
          <UTooltip v-for="line in tracebackLines" :key="line" text="跳转到脚本对应行">
            <UButton :label="`第 ${line} 行`" color="error" variant="outline" size="xs" :class="$style.jumpButton" @click="emit('jump', line)" />
          </UTooltip>
        </div>
        <pre :class="$style.tracebackText">{{ result.traceback }}</pre>
      </div>
      <p v-if="result?.format_error" :class="$style.message" data-tone="warning">{{ result.format_error }}</p>
    </section>

    <div v-if="nextStep === 'publish'" :class="$style.next" data-tone="primary">
      <UIcon name="i-lucide-rocket" :class="$style.nextIcon" />
      <p :class="$style.nextText">脚本已保存。<b>下一步：完成执行预览与字段契约并发布</b>，流水线才能被任务池调度运行。</p>
      <UButton label="前往发布向导" color="primary" size="xs" @click="emit('open-wizard')" />
      <UButton label="知道了" color="primary" variant="outline" size="xs" @click="emit('dismiss-next')" />
    </div>
    <div v-else-if="nextStep === 'save'" :class="$style.next" data-tone="info">
      <UIcon name="i-lucide-save" :class="$style.nextIcon" />
      <p :class="$style.nextText">下一步：保存脚本（保存时平台会重新执行并复验输出格式），随后前往发布向导完成发布。</p>
    </div>

    <dl v-if="metrics.length" :class="$style.metrics">
      <div v-for="metric in metrics" :key="metric.label" :class="$style.metric" :title="metric.sub || undefined">
        <dt>{{ metric.label }}</dt>
        <dd :class="$style.metricValue">{{ metric.value }}</dd>
        <dd v-if="metric.sub" :class="$style.metricSub">{{ metric.sub }}</dd>
      </div>
    </dl>

    <section v-if="result?.ok && result.sample.length" :class="$style.sample">
      <div :class="$style.sampleScroll">
        <table :class="$style.sampleTable">
          <thead>
            <tr>
              <th v-for="column in sampleColumns" :key="column">
                <span class="mono">{{ column }}</span>
                <span :class="$style.typeTag">{{ TYPE_LABELS[columnTypes[column] ?? 'string'] }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, rowIndex) in sampleRows" :key="rowIndex">
              <td v-for="column in sampleColumns" :key="column" :title="displayCellValue(row[column])">{{ displayCellValue(row[column]) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="result.row_count > PREVIEW_ROWS" :class="$style.sampleNote">仅展示前 {{ PREVIEW_ROWS }} 行样本，共 {{ result.row_count.toLocaleString('zh-CN') }} 行</p>
    </section>

    <p v-if="result?.ok && result.row_count === 0" :class="$style.zero">脚本输出 0 行。</p>

    <details v-if="result?.stdout" :class="$style.stdout">
      <summary>
        <UIcon name="i-lucide-terminal" />
        脚本打印输出（stdout，{{ stdoutLineCount(result.stdout) }} 行）
      </summary>
      <pre>{{ result.stdout }}</pre>
    </details>

    <UEmpty v-if="!result" :class="$style.empty" variant="outline" icon="i-lucide-play" title="点击「执行」查看脚本输出" />
  </div>
</template>

<style module>
.busy {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 40px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
  color: var(--text-muted);
  font-size: var(--fs-base);
}

.busyLine {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
}

.busyIcon {
  width: 16px;
  height: 16px;
  color: var(--ui-primary);
}

.busyMeta {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.cardHead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cardTitle {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.badge {
  --tone: var(--text-dim);

  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 35%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--tone) 10%, transparent);
  color: var(--tone);
  font-size: var(--fs-sm);
  font-weight: 500;
}

.badge :global(svg),
.checks :global(svg) {
  width: 12px;
  height: 12px;
  flex: none;
}

.badge[data-tone='idle'] { border-color: var(--border); background: var(--bg-surface); font-weight: 400; }
.badge[data-tone='success'] { --tone: var(--ui-primary); }
.badge[data-tone='warning'] { --tone: var(--status-warning); }
.badge[data-tone='error'] { --tone: var(--status-error); }

.checks {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.checks li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.checks li[data-tone='pass'] { color: var(--ui-primary); }
.checks li[data-tone='fail'] { color: var(--status-error); }
.checks li[data-tone='warn'] { color: var(--status-warning); }

.message {
  --tone: var(--status-error);

  margin: 0;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--tone) 35%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--tone) 10%, transparent);
  color: var(--tone);
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.message[data-tone='warning'] { --tone: var(--status-warning); }

.traceback {
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--status-error) 35%, transparent);
  border-radius: var(--radius-md);
}

.jumpBar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--status-error) 35%, transparent);
  background: color-mix(in srgb, var(--status-error) 10%, transparent);
  color: var(--status-error);
  font-size: var(--fs-xs);
}

.jumpButton {
  font-family: var(--font-code);
}

.tracebackText {
  max-height: 224px;
  margin: 0;
  padding: 12px 14px;
  overflow: auto;
  background: color-mix(in srgb, var(--status-error) 8%, transparent);
  color: var(--status-error);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  line-height: 1.7;
}

.next {
  --tone: var(--ui-primary);

  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--tone) 35%, transparent);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--tone) 10%, transparent);
  color: var(--tone);
}

.next[data-tone='info'] { --tone: var(--status-info); }

.nextIcon {
  width: 14px;
  height: 14px;
  flex: none;
}

.nextText {
  min-width: 0;
  flex: 1;
  margin: 0;
  font-size: var(--fs-sm);
  line-height: 1.7;
}

.nextText b {
  font-weight: 600;
}

.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.metric {
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.metric dt {
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.metric dd {
  margin: 0;
}

.metricValue {
  overflow: hidden;
  color: var(--text-primary);
  font-family: var(--font-code);
  font-size: var(--fs-lg);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metricSub {
  overflow: hidden;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sample {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.sampleScroll {
  overflow-x: auto;
}

.sampleTable {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.sampleTable th {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.typeTag {
  margin-left: 6px;
  padding: 1px 4px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-weight: 400;
}

.sampleTable td {
  max-width: 240px;
  overflow: hidden;
  padding: 6px 12px;
  color: var(--text-primary);
  font-family: var(--font-code);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sampleTable tbody tr + tr td {
  border-top: 1px solid var(--border-subtle);
}

.sampleTable tbody tr:hover td {
  background: var(--bg-surface);
}

.sampleNote {
  margin: 0;
  padding: 6px 12px;
  border-top: 1px solid var(--border);
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.zero {
  margin: 0;
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.stdout {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.stdout summary {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  cursor: pointer;
}

.stdout summary:hover {
  color: var(--text-primary);
}

.stdout summary :global(svg) {
  width: 12px;
  height: 12px;
}

.stdout pre {
  max-height: 288px;
  margin: 0;
  padding: 12px 14px;
  overflow: auto;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  line-height: 1.7;
}

.empty {
  border-style: dashed;
  background: var(--bg-panel);
}

@media (max-width: 720px) {
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
