<script setup lang="ts">
import { computed } from 'vue'
import type { ReviewDeltaUpdate } from '@/interfaces/data-integration/model'
import { toCellText } from '../../../../field-contract'
import { changedColumns, columnDisplayText, reviewColumns, type SchemaMap } from '../../review-model'
import ColumnLabel from '../column-label/index.vue'

/**
 * 更新的行按「更新前 → 更新后」成对展示：更新前整行错误色底、变更值删除线；
 * 更新后整行成功色底、变更值加粗描边并标「已变更」。宽表横向滚动。
 */
defineOptions({ name: 'ReviewUpdatedGrid' })

const props = defineProps<{
  updates: readonly ReviewDeltaUpdate[]
  pkCols: readonly string[]
  schema: SchemaMap
}>()

const columns = computed(() => reviewColumns(props.updates.flatMap((update) => [update.before, update.after]), props.pkCols, props.schema))

const pairs = computed(() => props.updates.map((update, index) => {
  const changed = changedColumns(update, columns.value)
  return {
    key: `${props.pkCols.map((column) => toCellText(update.after[column])).join('::') || 'row'}-${index}`,
    update,
    changed: new Set(changed),
    changedText: changed.map((column) => columnDisplayText(column, props.schema[column])).join('、'),
  }
}))
</script>

<template>
  <p v-if="!updates.length" :class="$style.empty">无更新行</p>
  <div v-else :class="$style.frame" data-tone="warning">
    <table :class="$style.grid">
      <thead>
        <tr>
          <th :class="$style.compareCol">对比行 / 变更列</th>
          <th v-for="column in columns" :key="column">
            <ColumnLabel :name="column" :pk-cols="pkCols" :meta="schema[column]" />
          </th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(pair, index) in pairs" :key="pair.key">
          <tr data-side="before">
            <td :class="$style.compareCol">
              <span :class="$style.sideMeta">
                <UBadge label="更新前" color="error" variant="soft" size="xs" />
                <span :class="$style.sideIndex">#{{ index + 1 }}</span>
              </span>
              <span :class="$style.changedList" :title="`变更列：${pair.changedText}`">变更列：{{ pair.changedText }}</span>
            </td>
            <td
              v-for="column in columns"
              :key="column"
              :class="pkCols.includes(column) ? $style.mono : undefined"
              :data-changed="pair.changed.has(column) || undefined"
            >
              <span :class="$style.cellText" :title="toCellText(pair.update.before[column])">
                <template v-if="toCellText(pair.update.before[column])">{{ toCellText(pair.update.before[column]) }}</template>
                <span v-else :class="$style.dim">—</span>
              </span>
            </td>
          </tr>
          <tr data-side="after">
            <td :class="$style.compareCol">
              <UBadge label="更新后" color="success" variant="soft" size="xs" />
            </td>
            <td
              v-for="column in columns"
              :key="column"
              :class="pkCols.includes(column) ? $style.mono : undefined"
              :data-changed="pair.changed.has(column) || undefined"
            >
              <span :class="$style.cellText" :title="toCellText(pair.update.after[column])">
                <template v-if="toCellText(pair.update.after[column])">{{ toCellText(pair.update.after[column]) }}</template>
                <span v-else :class="$style.dim">—</span>
              </span>
              <span v-if="pair.changed.has(column)" :class="$style.changedMark">已变更</span>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style module src="../grid.module.css"></style>
