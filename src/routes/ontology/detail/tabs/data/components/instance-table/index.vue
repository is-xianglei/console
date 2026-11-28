<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { TableColumn, TableRow } from '@nuxt/ui'
import { RelativeTime } from '@/components'
import type { CatalogLinkType, EndpointSummary, InstanceCatalog, LinkRow, ObjectRow } from '@/interfaces/ontology/model'
import InstanceValue from '../instance-value/index.vue'
import { cellValue, objectTypeName, type DataColumn, type InstanceKind } from '../../instance-browser'
import { instanceSourceLabel } from '../../instance-format'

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

const sourceTypeName = computed(() => objectTypeName(props.catalog, props.linkType?.sourceObjectTypeId ?? ''))
const targetTypeName = computed(() => objectTypeName(props.catalog, props.linkType?.targetObjectTypeId ?? ''))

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
  return 'updatedAt' in row
}

function asLink(row: Row): LinkRow {
  return row as LinkRow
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
    <template v-for="item in propertyColumns" :key="item.headerSlot" #[item.headerSlot]>
      <span :class="$style.header" :title="`${item.column.name}${item.column.type ? ` · ${item.column.type}` : ''}`">
        {{ item.column.label }}
        <UTooltip v-if="item.column.primary" text="主键">
          <UIcon name="i-lucide-key-round" :class="$style.marker" />
        </UTooltip>
        <span v-if="item.column.primary" class="sr-only">主键</span>
        <span v-else-if="item.column.required" :class="$style.required" aria-label="必填">*</span>
        <UTooltip v-if="item.column.computed" text="派生属性">
          <UIcon name="i-lucide-sigma" :class="$style.marker" />
        </UTooltip>
        <span v-if="item.column.computed" class="sr-only">派生属性</span>
      </span>
    </template>

    <template v-for="item in propertyColumns" :key="item.cellSlot" #[item.cellSlot]="{ row }">
      <InstanceValue :value="cellValue(row.original, item.column)" :type="item.column.type" />
    </template>

    <template #sourceEnd-header>
      <span :class="$style.header">源端<span :class="$style.endpointType">{{ sourceTypeName }}</span></span>
    </template>
    <template #targetEnd-header>
      <span :class="$style.header">目标端<span :class="$style.endpointType">{{ targetTypeName }}</span></span>
    </template>

    <template #sourceEnd-cell="{ row }">
      <UButton
        v-if="asLink(row.original).sourceObject"
        :label="asLink(row.original).sourceObject!.label"
        trailing-icon="i-lucide-arrow-up-right"
        color="neutral"
        variant="link"
        size="sm"
        :class="$style.endpoint"
        :aria-label="`在${sourceTypeName}中查看 ${asLink(row.original).sourceObject!.label}`"
        @click="emit('jump', asLink(row.original).sourceObject!)"
      />
      <span v-else :class="$style.muted">端点实例不可用</span>
    </template>
    <template #targetEnd-cell="{ row }">
      <UButton
        v-if="asLink(row.original).targetObject"
        :label="asLink(row.original).targetObject!.label"
        trailing-icon="i-lucide-arrow-up-right"
        color="neutral"
        variant="link"
        size="sm"
        :class="$style.endpoint"
        :aria-label="`在${targetTypeName}中查看 ${asLink(row.original).targetObject!.label}`"
        @click="emit('jump', asLink(row.original).targetObject!)"
      />
      <span v-else :class="$style.muted">端点实例不可用</span>
    </template>

    <template #source-cell="{ row }">
      <span :class="$style.secondary">{{ isObjectRow(row.original) ? instanceSourceLabel(row.original.source) : '—' }}</span>
    </template>
    <template #createdAt-cell="{ row }">
      <RelativeTime :value="row.original.createdAt ?? null" />
    </template>
    <template #updatedAt-cell="{ row }">
      <RelativeTime :value="isObjectRow(row.original) ? row.original.updatedAt : null" />
    </template>
  </UTable>
</template>

<style module src="./index.module.css"></style>
