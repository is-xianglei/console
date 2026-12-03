<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StewardArtifact } from '@/interfaces/data-integration/model'
import { formatFileSize } from '../../../file-asset-model'
import { artifactSourceLabel, buildStewardTreeRows, stewardDirectoryPaths } from '../../steward-model'

/**
 * 会话隔离空间（照参考）：左栏上传 / 一键打包、文件树（目录默认折叠、可展开收起）、刷新；右栏选中文件的标题、下载、删除与预览。
 * 会话文件接口未接入：files 由页面传入（当前为空），disabledReason 有值时上传、打包、刷新、下载、删除都置灰并悬停提示原因，
 * 预览区只给参考的「暂无在线预览」说明。
 */
defineOptions({ name: 'StewardWorkspaceModal' })

const props = defineProps<{
  files: readonly StewardArtifact[]
  disabledReason?: string
}>()

const emit = defineEmits<{
  close: []
}>()

const selectedId = ref<string | null>(props.files[0]?.id ?? null)
const collapsed = ref<Set<string>>(new Set())
let knownPaths = new Set<string>()

const allPaths = computed(() => stewardDirectoryPaths(props.files))
const rows = computed(() => buildStewardTreeRows(props.files, collapsed.value))
const selectedFile = computed(() => props.files.find((file) => file.id === selectedId.value) ?? null)
const actionsDisabled = computed(() => Boolean(props.disabledReason))

// 新出现的目录默认折叠，已消失的目录从折叠集合里移除（照参考）
watch(allPaths, (paths) => {
  const next = new Set([...collapsed.value].filter((path) => paths.has(path)))
  paths.forEach((path) => {
    if (!knownPaths.has(path)) next.add(path)
  })
  collapsed.value = next
  knownPaths = new Set(paths)
}, { immediate: true })

// 文件列表变化后选中项不存在时选第一个
watch(() => props.files, (files) => {
  if (!files.some((file) => file.id === selectedId.value)) selectedId.value = files[0]?.id ?? null
})

function toggleDirectory(path: string) {
  const next = new Set(collapsed.value)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  collapsed.value = next
}

function fileMeta(file: StewardArtifact): string {
  const chars = file.extractedChars > 0 ? ` · 已解析 ${file.extractedChars.toLocaleString()} 字` : ''
  return `${artifactSourceLabel(file.source)} · ${formatFileSize(file.size)}${chars}`
}
</script>

<template>
  <UModal :open="true" title="会话隔离空间" :ui="{ content: `${$style.dialog} divide-y-0` }" @update:open="(open: boolean) => { if (!open) emit('close') }">
    <template #content>
      <header :class="$style.header">
        <div :class="$style.headText">
          <h3 :class="$style.title"><UIcon name="i-lucide-folder-open" /> 会话隔离空间</h3>
          <p :class="$style.subtitle">上传件和网页下载件仅在此会话可见；打包不包含浏览器登录态</p>
        </div>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭会话文件" @click="emit('close')" />
      </header>

      <div :class="$style.main">
        <aside :class="$style.side">
          <div :class="$style.sideActions">
            <UTooltip :text="disabledReason" :disabled="!disabledReason">
              <span :class="$style.tipWrap">
                <UButton label="上传文件" icon="i-lucide-upload" color="primary" block :disabled="actionsDisabled" />
              </span>
            </UTooltip>
            <UTooltip :text="disabledReason" :disabled="!disabledReason">
              <span :class="$style.tipWrap">
                <UButton label="一键打包" icon="i-lucide-file-archive" color="neutral" variant="outline" block :disabled="actionsDisabled" />
              </span>
            </UTooltip>
          </div>
          <div :class="$style.treeHead">
            <span :class="$style.treeTitle">文件树 <span :class="$style.treeCount">({{ files.length }})</span></span>
            <UTooltip :text="disabledReason" :disabled="!disabledReason">
              <span :class="$style.tipWrap">
                <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="xs" square aria-label="刷新会话文件" :disabled="actionsDisabled" />
              </span>
            </UTooltip>
          </div>
          <div :class="$style.tree">
            <div v-if="files.length === 0" :class="$style.treeEmpty">当前会话还没有文件</div>
            <template v-else>
              <template v-for="row in rows" :key="row.key">
                <button
                  v-if="row.type === 'directory'"
                  type="button"
                  :class="$style.dirRow"
                  :style="{ paddingLeft: `${8 + row.depth * 16}px` }"
                  :aria-expanded="!collapsed.has(row.path)"
                  :aria-label="`${row.name}，下一级 ${row.childCount} 项`"
                  @click="toggleDirectory(row.path)"
                >
                  <UIcon :name="collapsed.has(row.path) ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'" :class="$style.dirChevron" />
                  <UIcon :name="collapsed.has(row.path) ? 'i-lucide-folder' : 'i-lucide-folder-open'" :class="$style.dirIcon" />
                  <span :class="$style.rowName">{{ row.name }}</span>
                  <span :class="$style.dirCount" aria-hidden="true">{{ row.childCount }}</span>
                </button>
                <button
                  v-else
                  type="button"
                  :class="$style.fileRow"
                  :style="{ paddingLeft: `${25 + row.depth * 16}px` }"
                  :data-selected="selectedId === row.file.id || undefined"
                  :title="row.file.relativePath || row.file.filename"
                  @click="selectedId = row.file.id"
                >
                  <UIcon name="i-lucide-file-text" :class="$style.fileIcon" />
                  <span :class="$style.fileText">
                    <span :class="$style.rowName">{{ row.name }}</span>
                    <span :class="$style.fileSize">{{ formatFileSize(row.file.size) }}</span>
                  </span>
                </button>
              </template>
            </template>
          </div>
        </aside>

        <section :class="$style.content">
          <template v-if="selectedFile">
            <div :class="$style.fileHead">
              <span :class="$style.fileBadge"><UIcon name="i-lucide-file-text" /></span>
              <div :class="$style.fileHeadText">
                <p :class="$style.fileName" :title="selectedFile.filename">{{ selectedFile.filename }}</p>
                <p :class="$style.fileMeta">{{ fileMeta(selectedFile) }}</p>
              </div>
              <UTooltip :text="disabledReason || '下载文件'">
                <span :class="$style.tipWrap">
                  <UButton label="下载" icon="i-lucide-download" color="neutral" variant="outline" size="xs" :disabled="actionsDisabled" />
                </span>
              </UTooltip>
              <UTooltip :text="disabledReason || '删除文件'">
                <span :class="$style.tipWrap">
                  <UButton label="删除" icon="i-lucide-trash-2" color="error" variant="outline" size="xs" :disabled="actionsDisabled" />
                </span>
              </UTooltip>
            </div>
            <div :class="$style.previewWrap">
              <div :class="$style.preview">
                <div :class="$style.previewEmpty">
                  <UIcon name="i-lucide-file-text" :class="$style.previewIcon" />
                  <p>{{ selectedFile.extractError || '此文件暂无可用的在线预览，可下载后使用本地应用打开。' }}</p>
                </div>
              </div>
            </div>
          </template>
          <div v-else :class="$style.contentEmpty">
            <UIcon name="i-lucide-folder-open" :class="$style.contentEmptyIcon" />
            <p>从左侧文件树选择文件后查看内容</p>
          </div>
        </section>
      </div>
    </template>
  </UModal>
