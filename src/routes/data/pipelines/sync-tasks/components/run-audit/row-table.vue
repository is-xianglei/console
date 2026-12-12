<script setup lang="ts">
import { computed } from 'vue'
import { toCellText } from '../../../../structured/field-contract'
import { sampleColumns } from '../../history-model'

/** 审计明细里的样本表（输出样本、新增 / 删除样本）：列优先取产物的输出列，没有就按样本里出现过的键；没有行时「无数据样本」。 */
defineOptions({ name: 'TaskAuditRowTable' })

const props = defineProps<{
  rows: readonly Record<string, unknown>[]
  columns: readonly string[]
}>()

const shownColumns = computed(() => (props.columns.length ? [...props.columns] : sampleColumns(props.rows, [])))
</script>

<template>
  <p v-if="!rows.length" :class="$style.empty">无数据样本</p>
  <div v-else :class="$style.wrap">
    <table :class="$style.table">
      <thead>
        <tr>
          <th v-for="column in shownColumns" :key="column">{{ column }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, index) in rows" :key="index">
          <td v-for="column in shownColumns" :key="column" :title="toCellText(row[column])">{{ toCellText(row[column]) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style module>
.empty {
  margin: 0;
  padding: 8px 0;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-align: center;
}

.wrap {
  margin-top: 6px;
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-xs);
}

.table th {
  padding: 4px 8px;
  background: var(--bg-surface);
  color: var(--text-muted);
  font-family: var(--font-code);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.table td {
  max-width: 180px;
  overflow: hidden;
  padding: 4px 8px;
  border-top: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
