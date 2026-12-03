<script setup lang="ts">
import { computed, useCssModule } from 'vue'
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
  /** 第二行的英文编码；关系是「关系名 · 编码」（显示名与编码相同时只写编码）。 */
  code: string
}

type CatalogTreeItem = GroupItem | TypeItem

const styles = useCssModule()

// 组色写在组的 li 上（子项列表在它里面），组头图标和计数一起取用
const items = computed<CatalogTreeItem[]>(() => [
  {
    key: 'group:object',
    label: '对象实体',
    icon: 'i-lucide-box',
    node: 'group',
    defaultExpanded: true,
    count: props.catalog.object_types.length,
    ui: { item: styles.toneObject, linkLeadingIcon: 'text-(--tone)' },
    children: props.catalog.object_types.map((item) => ({
      key: `object:${item.id}`,
      label: typeLabel(item),
      node: 'type',
      count: item.instance_count,
      code: item.name,
      selection: { kind: 'object', id: item.id },
    })),
  },
  {
    key: 'group:link',
    label: '实体关系',
    icon: 'i-lucide-link-2',
    node: 'group',
    defaultExpanded: true,
    count: props.catalog.link_types.length,
    ui: { item: styles.toneLink, linkLeadingIcon: 'text-(--tone)' },
    children: props.catalog.link_types.map((item) => ({
      key: `link:${item.id}`,
      label: linkEndpointsLabel(props.catalog, item),
      node: 'type',
      count: item.instance_count,
      code: typeLabel(item) === item.name ? item.name : `${typeLabel(item)} · ${item.name}`,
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

// 分组节点只负责展开收起；受控 model-value 不接收分组，选中态保持在当前类型上。
// 用逐项的 select 事件而不是 update:model-value：再点当前类型时后者给的是「取消选中」，
// 而参考在这时要重置页码、搜索和过滤，需要照样把这个类型报上去；replace 让再点不会取消高亮
function onSelect(event: Event, item: TreeItem) {
  const selection = (item as CatalogTreeItem).selection
  // 分组只展开收起，不抢走当前类型的选中态
  if (!selection) {
    event.preventDefault()
    return
  }
  emit('select', selection)
}
</script>

<template>
  <UTree
    :items="items"
    :model-value="selectedItem"
    :get-key="getKey"
    color="neutral"
    selection-behavior="replace"
    :class="$style.tree"
    :on-select="onSelect"
  >
    <!-- 对象实体、实体关系两组按语义着色（照参考）：对象用信息色，关系用紫色 -->
    <template #item-label="{ item }">
      <span v-if="item.node === 'group'" :class="$style.groupLabel">
        {{ item.label }}
        <span :class="$style.count" title="类型数量">{{ item.count }} 类</span>
      </span>
      <span v-else :class="$style.typeText">
        <span :class="$style.typeLabel" :title="item.label">{{ item.label }}</span>
        <span :class="$style.typeCode" :title="item.code">{{ item.code }}</span>
      </span>
    </template>
    <template #item-trailing="{ item }">
      <span v-if="item.node === 'type'" :class="$style.count" title="实例数量">{{ formatNumber(item.count) }}</span>
    </template>
  </UTree>
  <p v-if="!catalog.object_types.length && !catalog.link_types.length" :class="$style.empty">暂无实体模型</p>
</template>

<style module>
.tree {
  min-width: 0;
}

.toneObject {
  --tone: var(--status-info);
}

.toneLink {
  --tone: var(--status-think);
}

.empty {
  margin: 0;
  padding: var(--space-xl) var(--space-md);
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-align: center;
}

.groupLabel {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  color: var(--text-primary);
  font-weight: 600;
}

/* 树项是 button，默认文字居中；两行宽度不同会错开，这里改回左对齐 */
.typeText {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
  text-align: start;
}

.typeLabel,
.typeCode {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.typeCode {
  color: var(--text-dim);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
}

/* 类型数、实例数：组的语义色底 */
.count {
  display: inline-flex;
  min-width: 24px;
  justify-content: center;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--tone) 14%, transparent);
  color: var(--tone);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  line-height: 18px;
}
</style>
