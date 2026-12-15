<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { computed, onMounted, ref, useCssModule, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { FilterPanel, ListCard, ResourcePagination, ResourceTable } from '@/components'
import PeopleDirectory from '../components/people-directory/index.vue'
import PersonFormModal from '../components/person-form-modal/index.vue'
import { usePeopleManager, USER_LIST_LIMIT, type PeopleScope, type PersonRow } from '@/hooks/usePeopleManager'
import { useHighlightFromQuery } from '@/hooks/useSaveFeedback'
import { useAuthStore } from '@/stores/auth'
import { SELECT_NONE_VALUE } from '@/hooks/useOrganizationSupport'

defineOptions({ name: 'PeopleResourceList' })

const TREE_COLLAPSED_KEY = 'console.list.people.treeCollapsed'
const styles = useCssModule()
const manager = usePeopleManager({ includeGroups: true })
const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()
const directoryOpen = ref(false)
const directoryCollapsed = ref(false)
const directorySearch = ref('')

onMounted(() => {
  if (typeof localStorage !== 'undefined') {
    directoryCollapsed.value = localStorage.getItem(TREE_COLLAPSED_KEY) === '1'
  }
})

const highlight = useHighlightFromQuery()
/** 批量删除目标（弹窗打开后的集合快照，避免确认时直接读 selectedIds）。 */
const batchTargets = ref<PersonRow[]>([])

const membershipOptions = [
  { value: 'all', label: '全部' },
  { value: 'member', label: '工作区成员' },
  { value: 'admin', label: '管理员' },
  { value: 'non-member', label: '非成员' },
] as { value: 'all' | 'member' | 'admin' | 'non-member'; label: string }[]

const departmentFilterOptions = computed(() => [
  { value: SELECT_NONE_VALUE, label: '全部部门' },
  ...manager.departmentOptions.value.filter((option) => option.value !== SELECT_NONE_VALUE),
])

/** 列宽由 table-baseline.module.css 的语义列类给出（col-name / col-status / col-time /
 * col-actions 随 ../shared 的 @import 进入本页），其余未标注的列自动分摊剩余宽度。 */
const columns: TableColumn<PersonRow>[] = [
  { id: 'name', header: '人员', meta: { class: { th: styles['col-name'], td: styles['col-name'] } } },
  { id: 'account', header: '账号' },
  { id: 'department', header: '部门' },
  { id: 'phone', header: '手机' },
  { id: 'state', header: '状态', meta: { class: { th: styles['col-status'], td: styles['col-status'] } } },
  { id: 'createdAt', header: '创建时间', meta: { class: { th: styles['col-time'], td: styles['col-time'] } } },
  { id: 'actions', header: '操作', meta: { class: { th: styles['col-actions'], td: styles['col-actions'] } } },
]

const workspaceId = computed(() => authStore.currentWorkspaceId ?? authStore.currentWorkspace?.id ?? null)
const deleteTitle = computed(() => {
  const target = manager.pendingDelete.value
  return target ? `删除用户「${target.full_name || target.username}」？` : '删除用户？'
})
const directoryProps = computed(() => ({
  departments: manager.departmentTree.value,
  departmentsLoading: manager.departmentsLoading.value,
  groups: manager.groups.value,
  groupsLoading: manager.groupsLoading.value,
  groupsError: manager.groupsError.value,
  scope: manager.scope.value,
}))
const listTitle = computed(() => {
  const scope = manager.scope.value
  if (!scope) return '人员'
  if (scope.kind === 'group') {
    const group = manager.groups.value.find((item) => String(item.id) === scope.id)
    return `人员 · ${group?.name ?? '群组'}`
  }
  const department = manager.departmentOptions.value.find((item) => item.value === scope.id)
  return `人员 · ${department?.label ?? '部门'}`
})
const hasFilters = computed(() => Boolean(
  manager.scope.value || manager.state.keyword.trim() || manager.state.membership !== 'all',
))
const emptyState = computed(() => {
  if (manager.loading.value) return { title: '正在加载人员', description: '正在读取当前范围的人员。' }
  if (manager.groupMembersError.value) return { title: '无法加载群组成员', description: manager.groupMembersError.value }
  if (hasFilters.value) {
    return { title: '没有匹配的人员', description: '请选择其他部门或群组，或调整筛选条件。' }
  }
  return { title: '暂无人员', description: '创建用户或邀请成员加入当前工作区。' }
})

function personName(item: PersonRow) {
  return item.full_name || item.username
}

const formOpen = ref(false)
const formUserId = ref<number | null>(null)

function goToCreate() {
  formUserId.value = null
  formOpen.value = true
}

function goToDetail(item: PersonRow) {
  void router.push({ name: 'person-detail', params: { id: String(item.id) } })
}

function goToEdit(item: PersonRow) {
  formUserId.value = item.id
  formOpen.value = true
}

/** 保存成功（或已创建但放弃邀请）：重拉 users + 工作区成员；保留当前 query 只合并 highlight。 */
function onSaved(id: number) {
  void manager.refresh()
  void router.replace({ query: { ...route.query, highlight: String(id) } })
}

async function onRefresh() {
  await manager.loadAll(workspaceId.value)
  if (!manager.loadingError.value && !manager.groupsError.value && !manager.groupMembersError.value) {
    manager.showToast('人员目录已刷新')
  }
}

function onApplyFilters() {
  void manager.loadAll(workspaceId.value)
}

function onResetFilters() {
  manager.clearFilters()
}

function onScopeSelect(scope: PeopleScope | null) {
  manager.selectScope(scope)
  directoryOpen.value = false
}

function toggleDirectory() {
  directoryCollapsed.value = !directoryCollapsed.value
  if (typeof localStorage !== 'undefined') {
    if (directoryCollapsed.value) localStorage.setItem(TREE_COLLAPSED_KEY, '1')
    else localStorage.removeItem(TREE_COLLAPSED_KEY)
  }
}

/** 批量删除：选中集合快照（已剔除自己），供确认弹窗渲染人数与姓名。 */
function requestBatchDelete() {
  batchTargets.value = manager.selectedPeople()
}

function onBatchDeleteConfirm() {
  void manager.deleteSelected().then(() => {
    batchTargets.value = []
  })
}

function onPage(page: number) {
  manager.page.value = page
}

function onPageSize(size: number) {
  manager.pageSize.value = size
}

watch(
  workspaceId,
  (id, previousId) => {
    if (previousId !== undefined) {
      manager.resetView()
      directorySearch.value = ''
    }
    void manager.loadAll(id)
  },
  { immediate: true },
)
</script>

<template>
  <main :class="styles.page">
    <div :class="styles.layout">
      <aside v-if="!directoryCollapsed" :class="styles.directoryPanel" aria-label="组织目录">
        <header :class="styles.treeHeader">
          <span :class="styles.treeTitle"><UIcon name="i-lucide-folder-tree" />组织目录</span>
          <UButton :class="styles.treeToggleBtn" color="neutral" variant="ghost" square icon="i-lucide-panel-left-close" aria-label="收起组织目录" @click="toggleDirectory" />
        </header>
        <PeopleDirectory v-model:search="directorySearch" v-bind="directoryProps" @select="onScopeSelect" @retry="onRefresh" />
      </aside>

      <USlideover v-model:open="directoryOpen" side="left" :close="{ color: 'neutral', variant: 'ghost' }" close-icon="i-lucide-x" :ui="{ content: 'resource-slideover', header: 'resource-slideover-header', body: styles.directoryDrawerBody }">
        <template #title>
          <span :class="styles.treeTitle"><UIcon name="i-lucide-folder-tree" />组织目录</span>
        </template>
        <template #body>
          <PeopleDirectory v-model:search="directorySearch" v-bind="directoryProps" @select="onScopeSelect" @retry="onRefresh" />
        </template>
      </USlideover>

      <!-- 主列：筛选卡 + 列表卡 + 分页。 -->
      <div :class="styles.main">
        <FilterPanel
          title="筛选条件"
          :collapsible="true"
          storage-key="people"
          @search="onApplyFilters"
          @reset="onResetFilters"
        >
          <UFormField label="用户名称"><UInput v-model="manager.state.keyword" icon="i-lucide-search" placeholder="搜索用户名 / 邮箱 / 姓名 / 手机号" aria-label="搜索人员" /></UFormField>
          <UFormField label="部门">
            <USelect
              :model-value="manager.departmentId.value || SELECT_NONE_VALUE"
              :items="departmentFilterOptions"
              aria-label="部门"
              @update:model-value="(value: unknown) => manager.selectDepartment(value === SELECT_NONE_VALUE ? '' : String(value ?? ''))"
            />
          </UFormField>
          <!-- 原为状态 Tabs：v-model 与选项值不变。与同页「部门」下拉一致，改动即写 state（前端过滤即时生效）。 -->
          <UFormField label="状态">
            <USelect v-model="manager.state.membership" :items="membershipOptions" aria-label="工作区归属筛选" />
          </UFormField>
        </FilterPanel>

        <ListCard :title="listTitle">
          <template #toolbar>
            <UButton label="组织目录" icon="i-lucide-folder-tree" color="neutral" variant="outline" :class="styles.mobileDirectoryBtn" @click="directoryOpen = true" />
            <UButton v-if="directoryCollapsed" label="组织目录" icon="i-lucide-panel-left-open" color="neutral" variant="outline" :class="styles.desktopDirectoryBtn" @click="toggleDirectory" />
            <UButton label="邀请人员" icon="i-lucide-user-plus" color="primary" @click="goToCreate" />
            <UTooltip :text="manager.selectedTotal.value ? '删除选中人员' : '请先勾选人员'">
              <UButton
                label="批量删除"
                icon="i-lucide-trash-2"
                color="error"
                variant="outline"
                :disabled="manager.selectedTotal.value === 0"
                @click="requestBatchDelete"
              />
            </UTooltip>
            <UDropdownMenu :items="[
              { label: '刷新目录', icon: 'i-lucide-refresh-cw', onSelect: onRefresh },
            ]">
              <UButton label="更多" icon="i-lucide-ellipsis" color="neutral" variant="outline" aria-label="更多操作" />
            </UDropdownMenu>
          </template>
          <template #tools>
            <UTooltip text="刷新目录">
              <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" square :loading="manager.loading.value" aria-label="刷新目录" @click="onRefresh" />
            </UTooltip>
          </template>

          <UAlert v-if="manager.loadingError.value" :class="styles.alert" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="manager.loadingError.value" :actions="[{ label: '重试', color: 'neutral', variant: 'outline', onClick: onRefresh }]" />
          <UAlert v-if="!manager.scope.value && manager.userLimitReached.value" :class="styles.limitAlert" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="`全部人员当前最多显示 ${USER_LIST_LIMIT} 位用户`" />

          <ResourceTable
            v-if="manager.pagedItems.value.length"
            :columns="columns"
            :data="manager.pagedItems.value"
            :loading="manager.loading.value"
            :row-key="(item: PersonRow) => String(item.id)"
            :table-class="styles.table"
            :selectable="true"
            v-model:selected="manager.selectedIds.value"
            :highlight-id="highlight"
            @select="goToDetail"
          >
            <template #name-cell="{ row }">
              <div :class="styles['primary-cell']">
                <UAvatar :alt="personName(row.original)" :src="row.original.avatar_url || undefined" size="sm" />
                <span>
                  <strong>{{ personName(row.original) }}<UBadge v-if="manager.isSelf(row.original.id)" :class="styles.mineBadge" label="我" color="primary" variant="subtle" size="xs" /></strong>
                  <small class="mono">@{{ row.original.username }} · #{{ row.original.id }}</small>
                </span>
              </div>
            </template>
            <template #account-cell="{ row }"><span :class="styles.emailText">{{ row.original.email }}</span></template>
            <template #department-cell="{ row }">
              <template v-if="row.original.membership">{{ manager.departmentName(row.original.membership.department_id) }}</template>
              <template v-else>—</template>
            </template>
            <template #phone-cell="{ row }">{{ row.original.phone || '—' }}</template>
            <!-- 状态列：后端无用户级启停接口，退化为只读徽章（A4，待后端补齐）。 -->
            <template #state-cell="{ row }">
              <StatusBadge v-if="row.original.suspended != null" :enabled="!row.original.suspended" :label="row.original.suspended ? '停用' : '正常'" />
              <span v-else>—</span>
            </template>
            <template #createdAt-cell="{ row }"><RelativeTime :value="row.original.created_at" /></template>
            <template #actions-cell="{ row }">
              <div :class="styles.rowActions">
                <UTooltip text="编辑"><UButton icon="i-lucide-pencil" color="neutral" variant="ghost" square :aria-label="`编辑 ${personName(row.original)}`" @click.stop="goToEdit(row.original)" /></UTooltip>
                <UTooltip :text="manager.canDeletePerson(row.original) ? '删除' : '不能删除当前登录用户'">
                  <UButton v-if="manager.canDeletePerson(row.original)" icon="i-lucide-trash-2" color="error" variant="ghost" square :aria-label="`删除 ${personName(row.original)}`" @click.stop="manager.requestDelete(row.original)" />
                </UTooltip>
                <UDropdownMenu :items="[
                  { label: '查看详情', icon: 'i-lucide-eye', onSelect: () => goToDetail(row.original) },
                ]">
                  <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" square :aria-label="`${personName(row.original)} 更多操作`" />
                </UDropdownMenu>
              </div>
            </template>
          </ResourceTable>
          <UEmpty v-else icon="i-lucide-user-round" :title="emptyState.title" :description="emptyState.description" variant="naked">
            <template v-if="!manager.loading.value && (manager.groupMembersError.value || hasFilters)" #actions>
              <UButton v-if="manager.groupMembersError.value" label="重试" variant="outline" @click="manager.loadGroupRoster" />
              <UButton v-if="hasFilters" label="清除筛选" variant="link" @click="onResetFilters" />
            </template>
          </UEmpty>

          <template #footer>
            <ResourcePagination
              :shown="manager.pagedItems.value.length"
              :total="manager.total.value"
              :page="manager.page.value"
              :items-per-page="manager.pageSize.value"
              @update:page="onPage"
              @update:items-per-page="onPageSize"
            />
          </template>
        </ListCard>
      </div>
    </div>

    <!-- 单行删除确认。 -->
    <UModal :open="Boolean(manager.pendingDelete.value)" :title="deleteTitle" description="此操作会直接调用后端删除接口，无法在当前页面撤销。" @update:open="(open) => { if (!open) manager.cancelDelete() }">
      <template #body><UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" title="删除后该用户的工作区成员关系与归属一并失效，请确认没有仍需保留的引用。" /></template>
      <template #footer><UButton label="取消" color="neutral" variant="outline" :disabled="manager.deleting.value" @click="manager.cancelDelete" /><UButton label="确认删除" icon="i-lucide-trash-2" color="error" :loading="manager.deleting.value" :disabled="manager.deleting.value" @click="manager.confirmDelete" /></template>
    </UModal>

    <!-- 批量删除确认：列人数与前 3 个姓名（已剔除自己）。 -->
    <UModal :open="batchTargets.length > 0" title="批量删除用户？" description="将移出用户目录与其在当前工作区的成员关系，无法在当前页面撤销。" @update:open="(open) => { if (!open) batchTargets = [] }">
      <template #body>
        <UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" title="请确认没有仍需保留的引用。">
          <template #description>
            <span>将删除 {{ batchTargets.length }} 位用户：</span>
            <span class="mono">{{ batchTargets.slice(0, 3).map(personName).join('、') }}{{ batchTargets.length > 3 ? ' 等' : '' }}</span>
          </template>
        </UAlert>
      </template>
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="manager.deleting.value" @click="batchTargets = []" />
        <UButton label="确认删除" icon="i-lucide-trash-2" color="error" :loading="manager.deleting.value" :disabled="manager.deleting.value" @click="onBatchDeleteConfirm" />
      </template>
    </UModal>

    <PersonFormModal v-model:open="formOpen" :user-id="formUserId" @saved="onSaved" />
  </main>
  <Transition name="dept-toast"><div v-if="manager.toast.value" :class="styles.toast" role="status"><i class="icon icon-circle-check-big"></i>{{ manager.toast.value }}</div></Transition>
</template>

<style module src="./index.module.css"></style>
