<script setup lang="ts">
import type { StewardPipeline } from '@/interfaces/data-integration/model'
import { stewardN8nUrl } from '../../steward-model'

/**
 * 可编排流水线面板（照参考）：标题 + 手动刷新；卡片显示名称、徽标、描述，右侧「编辑」打开编辑向导、「访问」新标签打开 n8n 编辑器
 * （缺 n8n 地址或工作流 ID 时不显示）。点击卡片展开 / 收起（同一时间只展开一张，操作目标选中时也会展开）。
 * 参考展开后的节点连线图与 n8n 可达性来自 /steward/pipelines/{id}，这里没有对应数据，展开只高亮卡片。
 */
defineOptions({ name: 'StewardManagedPipelinesPanel' })

defineProps<{
  records: readonly StewardPipeline[]
  loading: boolean
  expandedId: string | null
  n8nApiUrl: string
}>()

const emit = defineEmits<{
  expand: [recordId: string | null]
  refresh: []
  openWizard: [pipelineId: number]
}>()

function openN8n(url: string) {
  window.open(url, '_blank', 'noopener')
}
</script>

<template>
  <aside :class="$style.panel" aria-label="可编排流水线">
    <div :class="$style.head">
      <div :class="$style.headText">
        <h2 :class="$style.title"><UIcon name="i-lucide-workflow" /> 可编排流水线</h2>
        <p :class="$style.subtitle">此工作区只展示处于未发布的n8n流水线</p>
      </div>
      <UButton label="手动刷新" icon="i-lucide-refresh-cw" color="primary" variant="soft" size="xs" @click="emit('refresh')" />
    </div>

    <div :class="$style.body">
      <p v-if="loading" :class="$style.loading">加载中…</p>
      <div v-else-if="records.length === 0" :class="$style.empty">
        <UIcon name="i-lucide-workflow" :class="$style.emptyIcon" />
        <p :class="$style.emptyTitle">还没有可编排的 n8n 流水线</p>
        <p :class="$style.emptyText">在左侧对话里让数据管家新建一条试试</p>
      </div>
      <div v-else :class="$style.list">
        <div v-for="record in records" :key="record.id" :class="$style.card" :data-expanded="expandedId === record.id || undefined">
          <div :class="$style.cardHead">
            <button type="button" :class="$style.toggle" :aria-expanded="expandedId === record.id" @click="emit('expand', expandedId === record.id ? null : record.id)">
              <UIcon :name="expandedId === record.id ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" :class="$style.chevron" />
              <span :class="$style.cardText">
                <span :class="$style.nameLine">
                  <span :class="$style.name">{{ record.name }}</span>
                  <UBadge v-if="record.pipelineStatus === 'published'" label="已发布" color="primary" variant="outline" size="xs" />
                  <UBadge v-if="record.active" label="n8n 已激活" color="success" variant="outline" size="xs" />
                </span>
                <span v-if="record.description" :class="$style.description">{{ record.description }}</span>
              </span>
            </button>
            <UButton
              label="编辑"
              icon="i-lucide-pencil"
              color="primary"
              variant="outline"
              size="xs"
              title="打开编辑向导"
              @click="record.pipelineId !== null && emit('openWizard', record.pipelineId)"
            />
            <UButton
              v-if="stewardN8nUrl(record, n8nApiUrl)"
              label="访问"
              icon="i-lucide-external-link"
              color="info"
              variant="outline"
              size="xs"
              title="跳转 n8n 工作流"
              @click="openN8n(stewardN8nUrl(record, n8nApiUrl))"
            />
          </div>
        </div>
      </div>
    </div>
  </aside>
</template>

<style module>
.panel {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--bg-panel);
}

.head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}

.headText {
  min-width: 0;
}

.title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-md);
  font-weight: 600;
}

.title :global(svg) {
  width: 15px;
  height: 15px;
  color: var(--ui-primary);
}

.subtitle {
  margin: 2px 0 0;
  overflow: hidden;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.body {
  min-height: 0;
  flex: 1;
  padding: 12px;
  overflow-y: auto;
  scrollbar-width: none;
}

.loading {
  margin: 0;
  padding: 24px;
  color: var(--text-dim);
  font-size: var(--fs-base);
  text-align: center;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  background: var(--bg-surface);
  color: var(--text-dim);
  text-align: center;
}

.emptyIcon {
  width: 28px;
  height: 28px;
  opacity: 0.3;
}

.emptyTitle {
  margin: 0;
  font-size: var(--fs-base);
}

.emptyText {
  margin: 0;
  font-size: var(--fs-sm);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.card {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
  transition: border-color var(--dur-fast), background var(--dur-fast);
}

.card:hover {
  border-color: var(--border-visible);
}

.card[data-expanded] {
  border-color: color-mix(in srgb, var(--ui-primary) 35%, transparent);
  background: var(--accent-agent-dim);
}

.cardHead {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 14px;
}

.toggle {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: flex-start;
  gap: 8px;
  text-align: left;
}

.chevron {
  width: 14px;
  height: 14px;
  flex: none;
  margin-top: 3px;
  color: var(--text-dim);
}

.cardText {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
}

.nameLine {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.name {
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.description {
  margin-top: 2px;
  overflow: hidden;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
