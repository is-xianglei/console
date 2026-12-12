<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import * as fileAssetsApi from '@/http/data-integration/file-assets'
import { downloadPipelineFile } from '../pipelines/file-asset-actions'
import { fileDownloadErrorText } from '../pipelines/file-asset-model'
import { STEWARD_PATH } from '../pipelines/pipeline-model'

/**
 * 附件登录下载页（/file-assets/:assetId/download）：要求登录、不套外壳。复制的「登录地址」在其他设备打开后，
 * 未登录先去登录页再回到这里；进入后先 GET /file-assets/{id} 取文件名，再带登录态下载。
 * 过期、无权限都进入失败状态，只是文案不同（照参考）。
 */
defineOptions({ name: 'FileAssetDownloadPage' })

type Phase = 'downloading' | 'complete' | 'error'

const route = useRoute()
const assetId = computed(() => {
  const raw = route.params.assetId
  return String(Array.isArray(raw) ? raw[0] ?? '' : raw ?? '').trim()
})

const phase = ref<Phase>('downloading')
const fileName = ref('流水线附件')
const error = ref('')

async function startDownload() {
  if (!assetId.value) {
    error.value = '下载地址缺少附件编号。'
    phase.value = 'error'
    return
  }
  phase.value = 'downloading'
  error.value = ''
  try {
    const file = await fileAssetsApi.getFileAsset(assetId.value)
    fileName.value = file.name
    await downloadPipelineFile(file)
    phase.value = 'complete'
  } catch (caught) {
    error.value = fileDownloadErrorText(caught)
    phase.value = 'error'
  }
}

// setup 只执行一次，进入页面即触发一次下载
void startDownload()
</script>

<template>
  <main :class="$style.screen">
    <section :class="$style.card" aria-labelledby="file-download-title">
      <header :class="$style.header">
        <span :class="$style.headIcon" aria-hidden="true"><UIcon name="i-lucide-file-down" /></span>
        <h1 id="file-download-title" :class="$style.title">平台附件下载</h1>
      </header>

      <div :class="$style.body" aria-live="polite">
        <template v-if="phase === 'downloading'">
          <span :class="$style.stateIcon" data-tone="primary"><UIcon name="i-lucide-loader-circle" class="animate-spin" /></span>
          <h2 :class="$style.stateTitle">正在准备下载</h2>
          <p :class="$style.stateText">{{ fileName }}</p>
        </template>

        <template v-else-if="phase === 'complete'">
          <span :class="$style.stateIcon" data-tone="success"><UIcon name="i-lucide-circle-check" /></span>
          <h2 :class="$style.stateTitle">下载已开始</h2>
          <p :class="$style.stateText">{{ fileName }}；若浏览器没有响应，可以再次下载。</p>
          <UButton label="再次下载" icon="i-lucide-download" color="primary" :class="$style.stateAction" @click="startDownload" />
        </template>

        <template v-else>
          <span :class="$style.stateIcon" data-tone="error"><UIcon name="i-lucide-circle-x" /></span>
          <h2 :class="$style.stateTitle">附件下载失败</h2>
          <p role="alert" :class="$style.stateText">{{ error }}</p>
          <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" :class="$style.stateAction" @click="startDownload" />
        </template>
      </div>

      <footer :class="$style.footer">
        <UButton label="返回数据管家" icon="i-lucide-workflow" color="primary" variant="ghost" size="sm" :to="STEWARD_PATH" />
      </footer>
    </section>
  </main>
</template>

<style module>
/* 不套外壳，整页自己滚动（全局 body 是 overflow: hidden）。 */
.screen {
  display: grid;
  height: 100%;
  overflow-y: auto;
  place-items: center;
  padding: 40px 16px;
  background: var(--bg-surface);
  color: var(--text-primary);
}

.card {
  width: 100%;
  max-width: 448px;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
}

.headIcon {
  display: inline-flex;
  width: 36px;
  height: 36px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: var(--ui-primary);
  color: var(--ui-text-inverted);
}

.headIcon :global(svg) {
  width: 17px;
  height: 17px;
}

.title {
  margin: 0;
  font-size: var(--fs-base);
  font-weight: 600;
}

.body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px 24px;
  text-align: center;
}

.stateIcon {
  display: inline-flex;
  width: 48px;
  height: 48px;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
}

.stateIcon :global(svg) {
  width: 23px;
  height: 23px;
}

.stateIcon[data-tone='primary'] {
  background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
  color: var(--ui-primary);
}

.stateIcon[data-tone='success'] {
  background: color-mix(in srgb, var(--status-success) 14%, transparent);
  color: var(--status-success);
}

.stateIcon[data-tone='error'] {
  background: color-mix(in srgb, var(--status-error) 14%, transparent);
  color: var(--status-error);
}

.stateTitle {
  margin: 16px 0 0;
  font-size: var(--fs-md);
  font-weight: 600;
}

.stateText {
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.7;
  word-break: break-all;
}

.stateAction {
  margin-top: 20px;
}

.footer {
  display: flex;
  justify-content: flex-end;
  padding: 10px 16px;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
}
</style>
