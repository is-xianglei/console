<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import * as curatedApi from '@/http/data-integration/curated'
import { lakeLink } from '../../pipeline-model'

/**
 * 产物气泡：点开先在列内预览产物数据集名称（首次打开才并发取 GET /curated/{id}，结果缓存），
 * 确认后再跳数据资产湖，?pipeline= 带流水线名称（照参考）。单个数据集取不到时直接略过。
 */
defineOptions({ name: 'PipelineArtifactPopover' })

const props = defineProps<{
  pipelineName: string
  curatedIds: readonly number[]
}>()

const router = useRouter()
const open = ref(false)
const names = ref<string[] | null>(null)
const loading = ref(false)
let requested = false

async function load() {
  if (requested) return
  requested = true
  loading.value = true
  const results = await Promise.all(props.curatedIds.map((id) => curatedApi.getCurated(id).then((dataset) => dataset.name).catch(() => null)))
  names.value = results.filter((name): name is string => Boolean(name))
  loading.value = false
}

function onOpenChange(value: boolean) {
  open.value = value
  if (value) void load()
}

function goLake() {
  open.value = false
  void router.push(lakeLink(props.pipelineName))
}
</script>

<template>
  <UPopover :open="open" :content="{ align: 'center' }" @update:open="onOpenChange">
    <!-- 弹出层的触发器不再套 UTooltip（两层 as-child 会让定位锚点丢失），悬停说明用 title -->
    <UButton
      :label="`${curatedIds.length} 个数据集`"
      icon="i-lucide-table-2"
      color="primary"
      variant="ghost"
      size="xs"
      title="预览数据集，确认后再跳转"
      :class="$style.trigger"
    />

    <template #content>
      <div :class="$style.panel">
        <p :class="$style.title">产物数据集</p>
        <p v-if="loading" :class="$style.state">
          <UIcon name="i-lucide-loader-circle" class="animate-spin" />
          加载数据集...
        </p>
        <p v-else-if="!names?.length" :class="$style.state">数据集可能已被删除，可前往数据资产湖确认。</p>
        <ul v-else :class="$style.list">
          <li v-for="(name, index) in names" :key="`${name}-${index}`">
            <UIcon name="i-lucide-table-2" :class="$style.itemIcon" />
            <span :class="$style.itemName" :title="name">{{ name }}</span>
          </li>
        </ul>
        <div :class="$style.footer">
          <UButton label="前往数据资产湖" trailing-icon="i-lucide-arrow-right" color="primary" variant="link" size="xs" @click="goLake" />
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

.itemIcon {
  width: 12px;
  height: 12px;
  flex: none;
  color: var(--text-dim);
}

.itemName {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.footer {
  display: flex;
  justify-content: flex-end;
  padding: 6px 10px;
  border-top: 1px solid var(--border);
}
</style>
