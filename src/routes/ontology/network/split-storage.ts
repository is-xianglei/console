/** 分栏宽度持久化：localStorage 在隐私模式、禁用存储时会直接抛错，读写都得兜住。 */
export interface SplitStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export function persistableStorage(): SplitStorage {
  return {
    getItem(key) {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    setItem(key, value) {
      try {
        localStorage.setItem(key, value)
      } catch {
        // 存不下就算了：分栏宽度只是本地偏好，不影响功能。
      }
    },
  }
}
