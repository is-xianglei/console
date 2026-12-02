<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { TableColumn, TableRow } from '@nuxt/ui'
import type { CatalogLinkType, EndpointSummary, InstanceCatalog, LinkRow, ObjectRow } from '@/interfaces/ontology/model'
import InstanceValue from '../instance-value/index.vue'
import SourceChip from '../source-chip/index.vue'
import { cellValue, objectTypeName, type DataColumn, type InstanceKind } from '../../instance-browser'
import { formatInstanceDateTime } from '../../instance-format'

defineOptions({ name: 'InstanceTable' })

type Row = ObjectRow | LinkRow

const props = withDefaults(defineProps<{
  kind: InstanceKind
  rows: Row[]
  columns: DataColumn[]
  catalog: InstanceCatalog
  linkType?: CatalogLinkType | null
}>(), {
  linkType: null,
})

const emit = defineEmits<{
  open: [row: ObjectRow]
  jump: [endpoint: EndpointSummary]
}>()

const styles = useCssModule()

interface PropertyColumn {
  id: string
  column: DataColumn
  headerSlot: string
  cellSlot: string
}

const propertyColumns = computed<PropertyColumn[]>(() => props.columns.map((column) => {
  const id = `p:${column.name}`
  return { id, column, headerSlot: `${id}-header`, cellSlot: `${id}-cell` }
}))

const SYSTEM_COLUMNS = [
  { id: 'source', headerSlot: 'source-header', label: '来源', name: 'source', type: 'string' },
  { id: 'createdAt', headerSlot: 'createdAt-header', label: '创建时间', name: 'created_at', type: 'datetime' },
  { id: 'updatedAt', headerSlot: 'updatedAt-header', label: '更新时间', name: 'updated_at', type: 'datetime' },
] as const

// 关系表只有创建时间一列系统列
const systemColumns = computed(() => (props.kind === 'object' ? SYSTEM_COLUMNS : SYSTEM_COLUMNS.filter((item) => item.id === 'createdAt')))

const sourceTypeName = computed(() => objectTypeName(props.catalog, props.linkType?.source_object_type_id ?? ''))
const targetTypeName = computed(() => objectTypeName(props.catalog, props.linkType?.target_object_type_id ?? ''))

const tableColumns = computed<TableColumn<Row>[]>(() => {
  const meta = (className: string) => ({ class: { th: className, td: className } })
  const properties = propertyColumns.value.map(({ id, column }) => ({ id, header: column.label, meta: meta(styles.valueCell!) }))
  if (props.kind === 'object') {
    return [
      ...properties,
      { id: 'source', header: '来源', meta: meta(styles.sourceCell!) },
      { id: 'createdAt', header: '创建时间', meta: meta(styles.timeCell!) },
      { id: 'updatedAt', header: '更新时间', meta: meta(styles.timeCell!) },
    ]
  }
  return [
    { id: 'sourceEnd', header: '源端', meta: meta(styles.endpointCell!) },
    { id: 'targetEnd', header: '目标端', meta: meta(styles.endpointCell!) },
    ...properties,
    { id: 'createdAt', header: '创建时间', meta: meta(styles.timeCell!) },
  ]
})

// 首列固定：对象是主键（列已按主键优先排好），关系是源端
const columnPinning = computed(() => ({ left: tableColumns.value[0]?.id ? [tableColumns.value[0].id] : [], right: [] }))

function isObjectRow(row: Row): row is ObjectRow {
  return 'updated_at' in row
}

function asLink(row: Row): LinkRow {
  return row as LinkRow
}

/** 照参考显示绝对时间 YYYY-MM-DD HH:mm:ss。 */
function timeText(value: string | null | undefined): string {
  return value ? formatInstanceDateTime(value) : '—'
}

function onSelect(_event: Event, row: TableRow<Row>) {
  if (isObjectRow(row.original)) emit('open', row.original)
}
</script>

