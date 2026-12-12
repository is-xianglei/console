<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { DryRunResult, Pipeline } from '@/interfaces/data-integration/model'
import { errorText } from '../../../structured/field-contract'
import { isPublished, pipelineEngine } from '../../pipeline-model'
import { fileCellKey, fileRefCells } from '../../file-asset-model'
import { displayCellValue, isWebhookEchoColumns } from '../../preview-model'
import { usePipelineToast } from '../../use-pipeline-toast'
import FileRefActions from '../file-ref-actions/index.vue'
import WebhookEchoNotice from '../webhook-echo-notice/index.vue'

/**
 * 试运行：已发布先确认（会真实触发生产编排），未发布打开即执行；结果只做预览，不入湖。
 * 每个产物最多显示前 12 列、前 8 行；含文件引用（file_ref）的单元格渲染附件操作卡，每格最多 4 个。
 * 任何阶段都能关闭，关闭不会取消在途请求（照参考），只是不再理会结果。
 */
defineOptions({ name: 'PipelineRunPreviewModal' })

const props = defineProps<{
  pipeline: Pipeline
}>()

const emit = defineEmits<{
  close: []
}>()

const MAX_COLUMNS = 12
const MAX_ROWS = 8

type Phase = 'confirm' | 'running' | 'preview' | 'error'

const toast = usePipelineToast()
const published = isPublished(props.pipeline)
const phase = ref<Phase>(published ? 'confirm' : 'running')
const result = ref<DryRunResult | null>(null)
const error = ref('')
let requestId = 0

const showWebhookEcho = computed(() => phase.value === 'preview'
  && Boolean(result.value)
  && pipelineEngine(props.pipeline) === 'n8n'
  && !published
  && (result.value?.outputs ?? []).some((output) => isWebhookEchoColumns(output.columns)))

/** 每个产物展示区（前 8 行 × 前 12 列）里含附件的单元格。 */
const outputFileCells = computed(() => (result.value?.outputs ?? []).map((output) =>
  fileRefCells(output.sample.slice(0, MAX_ROWS), output.columns.slice(0, MAX_COLUMNS))))

async function run() {
  const current = ++requestId
  phase.value = 'running'
  error.value = ''
  try {
    const response = await pipelinesApi.dryRunPipeline(props.pipeline.id)
    if (current !== requestId) return
    result.value = response
    phase.value = 'preview'
  } catch (caught) {
    if (current !== requestId) return
    error.value = errorText(caught, '请稍后重试。')
    phase.value = 'error'
    toast.error('流水线试运行失败', error.value)
  }
}

