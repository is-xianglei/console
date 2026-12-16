import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { listApplications } from '@/http/applications'
import type { ApplicationResponse } from '@/interfaces/application/model'
import type { AppDraftSnapshot, CustomWorkbenchApp, WorkbenchAppLifecycle } from '../interfaces/app/model'
import { useAuthStore } from './auth'

interface Catalog {
  apps: CustomWorkbenchApp[]
  hiddenAppIds: string[]
  sessionApps: Record<string, string>
}

export function createInitialAppDraft(): AppDraftSnapshot {
  return { revision: 1, summaryVersion: '1.3.0', summarySource: 'orders' }
}

function emptyCatalog(): Catalog {
  return { apps: [], hiddenAppIds: [], sessionApps: {} }
}

function readCatalog(key: string): Catalog {
  const raw = localStorage.getItem(key)
  if (!raw) return emptyCatalog()
  const saved = JSON.parse(raw) as Partial<Catalog> | null
  if (!Array.isArray(saved?.apps) || !Array.isArray(saved.hiddenAppIds) || !saved.sessionApps || typeof saved.sessionApps !== 'object') {
    throw new Error('应用配置格式无效')
  }
  return { apps: saved.apps, hiddenAppIds: saved.hiddenAppIds, sessionApps: saved.sessionApps }
}

export const useWorkbenchAppsStore = defineStore('workbench-apps', () => {
  const auth = useAuthStore()
  const scope = computed(() => {
    const userId = auth.state.user?.id
    const workspaceId = auth.currentWorkspaceId
    return userId != null && workspaceId != null ? `console.workbench-apps.v1:${userId}:${workspaceId}` : null
  })
  const catalog = shallowRef(emptyCatalog())
  const remoteApps = shallowRef<CustomWorkbenchApp[]>([])
  let scopeGeneration = 0
  let remoteAppsGeneration = 0
  const apps = computed(() => [...remoteApps.value, ...catalog.value.apps])
  const hiddenAppIds = computed(() => catalog.value.hiddenAppIds)

  watch(scope, (key) => {
    scopeGeneration += 1
    catalog.value = emptyCatalog()
    remoteApps.value = []
    if (!key) return
    try {
      catalog.value = readCatalog(key)
    } catch {
      // An unreadable browser catalog must not affect the workspace's chat history.
    }
    void refreshRemoteApps(key, scopeGeneration)
  }, { immediate: true, flush: 'sync' })

  function mapRemoteApp(item: ApplicationResponse): CustomWorkbenchApp {
    const releaseId = Number(item.ontology_release_id)
    return {
      id: String(item.id),
      applicationId: item.id,
      name: item.name,
      description: item.description,
      ontologyId: item.ontology_id,
      ontologyName: `本体 #${item.ontology_id}`,
      releaseId: Number.isFinite(releaseId) ? releaseId : 0,
      releaseVersion: item.ontology_release_version || '已绑定发布版',
    }
  }

  async function refreshRemoteApps(
    expectedScope: string | null = scope.value,
    expectedGeneration: number = scopeGeneration,
  ): Promise<void> {
    if (!expectedScope) return
    const requestGeneration = ++remoteAppsGeneration
    try {
      const result = await listApplications()
      if (
        requestGeneration !== remoteAppsGeneration
        || expectedGeneration !== scopeGeneration
        || expectedScope !== scope.value
      ) return
      remoteApps.value = result.items.map(mapRemoteApp)
    } catch {
      // 应用列表不可用时仍然保留本地内置应用和已有会话。
    }
  }

  function registerRemoteApp(item: ApplicationResponse, release: { id: number; version: string }): CustomWorkbenchApp {
    remoteAppsGeneration += 1
    const app: CustomWorkbenchApp = {
      ...mapRemoteApp(item),
      releaseId: release.id,
      releaseVersion: release.version,
    }
    remoteApps.value = [app, ...remoteApps.value.filter((existing) => existing.id !== app.id)]
    return app
  }

  function updateCatalog(update: (current: Catalog) => Catalog) {
    const key = scope.value
    if (!key) throw new Error('当前工作区不可用')
    // Read the latest browser copy before applying this update.
    const next = update(readCatalog(key))
    localStorage.setItem(key, JSON.stringify(next))
    catalog.value = next
  }

  function createApp(input: Omit<CustomWorkbenchApp, 'id'>) {
    const app = { ...input, id: `custom-${crypto.randomUUID()}` }
    updateCatalog((current) => ({ ...current, apps: [app, ...current.apps] }))
    return app
  }

  function updateLifecycle(id: string, update: (lifecycle: WorkbenchAppLifecycle) => WorkbenchAppLifecycle) {
    updateCatalog((current) => {
      const app = current.apps.find((item) => item.id === id)
      if (!app) throw new Error('当前工作区没有此应用')
      const lifecycle = app.lifecycle ?? {
        draft: createInitialAppDraft(), versions: [], current: null,
      }
      const updated = { ...app, lifecycle: update(lifecycle) }
      return { ...current, apps: current.apps.map((item) => item.id === id ? updated : item) }
    })
  }

  function removeApps(ids: readonly string[], sessionIds: readonly string[]) {
    updateCatalog((current) => {
      const sessionApps = { ...current.sessionApps }
      for (const id of sessionIds) delete sessionApps[id]
      const hiddenAppIds = [...new Set([...current.hiddenAppIds, ...ids.filter((id) => !id.startsWith('custom-'))])]
      return { apps: current.apps.filter((app) => !ids.includes(app.id)), hiddenAppIds, sessionApps }
    })
  }

  function rememberSessionApp(sessionId: string, appId: string): boolean {
    if (!scope.value) return false
    try {
      updateCatalog((current) => ({ ...current, sessionApps: { ...current.sessionApps, [sessionId]: appId } }))
      return true
    } catch {
      return false
    }
  }

  function forgetSessionApps(ids: readonly string[]) {
    if (!ids.some((id) => catalog.value.sessionApps[id])) return
    try {
      updateCatalog((current) => {
        const sessionApps = { ...current.sessionApps }
        for (const id of ids) delete sessionApps[id]
        return { ...current, sessionApps }
      })
    } catch {
      // The server has already removed the conversations. Stale local IDs are harmless.
    }
  }

  function sessionAppId(sessionId: string) {
    return catalog.value.sessionApps[sessionId]
  }

  return {
    scope,
    apps,
    hiddenAppIds,
    createApp,
    registerRemoteApp,
    refreshRemoteApps,
    updateLifecycle,
    removeApps,
    rememberSessionApp,
    forgetSessionApps,
    sessionAppId,
  }
})
