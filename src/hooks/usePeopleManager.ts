import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ApiError } from '@/http'
import { getGroupList, getGroupMemberList } from '@/http/group'
import { deleteUser } from '@/http/user'
import type { GetUserListParams } from '@/interfaces/user/api'
import { updateWorkspaceMemberRole } from '@/http/workspace'
import type { GroupMemberResponse, GroupResponse } from '@/interfaces/group/model'
import type { UserResponse } from '@/interfaces/user/model'
import type { WorkspaceMemberDetailResponse, WorkspaceMemberRole } from '@/interfaces/workspace/model'
import type { DepartmentTreeResponse } from '@/interfaces/department/model'
import { useAuthStore } from '@/stores/auth'
import { useDepartmentsStore } from '@/stores/departments'
import { useListUrlState } from './useListUrlState'
import { useOrganizationSupport } from './useOrganizationSupport'
import { usePermissions } from './usePermissions'

/** 部门或群组成员没有命中用户目录时，仍可展示成员摘要。 */
export type PersonRow = Omit<UserResponse, 'created_at' | 'updated_at'> & {
  created_at?: string
  membership: WorkspaceMemberDetailResponse | null
}

export type PeopleScope = { kind: 'department' | 'group'; id: string }

/** 用户目录接口的单页上限，用于保留人员页的兼容提示。 */
export const USER_LIST_LIMIT = 200

interface GroupRoster {
  workspaceId: number
  groupId: number
  members: GroupMemberResponse[]
  error: string
}

export type PeopleMembershipFilter = 'all' | 'member' | 'admin' | 'non-member'

export const WORKSPACE_ROLE_OPTIONS = [
  { value: 'member', label: '成员' },
  { value: 'admin', label: '管理员' },
]

/** 左树本地搜索的过滤结果：命中节点保留祖先链（与部门搜索一致的交互）。 */
export function filterPeopleTree(nodes: DepartmentTreeResponse[], predicate: (node: DepartmentTreeResponse) => boolean): DepartmentTreeResponse[] {
  const out: DepartmentTreeResponse[] = []
  for (const node of nodes) {
    const children = filterPeopleTree(node.children ?? [], predicate)
    if (!predicate(node) && children.length === 0) continue
    out.push({ ...node, children })
  }
  return out
}

