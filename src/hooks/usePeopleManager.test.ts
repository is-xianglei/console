import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, type EffectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { getGroupList, getGroupMemberList } from '@/http/group'
import { deleteUser, getUserList } from '@/http/user'
import { getWorkspaceMemberList } from '@/http/workspace'
import type { DepartmentTreeResponse } from '@/interfaces/department/model'
import type { GroupMemberResponse, GroupResponse } from '@/interfaces/group/model'
import type { UserResponse } from '@/interfaces/user/model'
import type { WorkspaceMemberDetailResponse } from '@/interfaces/workspace/model'
import { useAuthStore } from '@/stores/auth'
import { useDepartmentsStore } from '@/stores/departments'
import { usePeopleManager } from './usePeopleManager'

const routeState = reactive({ query: {} as Record<string, string | string[] | undefined>, params: {}, name: 'platform-resource' })
const router = {
  push: vi.fn(async (to: unknown) => to),
  replace: vi.fn(async (to: unknown) => to),
  back: vi.fn(async () => undefined),
}
let scope: EffectScope

function createManager(options?: Parameters<typeof usePeopleManager>[0]) {
  return scope.run(() => usePeopleManager(options))!
}

vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  useRouter: () => router,
}))

vi.mock('@/http/user', () => ({
  getUserList: vi.fn(),
  getUserDetail: vi.fn(),
  deleteUser: vi.fn(),
}))
vi.mock('@/http/workspace', () => ({
  getWorkspaceMemberList: vi.fn(),
  updateWorkspaceMemberRole: vi.fn(),
}))
vi.mock('@/http/department', () => ({
  getDepartmentList: vi.fn(),
  getDepartmentTree: vi.fn(),
}))
vi.mock('@/http/group', () => ({
  getGroupList: vi.fn(),
  getGroupMemberList: vi.fn(),
}))

function user(id: number, name: string): UserResponse {
  return { id, username: name, email: `${name}@example.com`, full_name: name, created_at: '2026-08-01T00:00:00Z', updated_at: '2026-08-01T00:00:00Z' }
}

function member(userId: number, role = 'member'): WorkspaceMemberDetailResponse {
  return { id: userId, workspace_id: 3, user_id: userId, username: `u${userId}`, email: `u${userId}@example.com`, role, created_at: '2026-08-01T00:00:00Z' }
}

function department(id: number, children: DepartmentTreeResponse[] = []): DepartmentTreeResponse {
  return { id, workspace_id: 3, name: `部门 ${id}`, children, sort_order: 0, is_active: true, created_at: '', updated_at: '' }
}

function group(id: number): GroupResponse {
  return {
    id, workspace_id: 3, name: `群组 ${id}`, slug: `group-${id}`, group_type: 'team', created_by: 1,
    owner_id: 1, visibility: 'workspace', join_mode: 'invite', is_active: true, created_at: '', updated_at: '',
  }
}

function groupMember(groupId: number, userId: number): GroupMemberResponse {
  return {
    id: userId, group_id: groupId, user_id: userId, username: `u${userId}`, email: `u${userId}@example.com`,
    role: 'member', status: 'active', joined_at: '2026-08-01T00:00:00Z', created_at: '2026-08-01T00:00:00Z',
  }
}

beforeEach(() => {
  scope = effectScope()
  vi.resetAllMocks()
  routeState.query = {}
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() })
  setActivePinia(createPinia())
  useAuthStore().state.user = user(1, 'me')
  vi.mocked(getUserList).mockResolvedValue([user(1, 'me'), user(2, 'alice'), user(3, 'bob')])
  // 当前登录用户默认也是管理员：可删除 admin（否则会被「非管理员不能操作管理员」拦截）。
  vi.mocked(getWorkspaceMemberList).mockResolvedValue([member(1, 'admin'), member(2, 'admin'), member(3)])
  vi.mocked(getGroupList).mockResolvedValue([])
  vi.mocked(getGroupMemberList).mockResolvedValue([])
  // 部门目录加载 mock：loadAll 依赖 ensureDepartments，避免触达真实 http。
  useDepartmentsStore().loadDepartments = vi.fn(async () => null)
})

