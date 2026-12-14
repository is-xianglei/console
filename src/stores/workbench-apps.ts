import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import type { CustomWorkbenchApp } from '../interfaces/app/model'
import { useAuthStore } from './auth'

interface Catalog {
  apps: CustomWorkbenchApp[]
  hiddenAppIds: string[]
  sessionApps: Record<string, string>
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
  const apps = computed(() => catalog.value.apps)
  const hiddenAppIds = computed(() => catalog.value.hiddenAppIds)

  watch(scope, (key) => {
    catalog.value = emptyCatalog()
    if (!key) return
    try {
      catalog.value = readCatalog(key)
    } catch {
      // An unreadable browser catalog must not affect the workspace's chat history.
    }
  }, { immediate: true, flush: 'sync' })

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

  return { scope, apps, hiddenAppIds, createApp, removeApps, rememberSessionApp, forgetSessionApps, sessionAppId }
})
