<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { filterPeopleTree, type PeopleScope } from '@/hooks/usePeopleManager'
import type { DepartmentTreeResponse } from '@/interfaces/department/model'
import type { GroupResponse } from '@/interfaces/group/model'

defineOptions({ name: 'PeopleDirectory' })

const props = defineProps<{
  departments: DepartmentTreeResponse[]
  departmentsLoading: boolean
  groups: GroupResponse[]
  groupsLoading: boolean
  groupsError: string
  scope: PeopleScope | null
}>()
const emit = defineEmits<{
  select: [scope: PeopleScope | null]
  retry: []
}>()
const search = defineModel<string>('search', { required: true })

interface DepartmentItem {
  id: string
  label: string
  icon?: string
  children?: DepartmentItem[]
}

const query = computed(() => search.value.trim().toLowerCase())
const departmentItems = computed(() => {
  const nodes = query.value
    ? filterPeopleTree(props.departments, (node) => node.name.toLowerCase().includes(query.value))
    : props.departments
  return nodes.map(toTreeItem)
})
const groupItems = computed(() => props.groups.filter((group) => group.name.toLowerCase().includes(query.value)))
const selectedPath = computed(() => props.scope?.kind === 'department'
  ? findPath(departmentItems.value, props.scope.id)
  : [])
const expanded = ref<string[]>([])

watch(departmentItems, (items) => {
  expanded.value = branchIds(items, Boolean(query.value))
}, { immediate: true })
watch(selectedPath, (path) => {
  expanded.value = [...new Set([...expanded.value, ...path.slice(0, -1).map((item) => item.id)])]
}, { immediate: true })

function toTreeItem(node: DepartmentTreeResponse): DepartmentItem {
  const children = node.children?.map(toTreeItem)
  return { id: String(node.id), label: node.name, icon: children?.length ? undefined : 'i-lucide-building-2', children }
}

function findPath(items: DepartmentItem[], id: string): DepartmentItem[] {
  for (const item of items) {
    if (item.id === id) return [item]
    const path = findPath(item.children ?? [], id)
    if (path.length) return [item, ...path]
  }
  return []
}

function branchIds(items: DepartmentItem[], deep: boolean): string[] {
  return items.flatMap((item) => item.children?.length
    ? [item.id, ...(deep ? branchIds(item.children, deep) : [])]
    : [])
}

function isSelectedGroup(id: number) {
  return props.scope?.kind === 'group' && props.scope.id === String(id)
}
</script>

<template>
  <div :class="$style.directory">
    <UInput v-model="search" icon="i-lucide-search" placeholder="搜索部门或群组" aria-label="搜索部门或群组" :class="$style.search">
      <template v-if="search" #trailing>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square size="xs" aria-label="清空目录搜索" @click="search = ''" />
      </template>
    </UInput>

    <div :class="$style.body">
      <UButton
        label="全部人员"
        icon="i-lucide-users"
        :class="$style.scopeButton"
        :color="scope ? 'neutral' : 'primary'"
        :variant="scope ? 'ghost' : 'soft'"
        :aria-pressed="!scope"
        @click="emit('select', null)"
      />

      <section :class="$style.section" aria-label="组织机构">
        <h3 :class="$style.heading">组织机构</h3>
        <UTree
          v-if="departmentItems.length"
          v-model:expanded="expanded"
          :as="{ link: 'div' }"
          :items="departmentItems"
          :get-key="(item: DepartmentItem) => item.id"
          :model-value="selectedPath.at(-1)"
          :on-select="(event, item) => { event.preventDefault(); emit('select', { kind: 'department', id: item.id }) }"
          :on-toggle="(event) => { if (event.detail.originalEvent.type === 'click') event.preventDefault() }"
          :ui="{ link: $style.treeItem }"
          aria-label="部门树"
        >
          <template #item-trailing="{ item, expanded: isExpanded, handleToggle }">
            <UButton
              v-if="item.children?.length"
              :icon="isExpanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
              :aria-label="`${isExpanded ? '收起' : '展开'}${item.label}`"
              color="neutral"
              variant="ghost"
              size="xs"
              square
              tabindex="-1"
              @click.stop="handleToggle()"
            />
          </template>
        </UTree>
        <p v-else :class="$style.empty">{{ departmentsLoading ? '正在加载部门…' : (query ? '未找到匹配部门' : '暂无部门') }}</p>
      </section>

      <section :class="$style.section" aria-label="群组">
        <h3 :class="$style.heading">群组</h3>
        <div v-if="groupsError" :class="$style.empty">
          {{ groupsError }}
          <UButton label="重试" variant="link" size="xs" @click="emit('retry')" />
        </div>
        <p v-else-if="!groupItems.length" :class="$style.empty">{{ groupsLoading ? '正在加载群组…' : (query ? '未找到匹配群组' : '暂无群组') }}</p>
        <ul v-else :class="$style.groupList">
          <li v-for="group in groupItems" :key="group.id">
            <UButton
              :label="group.name"
              :title="group.name"
              icon="i-lucide-users-round"
              :class="$style.scopeButton"
              :ui="{ label: $style.groupLabel }"
              :color="isSelectedGroup(group.id) ? 'primary' : 'neutral'"
              :variant="isSelectedGroup(group.id) ? 'soft' : 'ghost'"
              :aria-pressed="isSelectedGroup(group.id)"
              @click="emit('select', { kind: 'group', id: String(group.id) })"
            />
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
