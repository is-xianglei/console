<script setup lang="ts">
import { computed, ref } from 'vue'
import * as fileAssetsApi from '@/http/data-integration/file-assets'
import type { PipelineFileRef } from '@/interfaces/data-integration/model'
import { authenticatedDownloadUrl, downloadPipelineFile, ensureAnonymousUrl, writeClipboard } from '../../file-asset-actions'
import { formatFileSize } from '../../file-asset-model'
import { usePipelineToast } from '../../use-pipeline-toast'

/**
 * 输出单元格里的附件卡：文件名、大小，下载 / 登录地址 / 匿名链接 / 吊销（已有分享才显示，没有确认框）。
 * 任一操作进行中时全部按钮禁用，进行中的那个换成转圈。toast 文案照参考。
 * compact：编辑向导的样本表与分页表列宽固定 168px，按钮只留图标，文字放悬停提示。
 */
defineOptions({ name: 'FileRefActions' })

const props = withDefaults(defineProps<{
  file: PipelineFileRef
  compact?: boolean
}>(), {
  compact: false,
})

type Pending = 'download' | 'authenticated' | 'anonymous' | 'revoke'

const toast = usePipelineToast()
const pending = ref<Pending | null>(null)
const hasShare = ref(Boolean(props.file.share_url))
const busy = computed(() => pending.value !== null)

async function run(kind: Pending, action: () => Promise<void>) {
  if (pending.value) return
  pending.value = kind
  try {
    await action()
  } finally {
    pending.value = null
  }
}

function download() {
  return run('download', async () => {
    try {
      await downloadPipelineFile(props.file)
    } catch {
      toast.error('附件下载失败', '附件可能已过期或当前账号无权访问，请刷新执行结果后重试。')
    }
  })
}

function copyAuthenticated() {
  return run('authenticated', async () => {
    try {
      await writeClipboard(authenticatedDownloadUrl(props.file))
      toast.success('登录下载地址已复制', '在其他设备打开后，登录平台即可继续下载。')
    } catch {
      toast.error('复制失败', '浏览器拒绝了剪贴板访问，请稍后重试。')
    }
  })
}

function copyAnonymous() {
  return run('anonymous', async () => {
    try {
      const url = await ensureAnonymousUrl(props.file)
      hasShare.value = true
      await writeClipboard(url)
      toast.success('匿名分享地址已复制', '该地址长期有效且无需登录，可由平台用户随时吊销。')
    } catch {
      toast.error('匿名分享地址生成失败', '当前附件可能已过期、无权分享，或文件服务暂时不可用。')
    }
  })
}

function revoke() {
  return run('revoke', async () => {
    try {
      await fileAssetsApi.revokeFileAssetShare(props.file.id)
      hasShare.value = false
      toast.success('匿名分享已吊销', '旧地址已立即失效；再次复制匿名链接会生成新的长期地址。')
    } catch {
      toast.error('吊销失败', '仅附件所有者或管理员可以管理匿名分享，请稍后重试。')
    }
  })
}

interface ActionItem {
  key: Pending
  label: string
  /** 悬停提示（照参考的 title）；「下载」参考没有 title，为空。 */
  tip: string
  ariaLabel: string
  icon: string
  color: 'success' | 'neutral' | 'info' | 'error'
  onClick: () => Promise<void>
}

const actions = computed<ActionItem[]>(() => {
  const name = props.file.name
  const items: ActionItem[] = [
    { key: 'download', label: '下载', tip: '', ariaLabel: `下载附件 ${name}`, icon: 'i-lucide-download', color: 'success', onClick: download },
    { key: 'authenticated', label: '登录地址', tip: '复制跨设备登录后下载地址', ariaLabel: `复制 ${name} 的登录下载地址`, icon: 'i-lucide-link-2', color: 'neutral', onClick: copyAuthenticated },
    {
      key: 'anonymous',
      label: '匿名链接',
      tip: '复制长期有效、无需登录且可吊销的匿名分享地址',
      ariaLabel: `复制 ${name} 的匿名分享地址`,
      icon: hasShare.value ? 'i-lucide-copy' : 'i-lucide-earth',
      color: 'info',
      onClick: copyAnonymous,
    },
  ]
  if (hasShare.value) {
    // 参考的「吊销」平时没有图标（进行中才转圈）；compact 只留图标，补一个断链图标
    items.push({ key: 'revoke', label: '吊销', tip: '立即使当前匿名分享地址失效', ariaLabel: `吊销 ${name} 的匿名分享地址`, icon: 'i-lucide-link-2-off', color: 'error', onClick: revoke })
  }
  return items
})

/** compact 的按钮只有图标，悬停提示带上文案；常规按钮照参考，只有带 title 的才有提示。 */
function tooltipOf(action: ActionItem): string {
  if (!props.compact) return action.tip
  return action.tip ? `${action.label}：${action.tip}` : action.label
}
</script>

<template>
  <div :class="$style.card" :data-compact="compact || undefined">
    <div :class="$style.head">
      <UIcon name="i-lucide-paperclip" :class="$style.clip" aria-hidden="true" />
      <span :class="$style.name" :title="file.name">{{ file.name }}</span>
      <span :class="$style.size">{{ formatFileSize(file.size) }}</span>
    </div>
    <div :class="$style.actions" :data-busy="busy || undefined">
      <UTooltip v-for="action in actions" :key="action.key" :text="tooltipOf(action)" :disabled="!tooltipOf(action)">
        <UButton
          :icon="compact || action.key !== 'revoke' ? action.icon : undefined"
          :label="compact ? undefined : action.label"
          :color="action.color"
          variant="outline"
          size="xs"
          :square="compact"
          :loading="pending === action.key"
          :disabled="busy"
          :aria-label="action.ariaLabel"
          :class="$style.button"
          @click="action.onClick"
        />
      </UTooltip>
    </div>
  </div>
</template>

<style module>
.card {
  width: 292px;
  max-width: 100%;
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--status-success) 32%, var(--border));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-success) 7%, var(--bg-panel));
  white-space: normal;
}

.card[data-compact] {
  width: 100%;
  padding: 6px;
}

.head {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.clip {
  width: 12px;
  height: 12px;
  flex: none;
  color: var(--status-success);
}

.name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.size {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-micro);
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}

.button {
  background: var(--bg-panel);
}

.actions[data-busy] .button:disabled {
  cursor: wait;
  opacity: 0.6;
}
</style>
