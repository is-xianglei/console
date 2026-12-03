<script setup lang="ts">
import { ref } from 'vue'
import type { ScriptVersion } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { versionSummary } from '../../script-model'

/**
 * 脚本历史版本：新版本在前（后端排序），第一行标「当前」；同一时间只展开一行看脚本全文。
 * 「恢复到编辑器」交给页面先关抽屉再弹确认；已发布时隐藏。没有对比功能（照参考）。
 */
defineOptions({ name: 'ScriptVersionsDrawer' })

defineProps<{
  versions: readonly ScriptVersion[] | null
  loading: boolean
  readonly: boolean
}>()

const emit = defineEmits<{
  close: []
  restore: [version: ScriptVersion]
}>()

const expandedId = ref<number | null>(null)

function toggle(id: number) {
  expandedId.value = expandedId.value === id ? null : id
}
</script>

<template>
  <USlideover
    :open="true"
    title="脚本历史版本"
    :ui="{ content: $style.drawer, body: $style.body }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <p v-if="loading" :class="$style.state" role="status">
        <UIcon name="i-lucide-loader-circle" class="animate-spin" />
        加载中...
      </p>
      <UEmpty v-else-if="!versions?.length" variant="naked" icon="i-lucide-history" title="还没有保存历史" />
      <ul v-else :class="$style.list">
        <li v-for="(version, index) in versions" :key="version.id" :class="$style.item">
          <div :class="$style.row">
            <span :class="$style.version" :data-current="index === 0 || undefined">v{{ version.version_no }}</span>
            <UBadge v-if="index === 0" label="当前" color="primary" variant="soft" size="xs" />
            <span :class="$style.time">{{ version.created_at ? formatDateTime(version.created_at) : '-' }}</span>
            <span :class="$style.summary">{{ versionSummary(version) }}</span>
            <UButton :label="expandedId === version.id ? '收起' : '查看'" color="neutral" variant="outline" size="xs" :aria-expanded="expandedId === version.id" @click="toggle(version.id)" />
            <UButton v-if="!readonly" label="恢复到编辑器" color="primary" variant="soft" size="xs" @click="emit('restore', version)" />
          </div>
          <pre v-if="expandedId === version.id" :class="$style.script">{{ version.script }}</pre>
        </li>
      </ul>
    </template>
  </USlideover>
</template>

<style module>
.drawer {
  width: min(100vw, 540px);
  max-width: none;
}

.body {
  padding: 16px;
}

.state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 0;
  padding: 64px 0;
  color: var(--text-dim);
  font-size: var(--fs-base);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.item {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
}

.version {
  display: inline-flex;
  min-width: 40px;
  height: 24px;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
  border-radius: var(--radius-md);
  background: var(--bg-surface);
  color: var(--text-muted);
  font-family: var(--font-code);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.version[data-current] {
  background: var(--accent-agent-dim);
  color: var(--ui-primary);
}

.time {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}

.summary {
  margin-left: auto;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.script {
  max-height: 288px;
  margin: 0;
  padding: 12px 14px;
  overflow: auto;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-family: var(--font-code);
  font-size: var(--fs-xs);
  line-height: 1.7;
}
</style>
