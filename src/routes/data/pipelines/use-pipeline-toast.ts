import { useToast } from '@nuxt/ui/composables'

/** 跳转按钮（如「前往数据任务池」）。 */
export interface ToastAction {
  label: string
  onClick: () => void
}

/**
 * 流水线页面的提示：照参考的 success / error / warning / info 四类，标题 + 可选描述，
 * 颜色与图标统一在这里，页面只关心文案。
 */
export function usePipelineToast() {
  const toast = useToast()
  const show = (color: 'success' | 'error' | 'warning' | 'info', icon: string) =>
    (title: string, description?: string, action?: ToastAction) => {
      toast.add({
        title,
        description,
        color,
        icon,
        actions: action ? [{ label: action.label, color: 'neutral', variant: 'outline', size: 'xs', onClick: action.onClick }] : undefined,
      })
    }
  return {
    success: show('success', 'i-lucide-circle-check'),
    error: show('error', 'i-lucide-circle-alert'),
    warning: show('warning', 'i-lucide-triangle-alert'),
    info: show('info', 'i-lucide-info'),
  }
}
