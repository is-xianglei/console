<script setup lang="ts">
import { computed } from 'vue'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { GovernanceResource } from '@/constants/governance'
import { pages, recordColumns, recordStatus } from '../../catalog'
import type { GovernanceRecord } from '../../types'
import styles from './index.module.css'

defineOptions({ name: 'GovernanceRecordTable' })

const props = defineProps<{
  resource: GovernanceResource
  records: GovernanceRecord[]
  selected: Set<string>
  filtered: boolean
}>()
const emit = defineEmits<{
  open: [id: string]
  select: [id: string, checked: boolean]
  selectAll: [checked: boolean]
  clearFilters: []
  duplicate: [record: GovernanceRecord]
}>()

const page = computed(() => pages[props.resource])
const checkAll = computed(() => {
  const count = props.records.filter((record) => props.selected.has(record.id)).length
  if (!count) return false
  return count === props.records.length ? true : 'indeterminate'
})
const displayRows = computed(() => props.records.map((record) => ({
  record,
  columns: recordColumns(record),
  status: recordStatus(record),
})))

function menuItems(record: GovernanceRecord): DropdownMenuItem[] {
  return [
    { label: '查看详情', icon: 'i-lucide-panel-right-open', onSelect: () => emit('open', record.id) },
    { label: '复制为草稿', icon: 'i-lucide-copy', onSelect: () => emit('duplicate', record) },
  ]
}
</script>

<template>
  <div v-if="records.length" :class="styles.tableRegion">
    <table :class="styles.table" :aria-label="page.listTitle">
      <thead>
        <tr>
          <th scope="col" :class="styles.checkCell">
            <UCheckbox :model-value="checkAll" aria-label="选择当前列表所有记录" @update:model-value="emit('selectAll', $event === true)" />
          </th>
          <th scope="col" :class="styles.titleCell">名称</th>
          <th v-for="(column, index) in page.columns" :key="column" scope="col" :class="[styles.dataCell, styles[`column${index}`]]">{{ column }}</th>
          <th scope="col" :class="styles.statusCell">{{ page.statusLabel }}</th>
          <th scope="col" :class="styles.actionCell"><span class="sr-only">操作</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ record, columns, status } in displayRows" :key="record.id" :class="{ [styles.selected]: selected.has(record.id) }" @click="emit('open', record.id)">
          <td :class="styles.checkCell" @click.stop>
            <UCheckbox :model-value="selected.has(record.id)" :aria-label="`选择 ${record.name}`" @update:model-value="emit('select', record.id, $event === true)" />
          </td>
          <td :class="styles.titleCell">
            <button type="button" :class="styles.recordName" aria-haspopup="dialog" @click.stop="emit('open', record.id)">
              <strong>{{ record.name }}</strong>
              <small>{{ record.id }}</small>
            </button>
          </td>
          <td v-for="(value, index) in columns" :key="index" :class="[styles.dataCell, styles[`column${index}`]]">{{ value }}</td>
          <td :class="styles.statusCell"><UBadge :color="status.color" :label="status.label" variant="subtle" size="xs" /></td>
          <td :class="styles.actionCell" @click.stop>
            <UDropdownMenu v-if="record.kind === 'policies'" :items="menuItems(record)" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" square :aria-label="`${record.name} 更多操作`" />
            </UDropdownMenu>
            <UButton v-else icon="i-lucide-arrow-up-right" variant="ghost" color="neutral" square :aria-label="`查看 ${record.name}`" aria-haspopup="dialog" @click="emit('open', record.id)" />
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <UEmpty
    v-else
    :icon="filtered ? 'i-lucide-search-x' : 'i-lucide-inbox'"
    :title="filtered ? '没有符合筛选条件的记录' : '暂无记录'"
    :description="filtered ? '试试其他关键词或清除筛选条件。' : undefined"
    variant="naked"
    :class="styles.empty"
  >
    <template v-if="filtered" #actions>
      <UButton label="清除筛选" color="primary" variant="soft" @click="emit('clearFilters')" />
    </template>
  </UEmpty>
</template>
