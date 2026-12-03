<script setup lang="ts">
import { computed } from 'vue'
import { toCellText } from '../../../../field-contract'
import { reviewColumns, type DataRow, type SchemaMap } from '../../review-model'
import ColumnLabel from '../column-label/index.vue'

/**
 * 只读数据表：列为主键 → 字段接口 → 行键的并集；序号从 startIndex + 1 起。
 * highlight=add / del 时整行成功色 / 错误色底；fill 时撑满主体区域并自己滚动。
 */
defineOptions({ name: 'ReviewGrid' })

const props = withDefaults(defineProps<{
  rows: readonly DataRow[]
  pkCols: readonly string[]
  schema: SchemaMap
  startIndex?: number
  highlight?: 'add' | 'del'
  fill?: boolean
}>(), {
  startIndex: 0,
  highlight: undefined,
  fill: false,
})

const columns = computed(() => reviewColumns(props.rows, props.pkCols, props.schema))
</script>

<template>
  <p v-if="!rows.length" :class="$style.empty" :data-fill="fill || undefined">无数据</p>
  <div v-else :class="$style.frame" :data-fill="fill || undefined">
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
        <tr v-for="(row, index) in rows" :key="index" :data-highlight="highlight">
          <td :class="$style.indexCol">{{ startIndex + index + 1 }}</td>
          <td v-for="column in columns" :key="column" :data-pk="pkCols.includes(column) || undefined">
            <span :class="$style.cellText" :title="toCellText(row[column])">
              <template v-if="toCellText(row[column])">{{ toCellText(row[column]) }}</template>
              <span v-else :class="$style.dim">—</span>
            </span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style module src="../grid.module.css"></style>
