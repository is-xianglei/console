import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ApiError } from '@/http'
import { getGroupList, getGroupMemberList } from '@/http/group'
import { deleteUser } from '@/http/user'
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

type PersonMember = Pick<WorkspaceMemberDetailResponse, 'user_id' | 'username' | 'email' | 'full_name' | 'avatar_url'>

export type PeopleScope = { kind: 'department' | 'group'; id: string }

interface GroupRoster {
  workspaceId: number
  groupId: number
  members: GroupMemberResponse[]
  error: string
}

export type PeopleMembershipFilter = 'all' | 'member' | 'admin' | 'non-member'

/** 用户目录单次拉取上限(getUserList limit)。后端仅支持 limit/offset，无 total、无 keyword，
 * 故 people 真分页不可行：仍一次拉全量 + 前端过滤分页（A5，待后端补齐）。 */
export const USER_LIST_LIMIT = 200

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
 * 人员列表页：用户与工作区成员合成行、部门和群组范围导航、前端搜索与归属过滤、
 * 前端分页(后端无 total)、行级权限(can 删除自己不可)、批量删除(剔除自己)；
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
  /** 用户目录达到单次拉取上限时弱化提示（A5，后端无 total 时不阻塞）。 */
  const userLimitReached = computed(() => users.value.length >= USER_LIST_LIMIT)

  /** 操作发起者（当前登录用户）在当前工作区的角色：非管理员不能操作管理员（A6）。 */
  const operatorRole = computed<string | undefined>(() => {
    const id = currentUserId.value
    if (id == null) return undefined
    return workspaceMembers.value.find((item) => item.user_id === id)?.role
  })

  const memberships = computed(() => new Map(workspaceMembers.value.map((item) => [item.user_id, item])))
  const usersById = computed(() => new Map(users.value.map((user) => [user.id, user])))
  const people = computed<PersonRow[]>(() => users.value.map((user) => ({
    ...user,
    membership: memberships.value.get(user.id) ?? null,
  })))

  function memberToPerson(member: PersonMember): PersonRow {
    const user = usersById.value.get(member.user_id)
    return {
      id: member.user_id,
      username: member.username,
      email: member.email,
      full_name: member.full_name,
      avatar_url: member.avatar_url,
      ...user,
      membership: memberships.value.get(member.user_id) ?? null,
    }
  }

  // 使用实际成员名单作为范围数据源，避免漏掉未出现在用户目录首批结果中的成员。
  const scopedPeople = computed(() => {
    if (groupId.value != null) return (activeGroupRoster.value?.members ?? []).map(memberToPerson)
    const id = departmentId.value
    if (!id) return people.value
    const departmentIds = new Set([id])
    collectDescendantIds(departmentsStore.state.tree, id, departmentIds)
    return workspaceMembers.value
      .filter((member) => member.department_id != null && departmentIds.has(String(member.department_id)))
      .map(memberToPerson)
  })

  /** 右侧的关键字与归属筛选应用在当前范围内。 */
  const filteredPeople = computed(() => {
    const query = state.keyword.trim().toLowerCase()
    return scopedPeople.value.filter((item) => {
      const filter = state.membership
      const membershipMatches = filter === 'all'
        || (filter === 'member' && item.membership != null)
        || (filter === 'admin' && item.membership?.role === 'admin')
        || (filter === 'non-member' && item.membership == null)
      const searchMatches = !query
        || [item.username, item.email, item.full_name, item.phone].some((value) => value?.toLowerCase().includes(query))
      return membershipMatches && searchMatches
    })
  })

  const total = computed(() => filteredPeople.value.length)
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / Math.max(1, state.pageSize))))
  const clampedPage = computed(() => Math.min(Math.max(1, state.page), pageCount.value))
  /** 当前页切片（后端无 total，前端分页；A5 待后端补齐）。 */
  const pagedItems = computed(() => {
    const start = (clampedPage.value - 1) * state.pageSize
    return filteredPeople.value.slice(start, start + state.pageSize)
  })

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

  /**
   * 拉取用户目录 + 工作区成员(复用 useOrganizationSupport.loadSupportData，一次请求)与部门目录。
   * loadSupportData 内部吞掉异常并清空数据，这里据此给出加载失败提示。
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
      support.loadSupportData(workspaceId),
      ensureDepartments(workspaceId),
      includeGroups ? loadGroups(workspaceId, request) : undefined,
      includeGroups ? loadGroupRoster() : undefined,
    ])
    if (request !== loadRequest) return
    loadingError.value = supportError ?? departmentError ?? ''
  }

  /** 归属变更或删除后更新用户目录、工作区成员和当前群组成员。 */
  async function refresh() {
    if (!boundWorkspaceId.value) return
    await Promise.all([
      support.loadSupportData(boundWorkspaceId.value),
      includeGroups && groupId.value != null ? loadGroupRoster() : undefined,
    ])
  }

  function resetView() {
    loadRequest += 1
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
    userLimitReached,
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

/** 深度优先把选中部门的全部子孙 id 收集进 set，供人员范围过滤。 */
function collectDescendantIds(tree: DepartmentTreeResponse[], targetId: string, out: Set<string>) {
  for (const node of tree) {
    if (String(node.id) !== targetId) {
      if (node.children?.length) collectDescendantIds(node.children, targetId, out)
      continue
    }
    const stack = [...(node.children ?? [])]
    while (stack.length) {
      const current = stack.pop()!
      if (current.id != null) out.add(String(current.id))
      if (current.children?.length) stack.push(...current.children)
    }
  }
}
