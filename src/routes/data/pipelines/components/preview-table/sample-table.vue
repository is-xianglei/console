<script setup lang="ts">
import { computed } from 'vue'
import { fileCellKey, fileRefCells } from '../../file-asset-model'
import { displayCellValue, isNullCell } from '../../preview-model'
import FileRefActions from '../file-ref-actions/index.vue'

/**
 * 样本表：首列行号，每列 168px，表头吸顶，最大高 400px，可横向滚动；空值显示斜体 null。
 * 含文件引用（file_ref）的单元格渲染紧凑附件卡，每格最多 4 个（参考没有，这里补上）。
 * 没有列时什么都不渲染（照参考）。
 */
defineOptions({ name: 'PipelineSampleTable' })

const props = defineProps<{
  columns: readonly string[]
  rows: readonly Record<string, unknown>[]
  emptyText: string
}>()

const tableWidth = computed(() => `${52 + props.columns.length * 168}px`)
const fileCells = computed(() => fileRefCells(props.rows, props.columns))
</script>

<template>
  <section v-if="columns.length" :class="$style.box">
    <div :class="$style.scroll">
      <table :class="$style.table" :style="{ minWidth: tableWidth }">
        <colgroup>
          <col :class="$style.indexCol">
          <col v-for="column in columns" :key="column" :class="$style.dataCol">
        </colgroup>
        <thead>
          <tr>
            <th>#</th>
            <th v-for="column in columns" :key="column" :title="column">{{ column }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!rows.length">
            <td :colspan="columns.length + 1" :class="$style.emptyCell">{{ emptyText }}</td>
          </tr>
          <template v-else>
            <tr v-for="(row, rowIndex) in rows" :key="rowIndex">
              <td :class="$style.index">{{ rowIndex + 1 }}</td>
              <td v-for="column in columns" :key="column" :title="fileCells.has(fileCellKey(rowIndex, column)) ? undefined : displayCellValue(row[column])">
                <div v-if="fileCells.has(fileCellKey(rowIndex, column))" :class="$style.fileRefs">
                  <FileRefActions v-for="file in fileCells.get(fileCellKey(rowIndex, column))" :key="file.id" :file="file" compact />
                </div>
                <span v-else-if="isNullCell(row[column])" :class="$style.null">null</span>
                <template v-else>{{ displayCellValue(row[column]) }}</template>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style module src="./preview-table.module.css"></style>