<template>
  <UTable
    :data="rows"
    :columns="tableColumns"
    :column-pinning="columnPinning"
    :get-row-id="(row: Row) => row.id"
    :on-select="kind === 'object' ? onSelect : undefined"
    :class="$style.table"
  >
    <!-- 表头两行（照参考）：中文名加主键/非空/派生/运行字段徽标，下面是等宽的「name · type」 -->
    <template v-for="item in propertyColumns" :key="item.headerSlot" #[item.headerSlot]>
      <span :class="$style.header">
        <span :class="$style.headerLine">
          <span>{{ item.column.label }}</span>
          <span v-if="item.column.primary" :class="$style.tag" data-tone="warning" title="主键字段">
            <UIcon name="i-lucide-key-round" :class="$style.tagIcon" />PK
          </span>
          <span v-else-if="item.column.required" :class="$style.tag" data-tone="error" title="非空字段">非空</span>
          <span v-if="item.column.computed" :class="$style.tag" data-tone="think">派生</span>
          <span v-if="item.column.runtime" :class="$style.tag" data-tone="neutral">运行字段</span>
        </span>
        <span :class="$style.headerMeta">{{ item.column.name }}<template v-if="item.column.type"> · {{ item.column.type }}</template></span>
      </span>
    </template>

    <template v-for="item in propertyColumns" :key="item.cellSlot" #[item.cellSlot]="{ row }">
      <InstanceValue :value="cellValue(row.original, item.column)" :type="item.column.type" />
    </template>

    <template #sourceEnd-header>
      <span :class="$style.headerLine">
        <span :class="$style.endTag" data-tone="info">源端</span>
        <span :class="$style.endpointType">{{ sourceTypeName }}</span>
      </span>
    </template>
    <template #targetEnd-header>
      <span :class="$style.headerLine">
        <span :class="$style.endTag" data-tone="think">目标端</span>
        <span :class="$style.endpointType">{{ targetTypeName }}</span>
      </span>
    </template>
    <!-- 系统列：平台写入侧自动记录的溯源字段，表头沿用业务列的两行格式，徽标是「系统」 -->
    <template v-for="item in systemColumns" :key="item.headerSlot" #[item.headerSlot]>
      <span :class="$style.header">
        <span :class="$style.headerLine">
          <span>{{ item.label }}</span>
          <span :class="$style.tag" data-tone="primary" title="平台自动记录的系统字段">系统</span>
        </span>
        <span :class="$style.headerMeta">{{ item.name }} · {{ item.type }}</span>
      </span>
    </template>

    <template #sourceEnd-cell="{ row }">
      <UButton
        v-if="asLink(row.original).source_object"
        :label="asLink(row.original).source_object!.label"
        trailing-icon="i-lucide-arrow-up-right"
        color="neutral"
        variant="link"
        size="sm"
        :class="$style.endpoint"
        :aria-label="`在${sourceTypeName}中查看 ${asLink(row.original).source_object!.label}`"
        :title="`在「${sourceTypeName}」中定位该实例`"
        @click="emit('jump', asLink(row.original).source_object!)"
      />
      <span v-else :class="$style.muted">端点实例不可用</span>
    </template>
    <template #targetEnd-cell="{ row }">
      <UButton
        v-if="asLink(row.original).target_object"
        :label="asLink(row.original).target_object!.label"
        trailing-icon="i-lucide-arrow-up-right"
        color="neutral"
        variant="link"
        size="sm"
        :class="$style.endpoint"
        :aria-label="`在${targetTypeName}中查看 ${asLink(row.original).target_object!.label}`"
        :title="`在「${targetTypeName}」中定位该实例`"
        @click="emit('jump', asLink(row.original).target_object!)"
      />
      <span v-else :class="$style.muted">端点实例不可用</span>
    </template>

    <template #source-cell="{ row }">
      <SourceChip v-if="isObjectRow(row.original) && row.original.source" :source="row.original.source" />
      <span v-else :class="$style.muted">—</span>
    </template>
    <template #createdAt-cell="{ row }">
      <span :class="$style.time">{{ timeText(row.original.created_at) }}</span>
    </template>
    <template #updatedAt-cell="{ row }">
      <span :class="$style.time">{{ timeText(isObjectRow(row.original) ? row.original.updated_at : null) }}</span>
    </template>
  </UTable>
</template>

<style module src="./index.module.css"></style>
