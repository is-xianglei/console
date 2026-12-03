<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import * as tasksApi from '@/http/data-integration/pipeline-tasks'
import type { PipelineTask } from '@/interfaces/data-integration/model'
import { LINKED_TASK_PREVIEW_SIZE, linkedTaskStatus, moreTasksText, taskPoolLink } from '../../pipeline-model'

/**
 * 关联任务气泡：点开先在列内预览任务名称与运行状态（首次打开才取 GET /pipeline-tasks?pipeline_id=&page=1&page_size=5，
 * 结果缓存；失败也缓存，不重试），确认后再跳数据任务池并按该流水线筛选（照参考）。
 */
defineOptions({ name: 'PipelineTaskPopover' })

const props = defineProps<{
  pipelineId: number
  taskCount: number
}>()

const router = useRouter()
const open = ref(false)
const tasks = ref<PipelineTask[] | null>(null)
const failed = ref(false)
let requested = false

async function load() {
  if (requested) return
  requested = true
  try {
    const page = await tasksApi.listPipelineTasks({ pipeline_id: props.pipelineId, page: 1, page_size: LINKED_TASK_PREVIEW_SIZE })
    tasks.value = Array.isArray(page.items) ? page.items : []
  } catch {
    failed.value = true
  }
}

function onOpenChange(value: boolean) {
  open.value = value
  if (value) void load()
}

function goTaskPool() {
  open.value = false
  void router.push(taskPoolLink(props.pipelineId))
}
</script>

<template>
  <UPopover :open="open" :content="{ align: 'center' }" @update:open="onOpenChange">
    <!-- 弹出层的触发器不再套 UTooltip（两层 as-child 会让定位锚点丢失），悬停说明用 title -->
    <UButton
      :label="`${taskCount} 个任务`"
      icon="i-lucide-list-checks"
      color="primary"
      variant="ghost"
      size="xs"
      title="预览关联任务，确认后再跳转"
      :class="$style.trigger"
    />

    <template #content>
      <div :class="$style.panel">
        <p :class="$style.title">关联数据任务</p>
        <p v-if="failed" :class="$style.state" data-tone="error">任务信息加载失败，请稍后重试。</p>
        <p v-else-if="tasks === null" :class="$style.state">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />
          加载任务...
        </p>
        <p v-else-if="!tasks.length" :class="$style.state">暂无关联任务。</p>
        <ul v-else :class="$style.list">
          <li v-for="task in tasks" :key="task.id">
            <span :class="$style.dot" :data-tone="linkedTaskStatus(task.status).tone" :title="linkedTaskStatus(task.status).label" />
            <span :class="$style.itemName" :title="task.name">{{ task.name }}</span>
            <span :class="$style.itemStatus">{{ linkedTaskStatus(task.status).label }}</span>
          </li>
          <li v-if="moreTasksText(taskCount, tasks.length)" :class="$style.more">{{ moreTasksText(taskCount, tasks.length) }}</li>
        </ul>
        <div :class="$style.footer">
          <UButton label="前往数据任务池" trailing-icon="i-lucide-arrow-right" color="primary" variant="link" size="xs" @click="goTaskPool" />
        </div>
      </div>
    </template>
  </UPopover>
</template>

<style module>
.trigger {
  max-width: 100%;
}

.panel {
  width: 256px;
}

.title {
  margin: 0;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.state {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 14px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.state[data-tone='error'] {
  color: var(--status-error);
}

.list {
  display: flex;
  max-height: 220px;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  list-style: none;
}

.list li {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
}

.dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--border-strong);
}

.dot[data-tone='info'] { background: var(--status-info); }
.dot[data-tone='success'] { background: var(--status-success); }
.dot[data-tone='error'] { background: var(--status-error); }

.itemName {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.itemStatus {
  flex: none;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.list li.more {
  color: var(--text-dim);
  font-size: var(--fs-xs);
}

.footer {
  display: flex;
  justify-content: flex-end;
  padding: 6px 10px;
  border-top: 1px solid var(--border);
}
</style>
