<script setup lang="ts">
import { onBeforeUnmount, reactive, ref } from 'vue'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { Pipeline, PipelineRun } from '@/interfaces/data-integration/model'
import { formatRunDuration, formatRunTime, historyRunMeta } from '../../pipeline-model'

/**
 * 执行历史：GET /pipelines/{id}/runs 最近 50 条；只有失败记录能展开，首次展开才取 GET /pipelines/runs/{id} 的错误日志，
 * 每条只请求一次（出错也缓存，不重试），可同时展开多条。正式运行由数据任务池写入。
 */
defineOptions({ name: 'PipelineRunHistoryDrawer' })

const props = defineProps<{
  pipeline: Pipeline
}>()

const emit = defineEmits<{
  close: []
}>()

type ErrorLogState = { state: 'loading' } | { state: 'error' } | { state: 'ready'; text: string }

const runs = ref<PipelineRun[]>([])
const loading = ref(true)
const loadError = ref('')
const expanded = reactive(new Set<number>())
const errorLogs = reactive(new Map<number, ErrorLogState>())
let alive = true

async function load() {
  try {
    const items = await pipelinesApi.listPipelineRuns(props.pipeline.id)
    if (alive) runs.value = Array.isArray(items) ? items : []
  } catch {
    if (alive) loadError.value = '历史执行记录加载失败，请稍后重试。'
  } finally {
    if (alive) loading.value = false
  }
}

void load()

async function toggle(run: PipelineRun) {
  if (expanded.has(run.id)) expanded.delete(run.id)
  else expanded.add(run.id)
  if (errorLogs.has(run.id)) return
  errorLogs.set(run.id, { state: 'loading' })
  try {
    const detail = await pipelinesApi.getPipelineRun(run.id)
    if (alive) errorLogs.set(run.id, { state: 'ready', text: detail.error_log || '该次运行未记录错误日志。' })
  } catch {
    if (alive) errorLogs.set(run.id, { state: 'error' })
  }
}

function logText(runId: number): string {
  const log = errorLogs.get(runId)
  return log?.state === 'ready' ? log.text : ''
}

onBeforeUnmount(() => {
  alive = false
})
</script>

<template>
  <USlideover
    :open="true"
    title="执行历史"
    :description="`「${pipeline.name}」最近 50 次运行记录`"
    :ui="{ content: $style.drawer, body: $style.body }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <p v-if="loading" :class="$style.state" role="status">
        <UIcon name="i-lucide-loader-circle" class="animate-spin" />
        加载执行历史...
      </p>
      <UAlert v-else-if="loadError" color="error" variant="subtle" icon="i-lucide-circle-x" :title="loadError" />
      <UEmpty v-else-if="!runs.length" variant="naked" icon="i-lucide-clock" title="暂无运行记录" />
      <ul v-else :class="$style.list">
        <li v-for="run in runs" :key="run.id" :class="$style.item">
          <button
            type="button"
            :class="$style.row"
            :disabled="run.status !== 'failed'"
            :aria-expanded="run.status === 'failed' ? expanded.has(run.id) : undefined"
            :title="run.status === 'failed' ? '点击展开/收起错误日志' : undefined"
            @click="toggle(run)"
          >
            <span :class="$style.statusIcon" :data-tone="historyRunMeta(run.status).tone">
              <UIcon :name="historyRunMeta(run.status).icon" :class="{ 'animate-spin': historyRunMeta(run.status).spin }" />
            </span>
            <span :class="$style.statusLabel">{{ historyRunMeta(run.status).label }}</span>
            <span :class="$style.time">{{ formatRunTime(run.started_at) }}</span>
            <span :class="$style.duration">耗时 {{ formatRunDuration(run.started_at, run.finished_at) }}</span>
            <UIcon v-if="run.status === 'failed'" :name="expanded.has(run.id) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :class="$style.chevron" />
          </button>
          <div v-if="expanded.has(run.id)" :class="$style.detail">
            <p v-if="errorLogs.get(run.id)?.state === 'loading'" :class="$style.detailState">加载错误日志...</p>
            <p v-else-if="errorLogs.get(run.id)?.state === 'error'" :class="$style.detailState" data-tone="error">错误日志加载失败，请稍后重试。</p>
            <pre v-else :class="$style.log">{{ logText(run.id) }}</pre>
          </div>
        </li>
      </ul>
    </template>
  </USlideover>
</template>

<style module>
.drawer {
  width: min(100vw, 540px);
  max-width: none;
}

.body {
  padding: 16px;
}

.state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 0;
  padding: 64px 0;
  color: var(--text-dim);
  font-size: var(--fs-base);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.item {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.row:disabled {
  cursor: default;
}

.row:not(:disabled):hover {
  background: var(--bg-surface);
}

.row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

.statusIcon {
  display: inline-flex;
  width: 26px;
  height: 26px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: var(--bg-surface);
  color: var(--text-muted);
}

.statusIcon :global(svg) {
  width: 13px;
  height: 13px;
}

.statusIcon[data-tone='success'] { background: color-mix(in srgb, var(--status-success) 14%, transparent); color: var(--status-success); }
.statusIcon[data-tone='error'] { background: color-mix(in srgb, var(--status-error) 14%, transparent); color: var(--status-error); }
.statusIcon[data-tone='info'] { background: color-mix(in srgb, var(--status-info) 14%, transparent); color: var(--status-info); }
.statusIcon[data-tone='warning'] { background: color-mix(in srgb, var(--status-warning) 14%, transparent); color: var(--status-warning); }

.statusLabel {
  flex: none;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 500;
}

.time {
  flex: 1;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}

.duration {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.chevron {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--text-dim);
}

.detail {
  padding: 10px 12px;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
}

.detailState {
  margin: 0;
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.detailState[data-tone='error'] {
  color: var(--status-error);
}

.log {
  max-height: 192px;
  margin: 0;
  overflow: auto;
  color: var(--text-primary);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
