import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listApplications } from '@/http/applications'
import type { ApplicationResponse } from '@/interfaces/application/model'
import { useAuthStore } from './auth'
import { useWorkbenchAppsStore } from './workbench-apps'

vi.mock('@/http/applications', () => ({
  listApplications: vi.fn(),
}))

const release = { name: '物流助手', ontologyId: 9, ontologyName: '物流', releaseId: 20, releaseVersion: 'v3' }

function changeIdentity(userId: number, workspaceId: number) {
  const auth = useAuthStore()
  auth.state.user = { id: userId, username: 'test', email: 'test@example.com', created_at: '' }
  auth.state.accessToken = `token.${btoa(JSON.stringify({ workspace_id: workspaceId }))}.signature`
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(listApplications).mockReset()
  vi.mocked(listApplications).mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100 })
  changeIdentity(1, 1)
})

describe('工作台应用配置', () => {
  it('恢复绑定的发布版本和关联会话，并按用户及工作区隔离', () => {
    const store = useWorkbenchAppsStore()
    const app = store.createApp(release)
    expect(store.rememberSessionApp('42', app.id)).toBe(true)

    changeIdentity(1, 2)
    expect(store.apps).toEqual([])
    expect(store.sessionAppId('42')).toBeUndefined()
    changeIdentity(2, 1)
    expect(store.apps).toEqual([])

    setActivePinia(createPinia())
    changeIdentity(1, 1)
    const restored = useWorkbenchAppsStore()
    expect(restored.apps).toEqual([{ ...release, id: app.id }])
    expect(restored.sessionAppId('42')).toBe(app.id)
  })

  it('移除应用和关联会话配置，保留其他应用的数据', () => {
    const store = useWorkbenchAppsStore()
    const removed = store.createApp(release)
    const kept = store.createApp({ ...release, name: '另一个应用' })
    store.rememberSessionApp('42', removed.id)
    store.rememberSessionApp('43', kept.id)

    store.removeApps([removed.id, 'health'], ['42'])
    expect(store.apps).toEqual([kept])
    expect(store.hiddenAppIds).toEqual(['health'])
    expect(store.sessionAppId('42')).toBeUndefined()
    expect(store.sessionAppId('43')).toBe(kept.id)
  })

  it('工作区切换后忽略旧工作区的延迟应用列表', async () => {
    let resolveFirst: ((value: { items: ApplicationResponse[]; total: number; page: number; page_size: number }) => void) | undefined
    let resolveSecond: ((value: { items: ApplicationResponse[]; total: number; page: number; page_size: number }) => void) | undefined
    vi.mocked(listApplications)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve }))

    const store = useWorkbenchAppsStore()
    const firstRequest = {
      id: '1', workspace_id: 1, developer_user_id: 1, name: '工作区一应用', description: '',
      visibility: 'private' as const, ontology_id: 9, ontology_release_id: '20', ontology_release_version: 'v1',
      draft_revision_id: null, current_version_id: null, updated_at: '',
    }
    const secondRequest = { ...firstRequest, id: '2', workspace_id: 2, name: '工作区二应用' }

    changeIdentity(1, 2)
    resolveSecond?.({ items: [secondRequest], total: 1, page: 1, page_size: 100 })
    await Promise.resolve()
    resolveFirst?.({ items: [firstRequest], total: 1, page: 1, page_size: 100 })
    await Promise.resolve()

    expect(store.apps.map((app) => app.name)).toEqual(['工作区二应用'])
  })
})