</template>

<style module>
.dialog {
  display: flex;
  width: min(1040px, calc(100vw - 40px));
  max-width: none;
  height: 76vh;
  min-height: 520px;
  flex-direction: column;
  overflow: hidden;
}

.header {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}

.headText {
  min-width: 0;
}

.title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-md);
  font-weight: 600;
}

.title :global(svg) {
  width: 16px;
  height: 16px;
  color: var(--ui-primary);
}

.subtitle {
  margin: 2px 0 0;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.main {
  display: flex;
  min-height: 0;
  flex: 1;
}

.side {
  display: flex;
  width: 300px;
  flex: none;
  flex-direction: column;
  border-right: 1px solid var(--border);
  background: var(--bg-surface);
}

.sideActions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid var(--border);
}

/* 置灰按钮不响应指针事件，悬停提示挂在外层 span 上 */
.tipWrap {
  display: inline-flex;
  min-width: 0;
}

.sideActions .tipWrap {
  display: flex;
}

.treeHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 8px;
}

.treeTitle {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.treeCount {
  color: var(--text-dim);
  font-weight: 400;
}

.tree {
  min-height: 0;
  flex: 1;
  padding: 4px 8px 12px;
  overflow-y: auto;
}

.treeEmpty {
  margin: 0 4px;
  padding: 48px 12px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
  color: var(--text-dim);
  font-size: var(--fs-sm);
  text-align: center;
}

.dirRow,
.fileRow {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 6px;
  padding-right: 8px;
  border-radius: var(--radius-md);
  color: var(--text-muted);
  text-align: left;
  transition: background var(--dur-fast);
}

.dirRow {
  height: 32px;
  font-size: var(--fs-sm);
  font-weight: 500;
}

.fileRow {
  min-height: 36px;
  gap: 8px;
  padding-top: 6px;
  padding-bottom: 6px;
}

.dirRow:hover,
.fileRow:hover {
  background: var(--bg-panel);
}

.fileRow[data-selected] {
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.dirChevron {
  width: 13px;
  height: 13px;
  flex: none;
}

.dirIcon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--status-warning);
}

.rowName {
  display: block;
  min-width: 0;
  flex: 1;
  overflow: hidden;
  font-size: var(--fs-sm);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dirCount {
  flex: none;
  margin-left: auto;
  color: var(--text-dim);
  font-size: var(--fs-micro);
  font-variant-numeric: tabular-nums;
}

.fileIcon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--text-dim);
}

.fileRow[data-selected] .fileIcon {
  color: var(--ui-primary);
}

.fileText {
  min-width: 0;
  flex: 1;
}

.fileSize {
  display: block;
  margin-top: 2px;
  color: var(--text-dim);
  font-size: var(--fs-micro);
}

.content {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  background: var(--bg-panel);
}

.fileHead {
  display: flex;
  min-height: 58px;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
}

.fileBadge {
  display: inline-flex;
  width: 36px;
  height: 36px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.fileBadge :global(svg) {
  width: 16px;
  height: 16px;
}

.fileHeadText {
  min-width: 0;
  flex: 1;
}

.fileName {
  margin: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fileMeta {
  margin: 2px 0 0;
  overflow: hidden;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.previewWrap {
  min-height: 0;
  flex: 1;
  padding: 12px;
  overflow: hidden;
  background: var(--bg-surface);
}

.preview {
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
}

.previewEmpty,
.contentEmpty {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 32px;
  color: var(--text-dim);
  font-size: var(--fs-base);
  text-align: center;
}

.previewEmpty p,
.contentEmpty p {
  margin: 0;
}

.previewIcon {
  width: 30px;
  height: 30px;
  opacity: 0.35;
}

.contentEmptyIcon {
  width: 32px;
  height: 32px;
  opacity: 0.3;
}
</style>