if (!published) void run()

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <UModal
    :open="true"
    :title="`试运行「${pipeline.name}」`"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #content>
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-flask-conical" /></span>
        <h2 :class="$style.title">试运行「{{ pipeline.name }}」</h2>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭" @click="emit('close')" />
      </header>

      <main :class="$style.body">
        <div v-if="phase === 'confirm'" :class="$style.center">
          <span :class="$style.stateIcon" data-tone="warning"><UIcon name="i-lucide-triangle-alert" /></span>
          <p :class="$style.stateTitle">试运行将触发已发布的工作流</p>
          <p :class="$style.stateText">「{{ pipeline.name }}」当前已发布，试运行会真实触发其生产编排（与任务池正式执行同一工作流）。执行结果仅用于本次预览，不会写入资产湖。</p>
          <div :class="$style.stateActions">
            <UButton label="取消" color="neutral" variant="outline" @click="emit('close')" />
            <UButton label="确认试运行" color="primary" @click="run" />
          </div>
        </div>

        <div v-else-if="phase === 'running'" :class="$style.center" role="status">
          <UIcon name="i-lucide-loader-circle" :class="[$style.spinner, 'animate-spin']" />
          <p :class="$style.stateText">正在执行流水线并整理输出预览…</p>
        </div>

        <div v-else-if="phase === 'error'" :class="$style.center">
          <span :class="$style.stateIcon" data-tone="error"><UIcon name="i-lucide-circle-x" /></span>
          <p :class="$style.stateTitle">本次试运行未完成</p>
          <p :class="[$style.stateText, $style.breakAll]">{{ error }}</p>
          <div :class="$style.stateActions">
            <UButton label="重新执行" icon="i-lucide-refresh-cw" color="neutral" variant="outline" @click="run" />
          </div>
        </div>

        <div v-else-if="result" :class="$style.result">
          <WebhookEchoNotice v-if="showWebhookEcho" />

          <div :class="$style.chips">
            <UBadge label="执行完成" icon="i-lucide-circle-check" color="success" variant="soft" size="md" />
            <span :class="$style.chip">输入 <b>{{ result.rows_in }}</b> 行 <UIcon name="i-lucide-arrow-right" :class="$style.chipIcon" /> 输出 <b>{{ result.rows_out }}</b> 行</span>
            <span :class="$style.chip"><UIcon name="i-lucide-table-2" :class="$style.chipIcon" /> {{ result.outputs.length }} 个输出结果</span>
          </div>

          <section v-for="(output, outputIndex) in result.outputs" :key="`${output.dataset_name}-${outputIndex}`" :class="$style.output">
            <header :class="$style.outputHead">
              <UIcon name="i-lucide-table-2" :class="$style.chipIcon" />
              <span :class="$style.outputName">{{ output.dataset_name || `输出 ${outputIndex + 1}` }}</span>
              <span :class="$style.outputMeta">{{ output.rows_out }} 行 · {{ output.columns.length }} 列</span>
            </header>
            <div v-if="output.sample.length" :class="$style.tableScroll">
              <table :class="$style.table">
                <thead>
                  <tr>
                    <th v-for="column in output.columns.slice(0, MAX_COLUMNS)" :key="column">{{ column }}</th>
                    <th v-if="output.columns.length > MAX_COLUMNS" :class="$style.more">+{{ output.columns.length - MAX_COLUMNS }} 列</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rowIndex) in output.sample.slice(0, MAX_ROWS)" :key="rowIndex">
                    <td v-for="column in output.columns.slice(0, MAX_COLUMNS)" :key="column">
                      <div v-if="outputFileCells[outputIndex]?.has(fileCellKey(rowIndex, column))" :class="$style.fileRefs">
                        <FileRefActions v-for="file in outputFileCells[outputIndex]?.get(fileCellKey(rowIndex, column))" :key="file.id" :file="file" />
                      </div>
                      <span v-else :class="$style.cell" :title="displayCellValue(row[column])">{{ displayCellValue(row[column]) }}</span>
                    </td>
                    <td v-if="output.columns.length > MAX_COLUMNS" :class="$style.more">…</td>
                  </tr>
                </tbody>
              </table>
              <p v-if="output.rows_out > MAX_ROWS" :class="$style.tableNote">当前展示前 {{ MAX_ROWS }} 行，共 {{ output.rows_out }} 行</p>
            </div>
            <p v-else :class="$style.emptyOutput">本次输出为空</p>
          </section>
        </div>
      </main>

      <footer v-if="phase === 'preview' && result" :class="$style.footer">
        <UButton label="重新执行" icon="i-lucide-refresh-cw" color="neutral" variant="outline" @click="run" />
        <UButton label="完成" color="primary" @click="emit('close')" />
      </footer>
    </template>
  </UModal>
</template>

<style module>
.dialog {
  width: min(92vw, 820px);
  max-width: none;
  max-height: 88vh;
}

.header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}

.headIcon {
  display: inline-flex;
  width: 32px;
  height: 32px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
  color: var(--ui-primary);
}

.headIcon :global(svg) {
  width: 16px;
  height: 16px;
}

.title {
  min-width: 0;
  flex: 1;
  margin: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-md);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.body {
  min-height: 0;
  flex: 1;
  padding: 18px 20px;
  overflow-y: auto;
}

.center {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px 0;
  text-align: center;
}

.stateIcon {
  display: inline-flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
}

.stateIcon :global(svg) {
  width: 21px;
  height: 21px;
}

.stateIcon[data-tone='warning'] {
  background: color-mix(in srgb, var(--status-warning) 14%, transparent);
  color: var(--status-warning);
}

.stateIcon[data-tone='error'] {
  background: color-mix(in srgb, var(--status-error) 14%, transparent);
  color: var(--status-error);
}

.stateTitle {
  margin: 12px 0 0;
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 500;
}

.stateText {
  max-width: 32rem;
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.7;
}

.breakAll {
  word-break: break-all;
}

.stateActions {
  display: flex;
  gap: 12px;
  margin-top: 20px;
}

.spinner {
  width: 28px;
  height: 28px;
  color: var(--ui-primary);
}

.result {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}

.chipIcon {
  width: 12px;
  height: 12px;
  flex: none;
  color: var(--text-dim);
}

.output {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

.outputHead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
}

.outputName {
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 500;
}

.outputMeta {
  color: var(--text-dim);
  font-size: var(--fs-sm);
}

.tableScroll {
  max-height: 256px;
  overflow: auto;
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.table th {
  position: sticky;
  top: 0;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.table td {
  max-width: 220px;
  padding: 8px 12px;
  color: var(--text-primary);
}

.table tbody tr + tr td {
  border-top: 1px solid var(--border-subtle);
}

.table tbody tr:hover td {
  background: var(--bg-surface);
}

.fileRefs {
  display: flex;
  max-width: 300px;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.cell {
  display: block;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more {
  color: var(--text-dim) !important;
  font-weight: 400 !important;
}

.tableNote {
  margin: 0;
  padding: 6px 12px;
  border-top: 1px solid var(--border);
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.emptyOutput {
  margin: 0;
  padding: 20px 14px;
  color: var(--text-dim);
  font-size: var(--fs-sm);
  text-align: center;
}

.footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-sm);
  padding: 12px 20px;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
}
</style>