afterEach(() => { scope.stop() })

describe('usePeopleManager', () => {
  it('query ↔ URL 序列化：keyword/departmentId/membership/page/pageSize 往返', () => {
    routeState.query = { keyword: 'ali', departmentId: '2', membership: 'admin', page: '3', pageSize: '50' }
    const manager = createManager()
    expect(manager.state.keyword).toBe('ali')
    expect(manager.state.departmentId).toBe('2')
    expect(manager.state.membership).toBe('admin')
    expect(manager.state.page).toBe(3)
    expect(manager.state.pageSize).toBe(50)
  })

  it('selectDepartment 写 departmentId 且 page 归 1（A2）', () => {
    const manager = createManager()
    manager.state.page = 5
    manager.selectDepartment('2')
    expect(manager.state.departmentId).toBe('2')
    expect(manager.state.page).toBe(1)
  })

  it('部门范围包含下属部门及未出现在首批用户目录中的人员', async () => {
    useDepartmentsStore().state.tree = [department(5, [department(6, [department(7)])]), department(8)]
    vi.mocked(getWorkspaceMemberList).mockResolvedValue([
      { ...member(2), department_id: 5 },
      { ...member(3), department_id: 8 },
      { ...member(40), department_id: 7 },
    ])
    const manager = createManager()
    await manager.loadAll(3)
    manager.selectDepartment('5')
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([2, 40])
    expect(manager.filteredPeople.value[1]).toMatchObject({ username: 'u40' })
    manager.selectDepartment('7')
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([40])
  })

  it('群组与同 id 的部门可互相切换，群组使用成员名单并保留关键词筛选', async () => {
    useDepartmentsStore().state.tree = [department(5)]
    vi.mocked(getWorkspaceMemberList).mockResolvedValue([{ ...member(2), department_id: 5 }, member(3)])
    vi.mocked(getGroupList).mockResolvedValue([group(5)])
    vi.mocked(getGroupMemberList).mockResolvedValue([groupMember(5, 3), groupMember(5, 40)])
    const manager = createManager({ includeGroups: true })
    await manager.loadAll(3)
    expect(manager.groups.value.map((item) => item.id)).toEqual([5])
    expect(getGroupMemberList).not.toHaveBeenCalled()
    manager.selectDepartment('5')
    await nextTick()
    manager.selectedIds.value = ['2']
    manager.page.value = 2
    manager.selectScope({ kind: 'group', id: '5' })
    expect(manager.departmentId.value).toBe('')
    expect(manager.page.value).toBe(1)
    expect(manager.pagedItems.value).toEqual([])
    await nextTick()
    expect(getGroupMemberList).toHaveBeenCalledWith(3, 5)
    expect(manager.selectedIds.value).toEqual([])
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([3, 40])
    manager.state.keyword = 'u40'
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([40])
    manager.clearFilters()
    expect(manager.scope.value).toBeNull()
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([1, 2, 3])
  })

  it('恢复 URL 中的群组，快速切换时丢弃迟到的旧成员响应', async () => {
    routeState.query = { groupId: '5', page: '2' }
    let resolveFirst!: (rows: GroupMemberResponse[]) => void
    vi.mocked(getGroupMemberList)
      .mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce([groupMember(6, 3)])
    const manager = createManager({ includeGroups: true })
    const initialLoad = manager.loadAll(3)
    expect(manager.scope.value).toEqual({ kind: 'group', id: '5' })
    expect(manager.page.value).toBe(2)
    expect(manager.loading.value).toBe(true)
    manager.selectScope({ kind: 'group', id: '6' })
    await nextTick()
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([3])
    resolveFirst([groupMember(5, 2)])
    await initialLoad
    expect(manager.filteredPeople.value.map((person) => person.id)).toEqual([3])
  })

  it('群组成员加载失败后可重试，空群组不回退到全部人员', async () => {
    routeState.query = { groupId: '5' }
    vi.mocked(getGroupMemberList).mockRejectedValueOnce(new Error('offline'))
    const manager = createManager({ includeGroups: true })
    await manager.loadAll(3)
    expect(manager.groupMembersError.value).toBe('群组成员加载失败')
    expect(manager.filteredPeople.value).toEqual([])
    await manager.loadGroupRoster()
    expect(manager.groupMembersError.value).toBe('')
    expect(manager.filteredPeople.value).toEqual([])
  })

  it('canDeletePerson 规则集中走 can()：不能删自己、非管理员不能删管理员（A6）', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    // 自己不可删。
    expect(manager.canDeletePerson({ ...user(1, 'me'), membership: member(1, 'admin') })).toBe(false)
    // 管理员(操作者也是管理员)可删普通成员。
    expect(manager.canDeletePerson({ ...user(2, 'alice'), membership: member(2, 'admin') })).toBe(true)
    // 非管理员操作者不能删管理员；非管理员也不能删自己。
    vi.mocked(getWorkspaceMemberList).mockResolvedValue([member(1), member(2, 'admin'), member(3)])
    const nonAdmin = createManager()
    await nonAdmin.loadAll(3)
    expect(nonAdmin.canDeletePerson({ ...user(2, 'alice'), membership: member(2, 'admin') })).toBe(false)
    expect(nonAdmin.canDeletePerson({ ...user(1, 'me'), membership: member(1) })).toBe(false)
  })

  it('canTogglePerson 集中走 can()：不能停用自己、非管理员不能操作管理员（A6）', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    expect(manager.canTogglePerson({ ...user(1, 'me'), membership: member(1, 'admin') })).toBe(false)
    expect(manager.canTogglePerson({ ...user(2, 'alice'), membership: member(2, 'admin') })).toBe(true)
    // 非管理员操作者不能操作管理员。
    vi.mocked(getWorkspaceMemberList).mockResolvedValue([member(1), member(2, 'admin'), member(3)])
    const nonAdmin = createManager()
    await nonAdmin.loadAll(3)
    expect(nonAdmin.canTogglePerson({ ...user(2, 'alice'), membership: member(2, 'admin') })).toBe(false)
  })

  it('批量删除自动剔除不满足行级规则的用户（A3/A6）', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    manager.selectedIds.value = ['1', '2', '3']
    // 当前登录用户 id=1 被剔除；操作者为 admin，管理员(2,3)仍可删。
    expect(manager.safeSelectedIds.value).toEqual(['2', '3'])
    expect(manager.selectedTotal.value).toBe(2)
    vi.mocked(deleteUser).mockResolvedValue({})
    const error = await manager.deleteSelected()
    expect(error).toBeNull()
    // 只删除 alice 与 bob，不调用 deleteUser(1)。
    expect(deleteUser).toHaveBeenCalledWith(2)
    expect(deleteUser).toHaveBeenCalledWith(3)
    expect(deleteUser).not.toHaveBeenCalledWith(1)
  })

  it('批量删除：非管理员操作者自动剔除管理员行（A6）', async () => {
    // 操作者(1)是普通成员，alice(2) 是管理员 → 2 被剔除，仅剩 bob(3)。
    vi.mocked(getWorkspaceMemberList).mockResolvedValue([member(1), member(2, 'admin'), member(3)])
    const manager = createManager()
    await manager.loadAll(3)
    manager.selectedIds.value = ['1', '2', '3']
    expect(manager.safeSelectedIds.value).toEqual(['3'])
    expect(manager.selectedTotal.value).toBe(1)
  })

  it('已知词过滤后分页切片（A5）', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    manager.state.keyword = 'al'
    manager.state.pageSize = 10
    expect(manager.total.value).toBe(1)
    expect(manager.pagedItems.value.map((row) => row.id)).toEqual([2])
  })
})
