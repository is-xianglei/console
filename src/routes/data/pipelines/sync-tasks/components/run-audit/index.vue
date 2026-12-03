<script setup lang="ts">
import { computed } from 'vue'
import type { PipelineTaskRun, PipelineTaskRunAudit } from '@/interfaces/data-integration/model'
import { auditInfoRows, auditPipelineLine, snapshotRows } from '../../history-model'
import OutputAudit from './output-audit.vue'

/**
 * 一次执行的审计明细：执行信息、调用的流水线、执行时配置快照、每个成品数据集的产物与原始入湖影响、错误信息。
 * 产物的门禁提示（gate_warnings）与跳过原因不在这里展示（照参考）。
 */
defineOptions({ name: 'TaskRunAudit' })

const props = defineProps<{
  audit: PipelineTaskRunAudit
  run: PipelineTaskRun
}>()

const infoRows = computed(() => auditInfoRows(props.audit))
const pipelineLine = computed(() => auditPipelineLine(props.audit.pipeline))
const configRows = computed(() => (props.audit.config_snapshot ? snapshotRows(props.audit.config_snapshot) : []))
</script>

<template>
  <div :class="$style.audit">
    <section :class="$style.section">
      <p :class="$style.sectionTitle"><UIcon name="i-lucide-clock" />执行信息</p>
      <dl :class="$style.rows">
        <div v-for="row in infoRows" :key="row.label" :class="$style.row">
          <dt>{{ row.label }}</dt>
          <dd :class="{ [$style.code]: row.mono }">{{ row.value }}</dd>
        </div>
      </dl>
    </section>

    <section :class="$style.section">
      <p :class="$style.sectionTitle"><UIcon name="i-lucide-git-branch" />调用的流水线</p>
      <div :class="$style.pipeline">
        <span :class="$style.pipelineName">{{ pipelineLine.name }}</span>
        <span :class="$style.pipelineMeta">{{ pipelineLine.meta }}</span>
      </div>
    </section>

    <section v-if="audit.config_snapshot" :class="$style.section">
      <p :class="$style.sectionTitle"><UIcon name="i-lucide-settings-2" />执行时配置快照</p>
      <dl :class="$style.rows">
        <div v-for="row in configRows" :key="row.label" :class="$style.row">
          <dt>{{ row.label }}</dt>
          <dd :class="{ [$style.code]: row.mono }">{{ row.value }}</dd>
        </div>
      </dl>
    </section>

    <OutputAudit v-for="(output, index) in audit.outputs" :key="output.curated_dataset_id ?? `output-${index}`" :output="output" />

    <div v-if="audit.error_message">
      <p :class="$style.errorTitle">错误信息</p>
      <pre :class="$style.error">{{ audit.error_message }}</pre>
    </div>
    <p v-if="run.status === 'success' && !audit.outputs.length && !audit.error_message" :class="$style.noOutput">本次未产生入湖产物</p>
  </div>
</template>

<style module>
.audit {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border-radius: var(--radius-lg);
  background: var(--bg-surface);
  font-size: var(--fs-sm);
}

.section {
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
}

.sectionTitle {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.sectionTitle :global(svg) {
  width: 12px;
  height: 12px;
  color: var(--text-dim);
}

.rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.row dt {
  flex: none;
  color: var(--text-muted);
}

.row dd {
  margin: 0;
  color: var(--text-primary);
  text-align: right;
  word-break: break-all;
}

.code {
  font-family: var(--font-code);
}

.pipeline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pipelineName {
  color: var(--text-primary);
  font-weight: 500;
}

.pipelineMeta {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.errorTitle {
  margin: 0 0 2px;
  color: var(--text-muted);
  font-weight: 500;
}

.error {
  margin: 0;
  padding: 8px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-error) 10%, transparent);
  color: var(--status-error);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  white-space: pre-wrap;
  word-break: break-all;
}

.noOutput {
  margin: 0;
  padding: 8px 0;
  color: var(--text-dim);
  text-align: center;
}
</style>
