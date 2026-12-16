import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive, type EffectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { getGroupList, getGroupMemberList } from '@/http/group'
import { deleteUser, getUserList } from '@/http/user'
import { getWorkspaceMemberList } from '@/http/workspace'
import type { GroupResponse } from '@/interfaces/group/model'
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
  return { id: userId, workspace_id: 3, user_id: userId, username: `u${userId}`, email: `u${userId}@example.com`, roles: role === 'admin' ? [{ id: 1, code: 'admin', name: 'Admin', is_system: true }] : [], created_at: '2026-08-01T00:00:00Z' }
}

function group(id: number): GroupResponse {
  return {
    id, workspace_id: 3, name: `群组 ${id}`, slug: `group-${id}`, group_type: 'team', created_by: 1,
    owner_id: 1, visibility: 'workspace', join_mode: 'invite', is_active: true, created_at: '', updated_at: '',
  }
}

beforeEach(() => {
  scope = effectScope()
  vi.resetAllMocks()
  routeState.query = {}
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() })
  setActivePinia(createPinia())
  useAuthStore().state.user = { ...user(1, 'me'), is_platform_admin: true }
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

  it('部门切换后由服务端按 department_id 查询，页码归 1', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    vi.mocked(getUserList).mockClear()
    vi.mocked(getUserList).mockResolvedValue([user(2, 'alice')])

    manager.state.page = 4
    manager.selectDepartment('5')
    await manager.loadPage()

    expect(manager.page.value).toBe(1)
    expect(getUserList).toHaveBeenLastCalledWith({ department_id: 5, limit: 21, offset: 0 })
    expect(manager.pagedItems.value.map((person) => person.id)).toEqual([2])
  })

  it('群组切换后由服务端按 group_id 查询，不再依赖前端群组成员名单做列表数据源', async () => {
    vi.mocked(getGroupList).mockResolvedValue([group(5)])
    const manager = createManager({ includeGroups: true })
    await manager.loadAll(3)
    vi.mocked(getUserList).mockClear()
    vi.mocked(getUserList).mockResolvedValue([user(3, 'bob')])

    manager.selectScope({ kind: 'group', id: '5' })
    await manager.loadPage()

    expect(manager.departmentId.value).toBe('')
    expect(manager.page.value).toBe(1)
    expect(getUserList).toHaveBeenLastCalledWith({ group_id: 5, limit: 21, offset: 0 })
    expect(manager.pagedItems.value.map((person) => person.id)).toEqual([3])
  })

  it('分页使用 limit + offset 请求服务端，并多取一条判断是否有下一页', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    vi.mocked(getUserList).mockClear()
    manager.pageSize.value = 20
    manager.page.value = 2
    vi.mocked(getUserList).mockResolvedValue(Array.from({ length: 21 }, (_, index) => user(100 - index, `u${100 - index}`)))

    await manager.loadPage()

    expect(getUserList).toHaveBeenLastCalledWith({ limit: 21, offset: 20 })
    expect(manager.pagedItems.value).toHaveLength(20)
    expect(manager.total.value).toBe(41)
  })

  it('关键词按后端能力映射到 username 或 phone', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    vi.mocked(getUserList).mockClear()

    manager.state.keyword = 'alice'
    await manager.loadPage()
    expect(getUserList).toHaveBeenLastCalledWith({ username: 'alice', limit: 21, offset: 0 })

    manager.state.keyword = '+86 138-0013-8000'
    await manager.loadPage()
    expect(getUserList).toHaveBeenLastCalledWith({ phone: '+86 138-0013-8000', limit: 21, offset: 0 })
  })

  it('组织范围与关键词条件一起传给后端；部门和群组在 UI 中互斥', async () => {
    const manager = createManager({ includeGroups: true })
    await manager.loadAll(3)
    vi.mocked(getUserList).mockClear()

    manager.state.keyword = 'alice'
    manager.selectDepartment('12')
    await manager.loadPage()
    expect(getUserList).toHaveBeenLastCalledWith({
      department_id: 12,
      username: 'alice',
      limit: 21,
      offset: 0,
    })

    manager.selectScope({ kind: 'group', id: '8' })
    await manager.loadPage()
    expect(getUserList).toHaveBeenLastCalledWith({
      group_id: 8,
      username: 'alice',
      limit: 21,
      offset: 0,
    })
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

  it('服务端返回不足一页时 total 使用当前 offset + 实际条数', async () => {
    const manager = createManager()
    await manager.loadAll(3)
    vi.mocked(getUserList).mockResolvedValue([user(2, 'alice')])
    manager.pageSize.value = 10
    manager.page.value = 3

    await manager.loadPage()

    expect(getUserList).toHaveBeenLastCalledWith({ limit: 11, offset: 20 })
    expect(manager.total.value).toBe(21)
    expect(manager.pagedItems.value.map((row) => row.id)).toEqual([2])
  })
})
