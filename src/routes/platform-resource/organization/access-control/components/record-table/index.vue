<script setup lang="ts">
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'
import { computed, useCssModule } from 'vue'
import { ResourceTable } from '@/components'
import type { AccessData, AccessRecord, AccessSection } from '@/interfaces/access-control'
import { accessSections, statusColors, type RecordAction } from '../../catalog'
import { columnLabels, recordColumns, recordStatus, requiredReviews, statusLabel, subjectName } from '../../model'

defineOptions({ name: 'AccessRecordTable' })

const props = defineProps<{
  section: AccessSection
  rows: AccessRecord[]
  activeId: string | null
  data: AccessData
  now: number
  hasFilters: boolean
  operations: (record: AccessRecord) => RecordAction[]
}>()
const selected = defineModel<string[]>('selected', { required: true })
const emit = defineEmits<{ open: [record: AccessRecord]; clear: [] }>()
const styles = useCssModule()
const columns = computed<TableColumn<AccessRecord>[]>(() => [
  { id: 'name', header: accessSections[props.section].title },
  ...columnLabels[props.section].map((label, index) => ({
    id: `field${index}`,
    header: label,
    accessorFn: (record: AccessRecord) => recordColumns(record, props.data)[index],
    meta: { class: { th: `${styles.wideCell} ${index === 1 ? styles.detailCell : ''}`, td: styles.wideCell } },
  })),
  { id: 'status', header: '状态', meta: { class: { th: styles.statusCell } } },
  { id: 'actions', header: '操作', meta: { class: { th: styles.actionCell, td: styles.actionCell } } },
])

function menuItems(record: AccessRecord): DropdownMenuItem[][] {
  const operations = props.operations(record).map(action => ({ label: action.label, icon: action.icon, color: action.color, onSelect: action.run }))
  return [[{ label: '查看详情', icon: 'i-lucide-panel-right-open', onSelect: () => emit('open', record) }], operations].filter(group => group.length)
}
</script>

<template>
  <ResourceTable
    v-model:selected="selected"
    :data="rows"
    :columns="columns"
    :row-key="(row: AccessRecord) => row.id"
    :active-id="activeId"
    :table-class="styles.table"
    :pin-actions="false"
    :empty-mode="hasFilters ? 'filtered' : 'never'"
    :resource-name="accessSections[section].title"
    selectable
    @select="emit('open', $event)"
    @clear-filters="emit('clear')"
  >
    <template #name-cell="{ row }">
      <button type="button" :class="styles.identity" @click.stop="emit('open', row.original)">
        <span :class="styles.identityIcon"><UIcon :name="accessSections[section].icon" /></span>
        <span :class="styles.identityText">
          <strong :title="row.original.name">{{ row.original.name }}</strong>
          <small :title="row.original.kind === 'requests' ? subjectName(row.original.requesterId) : row.original.id">
            {{ row.original.kind === 'requests' ? `${subjectName(row.original.requesterId)} · ${row.original.id}` : row.original.id }}
          </small>
        </span>
      </button>
    </template>
    <template #field0-cell="{ row }">
      <UBadge v-if="row.original.kind === 'permissions'" :color="row.original.effect === 'allow' ? 'success' : 'error'" variant="subtle" size="sm">{{ row.original.effect === 'allow' ? '允许' : '拒绝' }}</UBadge>
      <span v-else>{{ recordColumns(row.original, data)[0] }}</span>
    </template>
    <template #status-cell="{ row }">
      <div :class="styles.status">
        <UBadge :color="statusColors[recordStatus(row.original, now)]" variant="subtle" size="sm">{{ statusLabel(row.original, now) }}</UBadge>
        <UBadge v-if="row.original.kind === 'requests' && requiredReviews(row.original) > 1" color="warning" variant="outline" size="sm" :class="styles.risk">高风险</UBadge>
      </div>
    </template>
    <template #actions-cell="{ row }">
      <div :class="styles.rowActions" @click.stop>
        <UDropdownMenu :items="menuItems(row.original)" :content="{ align: 'end' }">
          <UButton :aria-label="`${row.original.name} 更多操作`" icon="i-lucide-ellipsis" color="neutral" variant="ghost" size="sm" square />
        </UDropdownMenu>
      </div>
    </template>
  </ResourceTable>
</template>

<style module src="./index.module.css"></style>
