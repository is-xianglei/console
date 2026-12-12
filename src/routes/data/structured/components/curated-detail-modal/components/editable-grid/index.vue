<script setup lang="ts">
import { computed } from 'vue'
import { toCellText } from '../../../../field-contract'
import {
  columnDisplayText,
  editKey,
  editsByCell,
  inputModeOf,
  reviewColumns,
  type DataRow,
  type SchemaMap,
} from '../../review-model'
import type { ReviewRowEdit } from '@/interfaces/data-integration/model'
import ColumnLabel from '../column-label/index.vue'

/**
 * 待审核的本次全量编辑表：只有非主键列可改；行身份只用后端返回的 current_row_pks，
 * 不从 id、第一列或序号猜。row_pk 为 null 的行整行禁用。
 */
defineOptions({ name: 'ReviewEditableGrid' })

const props = defineProps<{
  rows: readonly DataRow[]
  /** 与 rows 逐行对齐。 */
  rowPks: ReadonlyArray<string | null>
  pkCols: readonly string[]
  schema: SchemaMap
  startIndex: number
  edits: readonly ReviewRowEdit[]
  disabled: boolean
}>()

const emit = defineEmits<{
  'cell-change': [rowPk: string, fieldName: string, oldValue: string, newValue: string]
}>()

const columns = computed(() => reviewColumns(props.rows, props.pkCols, props.schema))
const editMap = computed(() => editsByCell(props.edits))

function editOf(rowPk: string | null, column: string): ReviewRowEdit | undefined {
  return rowPk == null ? undefined : editMap.value.get(editKey(rowPk, column))
}

function valueOf(row: DataRow, rowPk: string | null, column: string): string {
  return editOf(rowPk, column)?.new_value ?? toCellText(row[column])
}

function onInput(row: DataRow, rowPk: string | null, column: string, event: Event) {
  if (rowPk == null) return
  emit('cell-change', rowPk, column, toCellText(row[column]), (event.target as HTMLInputElement).value)
}
</script>

<template>
  <p v-if="!rows.length" :class="$style.empty" data-fill>无数据</p>
  <div v-else :class="$style.frame" data-fill>
    <table :class="$style.grid">
      <thead>
        <tr>
          <th :class="$style.indexCol">#</th>
          <th v-for="column in columns" :key="column">
            <ColumnLabel :name="column" :pk-cols="pkCols" :meta="schema[column]" />
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, index) in rows" :key="`${rowPks[index] ?? 'invalid-row'}-${index}`">
          <td :class="$style.indexCol">{{ startIndex + index + 1 }}</td>
          <template v-for="column in columns" :key="column">
            <td v-if="pkCols.includes(column)" :class="$style.editCell" data-pk>
              <span :class="$style.pkValue" :title="toCellText(row[column])">
                <UIcon name="i-lucide-lock-keyhole" :class="$style.pkIcon" />
                <span :class="$style.cellText">{{ toCellText(row[column]) || '—' }}</span>
              </span>
            </td>
            <td v-else :class="$style.editCell" :data-changed="editOf(rowPks[index] ?? null, column) ? true : undefined">
              <input
                type="text"
                :class="$style.input"
                :value="valueOf(row, rowPks[index] ?? null, column)"
                :inputmode="inputModeOf(schema[column])"
                :disabled="disabled || rowPks[index] == null"
                :data-changed="editOf(rowPks[index] ?? null, column) ? true : undefined"
                :aria-label="`编辑 ${columnDisplayText(column, schema[column])}，行主键 ${rowPks[index] ?? '无效'}`"
                :title="rowPks[index] == null ? '该行主键为空，系统拒绝猜测行身份' : undefined"
                @input="onInput(row, rowPks[index] ?? null, column, $event)"
              >
            </td>
          </template>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style module src="../grid.module.css"></style>
