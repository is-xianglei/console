import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { makeAccessPreview } from '@/http/access-control'
import type { AccessCommand, AccessData } from '@/interfaces/access-control'
import { useAuthStore } from '@/stores/auth'
import { applyAccessCommand } from './model'

export function useAccessData() {
  const auth = useAuthStore()
  const now = ref(Date.now())
  const data = shallowRef(makeAccessPreview(now.value))
  const storageError = ref('')
  const storageKey = computed(() => {
    const userId = auth.state.user?.id
    const workspaceId = auth.currentWorkspaceId ?? auth.currentWorkspace?.id
    return userId != null && workspaceId != null ? `console.access-preview.v1:${userId}:${workspaceId}` : null
  })
  let seed = data.value
  let clock: ReturnType<typeof setInterval> | undefined

  function readData(key: string): AccessData {
    const raw = localStorage.getItem(key)
    if (raw) {
      const saved = JSON.parse(raw) as AccessData | null
      if (!saved || !Array.isArray(saved.roles) || !Array.isArray(saved.permissions) || !Array.isArray(saved.requests)) {
        throw new Error('Unrecognized access-control preview data')
      }
      return saved
    }
    localStorage.setItem(key, JSON.stringify(seed))
    return seed
  }

  function reload() {
    now.value = Date.now()
    try {
      data.value = storageKey.value ? readData(storageKey.value) : data.value
      storageError.value = ''
      return true
    } catch {
      storageError.value = '无法读取本地预览，请检查浏览器存储后刷新列表。'
      return false
    }
  }

  function commit(command: AccessCommand) {
    now.value = Date.now()
    try {
      const key = storageKey.value
      const current = key ? readData(key) : data.value
      const result = applyAccessCommand(current, command, auth.state.user?.username || '当前用户', now.value)
      if ('error' in result) {
        data.value = current
        return result.error
      }
      if (key) localStorage.setItem(key, JSON.stringify(result.data))
      data.value = result.data
      storageError.value = ''
      return ''
    } catch {
      return '无法保存本地预览，请检查浏览器的存储空间与权限。'
    }
  }

  function onStorage(event: StorageEvent) {
    if (storageKey.value && event.key === storageKey.value) reload()
  }

  watch(storageKey, () => {
    seed = makeAccessPreview()
    data.value = seed
    reload()
  }, { immediate: true, flush: 'sync' })
  onMounted(() => {
    clock = setInterval(() => { now.value = Date.now() }, 15_000)
    window.addEventListener('storage', onStorage)
  })
  onUnmounted(() => {
    clearInterval(clock)
    window.removeEventListener('storage', onStorage)
  })

  return { data, now, storageError, storageKey, reload, commit }
}