export function workspaceRoleLabel(value?: string | null) {
  if (!value) return '非成员'
  return WORKSPACE_ROLE_OPTIONS.find((item) => item.value === value)?.label ?? value
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

/**
 * 人员列表页：用户与工作区成员合成行、部门和群组范围导航、服务端范围筛选与分页、
 * 前端归属过滤、行级权限(can 删除自己不可)、批量删除(剔除自己)；
 * 以及详情页共用的跨源归属变更(部门走 departmentsStore，角色走 workspace http)。
 * 不含新建/编辑表单(见 usePeopleEditor)。
 */
export function usePeopleManager({ includeGroups = false }: { includeGroups?: boolean } = {}) {
  const authStore = useAuthStore()
  const departmentsStore = useDepartmentsStore()
  const support = useOrganizationSupport()
  const { can } = usePermissions()

  const { state, apply, reset, isDefault } = useListUrlState({
    defaults: {
      departmentId: '',
      groupId: '',
      keyword: '',
      membership: 'all' as PeopleMembershipFilter,
      page: 1,
      pageSize: 20,
    },
    resetPageOn: ['departmentId', 'groupId', 'keyword', 'membership', 'pageSize'],
  })

  const pendingDelete = ref<PersonRow | null>(null)
  const deleting = ref(false)
  const loadingError = ref('')
  const toast = ref('')
  /** 正在变更归属(部门/角色)的用户 id，供详情页下拉显示 loading。 */
  const assigning = ref(false)
  /** 勾选行 id 集合(v-model:selected)。 */
  const selectedIds = ref<string[]>([])
  const groups = shallowRef<GroupResponse[]>([])
  const groupsLoading = ref(false)
  const groupsError = ref('')
  const groupRoster = shallowRef<GroupRoster>()
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  let loadRequest = 0
  let peopleRequest = 0
  let groupMembersRequest = 0
  const boundWorkspaceId = ref<number | null>(null)

  // 兼容模板既有绑定名（v-model="search" / membershipFilter），实际读写 state。
  const search = computed({
    get: () => state.keyword,
    set: (v) => { state.keyword = v },
  })
  const membershipFilter = computed({
    get: () => state.membership,
    set: (v) => { state.membership = v },
  })
  const page = computed({ get: () => state.page, set: (v) => { state.page = v } })
  const pageSize = computed({ get: () => state.pageSize, set: (v) => { state.pageSize = v } })
  const groupId = computed(() => {
    const id = Number(state.groupId)
    return includeGroups && Number.isSafeInteger(id) && id > 0 ? id : null
  })
  const scope = computed<PeopleScope | null>(() => {
    if (groupId.value != null) return { kind: 'group', id: String(groupId.value) }
    if (state.departmentId) return { kind: 'department', id: state.departmentId }
    return null
  })
  const departmentId = computed(() => scope.value?.kind === 'department' ? scope.value.id : '')
  const activeGroupRoster = computed(() => {
    const roster = groupRoster.value
    return roster?.workspaceId === boundWorkspaceId.value && roster.groupId === groupId.value ? roster : undefined
  })
  const groupMembersError = computed(() => activeGroupRoster.value?.error ?? '')
  const groupMembersLoading = computed(() =>
    boundWorkspaceId.value != null && groupId.value != null && !activeGroupRoster.value,
  )

  const currentUserId = computed(() => authStore.state.user?.id ?? null)
  const users = computed(() => support.users.value)
  const workspaceMembers = computed(() => support.workspaceMembers.value)
  const loading = computed(() => support.loading.value || groupMembersLoading.value)

  /** 操作发起者（当前登录用户）在当前工作区的角色：非管理员不能操作管理员（A6）。 */
  const operatorRole = computed<string | undefined>(() => {
    const id = currentUserId.value
    if (id == null) return undefined
    return workspaceMembers.value.find((item) => item.user_id === id)?.role
  })

  const memberships = computed(() => new Map(workspaceMembers.value.map((item) => [item.user_id, item])))
  /** 请求多取一条用于判断是否存在下一页，表格只展示当前页大小。 */
  const people = computed<PersonRow[]>(() => users.value.slice(0, state.pageSize).map((user) => ({
    ...user,
    membership: memberships.value.get(user.id) ?? null,
  })))

  // 部门和群组范围已经作为查询条件交给 /users，当前数组只包含当前服务端页。
  const scopedPeople = computed(() => people.value)

  /** 右侧的关键字与归属筛选应用在当前范围内。 */
  const filteredPeople = computed(() => {
    const filter = state.membership
    return scopedPeople.value.filter((item) => filter === 'all'
      || (filter === 'member' && item.membership != null)
      || (filter === 'admin' && item.membership?.role === 'admin')
      || (filter === 'non-member' && item.membership == null))
  })

  /**
   * /users 当前只返回数组，没有 total 字段。请求 pageSize + 1 条即可判断下一页，
   * total 在有下一页时使用一个哨兵值，让分页控件可以继续向后翻页。
   */
  const total = computed(() => {
    const offset = (Math.max(1, state.page) - 1) * Math.max(1, state.pageSize)
    const currentPageSize = Math.min(users.value.length, Math.max(1, state.pageSize))
    const hasNextPage = users.value.length > state.pageSize && filteredPeople.value.length > 0
    return offset + currentPageSize + (hasNextPage ? 1 : 0)
  })
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / Math.max(1, state.pageSize))))
  const clampedPage = computed(() => Math.min(Math.max(1, state.page), pageCount.value))
  const pagedItems = computed(() => filteredPeople.value)

  /** 勾选集合剔除当前登录用户与不满足行级规则的记录（A6：批量集合自动剔除）。 */
  const scopedPeopleById = computed(() => new Map(scopedPeople.value.map((person) => [String(person.id), person])))
  const safeSelectedIds = computed(() =>
    selectedIds.value.filter((id) => {
      const row = scopedPeopleById.value.get(id)
      return row ? canDeletePerson(row) : false
    }),
  )
  const selectedTotal = computed(() => safeSelectedIds.value.length)

  const departmentTree = computed(() => boundWorkspaceId.value ? departmentsStore.state.tree : [])
  const departmentsLoading = computed(() => boundWorkspaceId.value != null && departmentsStore.state.loading)

  watch(scope, () => { selectedIds.value = [] })
  watch(page, () => { selectedIds.value = [] })
  if (includeGroups) watch(groupId, () => { void loadGroupRoster() })

  function isSelf(userId: number) {
    return currentUserId.value != null && currentUserId.value === userId
  }

  function showToast(message: string) {
    toast.value = message
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toast.value = '' }, 2600)
  }

  /** 部门目录仅用于列名/下拉与左树，已绑定同一工作区时不重复拉取。 */
  async function ensureDepartments(workspaceId: number): Promise<string | null> {
    if (departmentsStore.state.workspaceId === workspaceId && departmentsStore.state.items.length) return null
    return await departmentsStore.loadDepartments(workspaceId)
  }

  async function loadGroups(workspaceId: number, request: number) {
    groupsLoading.value = true
    groupsError.value = ''
    try {
      const items = await getGroupList(workspaceId)
      if (request === loadRequest) groups.value = items
    } catch (error) {
      if (request === loadRequest) groupsError.value = errorMessage(error, '群组加载失败')
    } finally {
      if (request === loadRequest) groupsLoading.value = false
    }
  }

  async function loadGroupRoster() {
    const request = ++groupMembersRequest
    const workspaceId = boundWorkspaceId.value
    const id = groupId.value
    groupRoster.value = undefined
    if (!workspaceId || id == null) return

    let members: GroupMemberResponse[] = []
    let error = ''
    try {
      members = await getGroupMemberList(workspaceId, id)
    } catch (cause) {
      error = errorMessage(cause, '群组成员加载失败')
    }
    if (request === groupMembersRequest) groupRoster.value = { workspaceId, groupId: id, members, error }
  }

  function looksLikePhone(value: string) {
    return /^[+\d][\d\s().-]*$/.test(value) && /\d/.test(value)
  }

  function userListParams(): GetUserListParams {
    const pageSize = Math.max(1, state.pageSize)
    const keyword = state.keyword.trim()
    const params: GetUserListParams = {
      limit: pageSize + 1,
      offset: (Math.max(1, state.page) - 1) * pageSize,
    }
    if (departmentId.value) params.department_id = Number(departmentId.value)
    if (groupId.value != null) params.group_id = groupId.value
    if (keyword) {
      if (looksLikePhone(keyword)) params.phone = keyword
      else params.username = keyword
    }
    return params
  }

  async function loadPeoplePage(loadMembers: boolean): Promise<string | null> {
    const request = ++peopleRequest
    const workspaceId = boundWorkspaceId.value
    if (!workspaceId) {
      support.reset()
      return '当前账号没有可用工作区'
    }

    const error = loadMembers
      ? await support.loadSupportData(workspaceId, userListParams())
      : await support.loadUsers(userListParams())
    if (request !== peopleRequest) return null
    loadingError.value = error ?? ''
    return error
  }

  /**
   * 拉取用户当前页、工作区成员与部门目录。
   * /users 用 limit + offset 做服务端分页，响应多取一条判断下一页。
   */
  async function loadAll(workspaceId: number | null) {
    const request = ++loadRequest
    if (boundWorkspaceId.value !== workspaceId) {
      support.reset()
      groups.value = []
      groupsError.value = ''
      groupsLoading.value = false
      boundWorkspaceId.value = workspaceId
    }
    if (!workspaceId) {
      void loadGroupRoster()
      loadingError.value = '当前账号没有可用工作区'
      return
    }
    const [supportError, departmentError] = await Promise.all([
      loadPeoplePage(true),
      ensureDepartments(workspaceId),
      includeGroups ? loadGroups(workspaceId, request) : undefined,
      includeGroups ? loadGroupRoster() : undefined,
    ])
    if (request !== loadRequest) return
    loadingError.value = supportError ?? departmentError ?? ''
  }

  /** 仅按当前筛选条件刷新用户当前页，不重复加载部门树、群组目录等辅助数据。 */
  async function loadPage(): Promise<string | null> {
    return await loadPeoplePage(false)
  }

  /** 归属变更或删除后更新用户目录、工作区成员和当前群组成员。 */
  async function refresh() {
    if (!boundWorkspaceId.value) return
    await Promise.all([
      loadPeoplePage(true),
      includeGroups && groupId.value != null ? loadGroupRoster() : undefined,
    ])
  }

  function resetView() {
    loadRequest += 1
    peopleRequest += 1
    groupMembersRequest += 1
    reset()
    pendingDelete.value = null
    loadingError.value = ''
    toast.value = ''
    assigning.value = false
    selectedIds.value = []
    if (toastTimer) clearTimeout(toastTimer)
  }

  function selectScope(next: PeopleScope | null) {
    apply({
      departmentId: next?.kind === 'department' ? next.id : '',
      groupId: next?.kind === 'group' ? next.id : '',
    })
  }

  function selectDepartment(departmentIdValue: string) {
    selectScope(departmentIdValue ? { kind: 'department', id: departmentIdValue } : null)
  }

  /** 重置：清空表单与树选中（A2），调用 useEffect 的 reset() 已清 departmentId。 */
  function clearFilters() {
    reset()
    selectedIds.value = []
    void loadPeoplePage(false)
  }

  /** 行级操作规则集中走 usePermissions().can（A6）：不能删自己、非管理员不能操作管理员。 */
  function canDeletePerson(row: PersonRow) {
    return can('delete', 'person', {
      id: row.id,
      role: row.membership?.role,
      operatorRole: operatorRole.value,
    }).allowed
  }

  /** 行级停用/启用规则集中走 can（A6）：不能停用自己、非管理员不能操作管理员。 */
  function canTogglePerson(row: PersonRow) {
    return can('toggle', 'person', {
      id: row.id,
      role: row.membership?.role,
      operatorRole: operatorRole.value,
    }).allowed
  }

  /** 行级删除规则：不满足时忽略 requestDelete。 */
  function requestDelete(item: PersonRow) {
    if (!canDeletePerson(item)) return
    pendingDelete.value = item
  }

  function cancelDelete() {
    pendingDelete.value = null
  }

  /** 删除用户(users 接口，不依赖 workspaceId)，成功后重拉目录；返回是否成功。 */
  async function confirmDelete(): Promise<boolean> {
    if (!pendingDelete.value || deleting.value) return false
    const target = pendingDelete.value
    if (!canDeletePerson(target)) {
      loadingError.value = '不能删除当前登录用户'
      pendingDelete.value = null
      return false
    }
    deleting.value = true
    try {
      await deleteUser(target.id)
      pendingDelete.value = null
      loadingError.value = ''
      await refresh()
      showToast(`${target.full_name || target.username} 已删除`)
      return true
    } catch (error) {
      loadingError.value = errorMessage(error, '用户删除失败')
      return false
    } finally {
      deleting.value = false
    }
  }

  /** 依赖勾选的集合统一从这里取（已自动剔除当前登录用户）。 */
  function selectedPeople(): PersonRow[] {
    return safeSelectedIds.value
      .map((id) => scopedPeopleById.value.get(id))
      .filter((item): item is PersonRow => Boolean(item))
  }

  /**
   * 批量删除：后端无批量接口，逐条调 deleteUser 汇总 toast（A3，待后端补齐）。
   * 调用方先弹确认弹窗；这里执行并返回合并后的错误文案（null 表示全部成功）。
   */
  async function deleteSelected(): Promise<string | null> {
    const targets = selectedPeople()
    if (!targets.length) return null
    deleting.value = true
    const failures: string[] = []
    try {
      for (const row of targets) {
        try {
          await deleteUser(row.id)
        } catch (error) {
          failures.push(`${row.full_name || row.username}: ${errorMessage(error, '删除失败')}`)
        }
      }
      selectedIds.value = []
      await refresh()
      const ok = targets.length - failures.length
      const summary = ok > 0 ? `已删除 ${ok} 位用户` : `未删除任何用户`
      if (failures.length) {
        loadingError.value = `${summary}；${failures.slice(0, 3).join('；')}`
        return loadingError.value
      }
      showToast(summary)
      return null
    } finally {
      deleting.value = false
    }
  }

  /**
   * 变更工作区归属·部门：走 departmentsStore.setMemberDepartment(依赖 store 已绑定工作区)，
   * 保留原岗位；成功后重拉 workspaceMembers 刷新归属。返回错误文案或 null。
   */
  async function updateDepartment(userId: number, departmentId: string): Promise<string | null> {
    if (assigning.value) return null
    const workspaceId = boundWorkspaceId.value
    if (!workspaceId) return '当前账号没有可用工作区'
    assigning.value = true
    try {
      const catalogError = await ensureDepartments(workspaceId)
      if (catalogError) return catalogError
      const membership = support.membershipOf(userId)
      const error = await departmentsStore.setMemberDepartment(userId, {
        department_id: departmentId ? Number(departmentId) : null,
        job_title: membership?.job_title ?? null,
      })
      if (error) return error
      await refresh()
      return null
    } finally {
      assigning.value = false
    }
  }

  /**
   * 变更工作区归属·角色：走 workspace http updateWorkspaceMemberRole(依赖 workspaceId)；
   * 禁止把当前登录用户自己从管理员降级，成功后重拉 workspaceMembers。返回错误文案或 null。
   */
  async function updateRole(userId: number, role: string): Promise<string | null> {
    if (assigning.value) return null
    const workspaceId = boundWorkspaceId.value
    if (!workspaceId) return '当前账号没有可用工作区'
    if (isSelf(userId) && role !== 'admin') return '不能取消自己的管理员角色'
    assigning.value = true
    try {
      await updateWorkspaceMemberRole(workspaceId, userId, { role: role as WorkspaceMemberRole })
      await refresh()
      return null
    } catch (error) {
      return errorMessage(error, '角色更新失败')
    } finally {
      assigning.value = false
    }
  }

  onScopeDispose(() => {
    loadRequest += 1
    peopleRequest += 1
    groupMembersRequest += 1
    if (toastTimer) clearTimeout(toastTimer)
  })

  return {
    users,
    workspaceMembers,
    loading,
    deleting,
    assigning,
    search,
    membershipFilter,
    page,
    pageSize,
    departmentId,
    scope,
    state,
    apply,
    reset,
    isDefault,
    pendingDelete,
    loadingError,
    toast,
    currentUserId,
    people,
    filteredPeople,
    total,
    pageCount,
    clampedPage,
    pagedItems,
    selectedIds,
    safeSelectedIds,
    selectedTotal,
    selectedPeople,
    departmentTree,
    departmentsLoading,
    groups,
    groupsLoading,
    groupsError,
    groupMembersError,
    loadGroupRoster,
    departmentOptions: support.departmentOptions,
    departmentName: support.departmentName,
    membershipOf: support.membershipOf,
    isSelf,
    canDeletePerson,
    canTogglePerson,
    showToast,
    loadAll,
    loadPage,
    refresh,
    resetView,
    selectScope,
    selectDepartment,
    clearFilters,
    requestDelete,
    cancelDelete,
    confirmDelete,
    deleteSelected,
    updateDepartment,
    updateRole,
  }
}
