import { onBeforeUnmount, ref } from 'vue'
import { useToast } from '@nuxt/ui/composables'

/** 复制到剪贴板：成功后 2 秒内 copied 为该 key（按钮换成对勾），失败弹错误提示。 */
export function useCopy() {
  const toast = useToast()
  const copied = ref<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      toast.add({ title: '复制失败', color: 'error' })
      return
    }
    copied.value = key
    clearTimeout(timer)
    timer = setTimeout(() => {
      copied.value = null
    }, 2000)
  }

  onBeforeUnmount(() => clearTimeout(timer))

  return { copied, copy }
}
