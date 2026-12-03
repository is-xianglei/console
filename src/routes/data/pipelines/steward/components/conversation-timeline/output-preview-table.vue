<script setup lang="ts">
import { computed } from 'vue'
import type { StewardTablePreview } from '@/interfaces/data-integration/model'
import FileRefActions from '../../../components/file-ref-actions/index.vue'
import { previewCells, previewFootnote, previewHasRows, previewMetaText } from '../../steward-model'

/**
 * 工具步骤里的输出样例表（照参考）：表头带节点与行列统计、敏感字段已隐藏徽标；首列行号、表头吸顶、最大高 320px；
 * 空值显示「空」，布尔为是 / 否，含文件引用的格渲染附件卡（每格最多 6 个）；底部说明截断与缺失字段。
 */
defineOptions({ name: 'StewardOutputPreviewTable' })

const props = defineProps<{
  preview: StewardTablePreview
}>()

const hasRows = computed(() => previewHasRows(props.preview))
const cells = computed(() => (hasRows.value ? previewCells(props.preview) : []))
const meta = computed(() => previewMetaText(props.preview))
const footnote = computed(() => previewFootnote(props.preview))
</script>

<template>
  <div :class="$style.preview">
    <div :class="$style.previewHead">
      <div :class="$style.previewTitle">
        <UIcon name="i-lucide-table-2" />
        <span :class="$style.previewTitleText">{{ preview.title || '输出样例' }}</span>
      </div>
      <span :class="$style.previewMeta">{{ meta }}</span>
      <UBadge v-if="preview.redactedColumns.length > 0" label="敏感字段已隐藏" icon="i-lucide-shield-check" color="success" variant="outline" size="xs" :class="$style.redacted" />
    </div>

    <div v-if="hasRows" :class="$style.previewScroll">
      <table :class="$style.previewTable">
        <thead>
          <tr>
            <th :class="$style.indexCell">#</th>
            <th v-for="column in preview.columns" :key="column">{{ column }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rowIndex) in cells" :key="rowIndex">
            <td :class="$style.indexCell">{{ rowIndex + 1 }}</td>
            <td v-for="(cell, columnIndex) in row" :key="preview.columns[columnIndex]">
              <div v-if="cell.kind === 'files'" :class="$style.cellFiles">
                <FileRefActions v-for="file in cell.files" :key="file.id" :file="file" />
                <span v-if="cell.more > 0" :class="$style.cellMore">另有 {{ cell.more }} 个附件</span>
              </div>
              <span v-else-if="cell.kind === 'empty'" :class="$style.cellEmpty">空</span>
              <span v-else-if="cell.kind === 'boolean'" :class="cell.value ? $style.cellYes : $style.cellNo">{{ cell.value ? '是' : '否' }}</span>
              <span v-else :class="$style.cellText" :title="cell.text">{{ cell.text }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else :class="$style.previewEmpty">最近一次执行没有产生可展示的行数据</div>

    <div v-if="footnote" :class="$style.previewFoot">{{ footnote }}</div>
  </div>
</template>

<style module src="./timeline.module.css"></style>
