<script setup lang="ts">
import { computed } from 'vue'
import type { TreeItem } from '@nuxt/ui'
import type { InstanceCatalog } from '@/interfaces/ontology/model'
import { formatNumber } from '../../instance-format'
import { formatTypeParam, linkEndpointsLabel, typeLabel, type TypeSelection } from '../../instance-browser'

defineOptions({ name: 'InstanceTypeCatalog' })

const props = defineProps<{
  catalog: InstanceCatalog
  selection: TypeSelection | null
}>()

const emit = defineEmits<{
  select: [selection: TypeSelection]
}>()

// 不用 TreeItem 的 slot 字段：设了它，UTree 只会去找 `type-label` 这类按 slot 派生的插槽名，
// 统一的 item-label 就不再生效。分组与叶子用一个自己的标记区分。
interface GroupItem extends TreeItem {
  key: string
  node: 'group'
  count: number
  children: TypeItem[]
}

interface TypeItem extends TreeItem {
  key: string
  node: 'type'
  count: number
  selection: TypeSelection
  /** 关系叶子悬停时显示关系名。 */
  hint?: string
}

type CatalogTreeItem = GroupItem | TypeItem

const items = computed<CatalogTreeItem[]>(() => [
  {
    key: 'group:object',
    label: '对象实体',
    icon: 'i-lucide-box',
    node: 'group',
    defaultExpanded: true,
    count: props.catalog.objectTypes.length,
    children: props.catalog.objectTypes.map((item) => ({
      key: `object:${item.id}`,
      label: typeLabel(item),
      node: 'type',
      count: item.instanceCount,
      selection: { kind: 'object', id: item.id },
    })),
  },
  {
    key: 'group:link',
    label: '实体关系',
    icon: 'i-lucide-link-2',
    node: 'group',
    defaultExpanded: true,
    count: props.catalog.linkTypes.length,
    children: props.catalog.linkTypes.map((item) => ({
      key: `link:${item.id}`,
      label: linkEndpointsLabel(props.catalog, item),
      node: 'type',
      count: item.instanceCount,
      hint: typeLabel(item),
      selection: { kind: 'link', id: item.id },
    })),
  },
])

const selectedItem = computed(() => {
  if (!props.selection) return undefined
  const key = formatTypeParam(props.selection)
  return items.value.flatMap((group) => (group as GroupItem).children).find((item) => item.key === key)
})

function getKey(item: TreeItem): string {
  return (item as CatalogTreeItem).key
}

// 分组节点只负责展开收起；受控 model-value 不接收分组，选中态保持在当前类型上
function onUpdate(item: TreeItem | undefined) {
  const selection = (item as CatalogTreeItem | undefined)?.selection
  if (selection) emit('select', selection)
}
</script>

<template>
  <UTree
    :items="items"
    :model-value="selectedItem"
    :get-key="getKey"
    color="neutral"
    :class="$style.tree"
    @update:model-value="onUpdate"
  >
    <template #item-label="{ item }">
      <span v-if="item.node === 'group'" :class="$style.groupLabel">
        {{ item.label }}
        <span :class="$style.groupCount">{{ item.count }} 类</span>
      </span>
      <span v-else :class="$style.typeLabel" :title="item.hint ?? item.label">{{ item.label }}</span>
    </template>
    <template #item-trailing="{ item }">
      <span v-if="item.node === 'type'" :class="$style.typeCount">{{ formatNumber(item.count) }}</span>
    </template>
  </UTree>
</template>

<style module>
.tree {
  min-width: 0;
}

.groupLabel {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-sm);
  color: var(--text-primary);
  font-weight: 600;
}

.groupCount {
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-weight: 400;
}

.typeLabel {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.typeCount {
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}
</style>
