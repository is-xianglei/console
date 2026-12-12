<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { PipelineTaskRunAuditOutput } from '@/interfaces/data-integration/model'
import { impactKeyText, impactTotalsText, sampleColumns, updatedPairView } from '../../history-model'
import RowTable from './row-table.vue'

/**
 * 审计明细里的一个成品数据集：流水线输出样本、原始入湖影响（新增 / 更新 / 删除三个计数，点开对应样本，
 * 同一时间只展开一种，含输出样本）。没有影响记录时说明「本次为手动运行」（照参考）。
 */
defineOptions({ name: 'TaskOutputAudit' })

const props = defineProps<{
  output: PipelineTaskRunAuditOutput
}>()

type SampleTab = '' | 'output' | 'added' | 'updated' | 'deleted'

const router = useRouter()
const tab = ref<SampleTab>('')
const impact = computed(() => props.output.lake_impact)

const chips = computed(() => {
  const current = impact.value
  if (!current) return []
  return [
    { key: 'added' as const, label: '新增', icon: 'i-lucide-plus', tone: 'success', count: current.added_count },
    { key: 'updated' as const, label: '更新', icon: 'i-lucide-pencil', tone: 'warning', count: current.updated_count },
    { key: 'deleted' as const, label: '删除', icon: 'i-lucide-minus', tone: 'error', count: current.deleted_count },
  ]
})

function toggle(next: SampleTab) {
  tab.value = tab.value === next ? '' : next
}

function openLake() {
  void router.push('/data/structured?tab=curated')
}
</script>

<template>
  <div :class="$style.card">
    <div :class="$style.head">
      <span :class="$style.name">
        <UIcon name="i-lucide-database" :class="$style.headIcon" />
        <span :class="$style.ellipsis">{{ output.curated_dataset_name || '成品数据集' }}</span>
        <span v-if="output.table_name" :class="$style.table">/{{ output.table_name }}</span>
      </span>
      <UButton label="资产湖" trailing-icon="i-lucide-arrow-right" color="info" variant="link" size="xs" :class="$style.lakeLink" @click="openLake" />
    </div>

    <div :class="$style.content">
      <div>
        <button type="button" :class="$style.outputToggle" :aria-expanded="tab === 'output'" @click="toggle('output')">
          <span :class="$style.outputLabel">
            <UIcon name="i-lucide-table-2" />
            流水线输出 <b>{{ output.rows_out ?? 0 }}</b> 行
          </span>
          <UIcon v-if="output.output_sample.length" :name="tab === 'output' ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" />
        </button>
        <RowTable v-if="tab === 'output'" :rows="output.output_sample" :columns="output.output_columns" />
      </div>

      <div v-if="impact" :class="$style.impact">
        <p :class="$style.impactTitle">
          <span>原始入湖影响（相对上一原始快照）</span>
          <span :class="$style.dim">{{ impactKeyText(impact) }}</span>
        </p>
        <div :class="$style.chips">
          <button
            v-for="chip in chips"
            :key="chip.key"
            type="button"
            :class="$style.chip"
            :data-tone="chip.tone"
            :data-active="tab === chip.key || undefined"
            :aria-pressed="tab === chip.key"
            :disabled="chip.count === 0"
            @click="toggle(chip.key)"
          >
            <UIcon :name="chip.icon" />
            <span>{{ chip.label }}</span>
            <b>{{ chip.count }}</b>
          </button>
        </div>
        <p :class="$style.totals">{{ impactTotalsText(impact) }}</p>
        <RowTable v-if="tab === 'added'" :rows="impact.added_sample" :columns="sampleColumns(impact.added_sample, output.output_columns)" />
        <RowTable v-if="tab === 'deleted'" :rows="impact.deleted_sample" :columns="sampleColumns(impact.deleted_sample, output.output_columns)" />
        <template v-if="tab === 'updated'">
          <p v-if="!impact.updated_sample.length" :class="$style.emptySample">无数据样本</p>
          <ul v-else :class="$style.updates">
            <li v-for="(pair, index) in impact.updated_sample" :key="index" :class="$style.update">
              <p v-if="updatedPairView(pair, impact.keyed_by).locator" :class="$style.locator">{{ updatedPairView(pair, impact.keyed_by).locator }}</p>
              <p v-for="change in updatedPairView(pair, impact.keyed_by).changes" :key="change.key" :class="$style.change">
                <span :class="$style.changeKey">{{ change.key }}:</span>
                <span :class="$style.before" :title="change.before">{{ change.before }}</span>
                <UIcon name="i-lucide-arrow-right" :class="$style.arrow" />
                <span :class="$style.after" :title="change.after">{{ change.after }}</span>
              </p>
            </li>
          </ul>
        </template>
        <p v-if="impact.sample_truncated && tab" :class="$style.truncated">仅展示前若干条样本，完整明细以资产湖版本为准</p>
      </div>
      <p v-else :class="[$style.impact, $style.dim]">本次为手动运行，无原始入湖影响记录</p>
    </div>
  </div>
</template>

<style module>
.card {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
}

.name {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 500;
}

.headIcon {
  width: 12px;
  height: 12px;
  flex: none;
  color: var(--text-dim);
}

.ellipsis {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-weight: 400;
}

.lakeLink {
  flex: none;
  padding-inline: 0;
}

.content {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
}

.outputToggle {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: var(--fs-sm);
  cursor: pointer;
}

.outputToggle:hover {
  color: var(--text-primary);
}

.outputToggle :global(svg) {
  width: 12px;
  height: 12px;
}

.outputLabel {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.outputLabel b {
  color: var(--text-primary);
}

.impact {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  font-size: var(--fs-xs);
}

.impactTitle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--text-muted);
  font-weight: 500;
}

.dim {
  color: var(--text-dim);
  font-weight: 400;
}

.chips {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.chip {
  --chip-tone: var(--text-muted);

  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 6px;
  border: 1px solid color-mix(in srgb, var(--chip-tone) 35%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--chip-tone) 10%, transparent);
  color: var(--chip-tone);
  font: inherit;
  font-size: var(--fs-xs);
  cursor: pointer;
}

.chip[data-tone='success'] { --chip-tone: var(--status-success); }
.chip[data-tone='warning'] { --chip-tone: var(--status-warning); }
.chip[data-tone='error'] { --chip-tone: var(--status-error); }

.chip[data-active] {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--chip-tone) 30%, transparent);
}

.chip:disabled {
  border-color: var(--border);
  background: var(--bg-surface);
  color: var(--text-dim);
  cursor: default;
}

.chip :global(svg) {
  width: 11px;
  height: 11px;
}

.chip b {
  font-variant-numeric: tabular-nums;
}

.totals {
  margin: 0;
  color: var(--text-dim);
}

.emptySample {
  margin: 0;
  padding: 8px 0;
  color: var(--text-dim);
  text-align: center;
}

.updates {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.update {
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--status-warning) 35%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-warning) 8%, transparent);
}

.update p {
  margin: 0;
}

.locator {
  margin-bottom: 4px !important;
  color: var(--text-muted);
  font-family: var(--font-code);
}

.change {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.changeKey {
  flex: none;
  color: var(--text-muted);
  font-family: var(--font-code);
}

.before,
.after {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.before {
  color: var(--status-error);
  text-decoration: line-through;
}

.after {
  color: var(--status-success);
}

.arrow {
  width: 9px;
  height: 9px;
  flex: none;
  color: var(--text-dim);
}

.truncated {
  margin: 0;
  color: var(--text-dim);
  font-style: italic;
}
</style>
