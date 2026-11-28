<script setup lang="ts">
import { computed } from 'vue'
import type { LayoutAlgorithm, LayoutDirection } from '../../layout'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyGraphToolbar' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{
  create: [kind: 'object' | 'link' | 'action' | 'function']
  search: []
  exportJson: []
  importJson: []
  back: []
}>()

const store = props.workspace
const editable = computed(() => store.editable.value)

const createItems = computed(() => [
  [{ label: '对象', icon: 'i-lucide-box', onSelect: () => emit('create', 'object') }],
  [
    { label: '关系', icon: 'i-lucide-link', onSelect: () => emit('create', 'link') },
    { label: '动作', icon: 'i-lucide-zap', onSelect: () => emit('create', 'action') },
    { label: '函数', icon: 'i-lucide-code-xml', onSelect: () => emit('create', 'function') },
  ],
])

function layout(algorithm: LayoutAlgorithm, direction: LayoutDirection = 'TB') {
  store.autoLayout(algorithm, direction)
}

const layoutItems = computed(() => [
  [
    { label: '层次 · 从上到下', icon: 'i-lucide-layout-grid', onSelect: () => layout('dagre', 'TB') },
    { label: '层次 · 从左到右', icon: 'i-lucide-layout-grid', onSelect: () => layout('dagre', 'LR') },
  ],
  [
    { label: '网格', icon: 'i-lucide-grid-3x3', onSelect: () => layout('grid') },
    { label: '环形', icon: 'i-lucide-circle-dot', onSelect: () => layout('circular') },
    { label: '力导向', icon: 'i-lucide-share-2', onSelect: () => layout('force') },
  ],
])

const disabledReason = computed(() => (editable.value ? '' : '当前版本只读，请基于发布版创建草稿后再修改'))
</script>

<template>
  <div :class="$style.bar" role="toolbar" aria-label="图谱工具">
    <UTooltip :text="disabledReason || '新建'">
      <UDropdownMenu :items="createItems" :disabled="!editable" :content="{ side: 'right', align: 'start' }">
        <button type="button" :class="$style.item" :disabled="!editable" aria-label="新建">
          <i class="icon icon-plus" />
        </button>
      </UDropdownMenu>
    </UTooltip>
    <UTooltip :text="disabledReason || '撤销 (Ctrl+Z)'">
      <button type="button" :class="$style.item" :disabled="!store.history.value.canUndo" aria-label="撤销" @click="store.undo()">
        <i class="icon icon-undo-2" />
      </button>
    </UTooltip>
    <UTooltip :text="disabledReason || '重做 (Ctrl+Shift+Z)'">
      <button type="button" :class="$style.item" :disabled="!store.history.value.canRedo" aria-label="重做" @click="store.redo()">
        <i class="icon icon-redo-2" />
      </button>
    </UTooltip>
    <span :class="$style.divider" />
    <UTooltip text="搜索定义 (Ctrl+K)">
      <button type="button" :class="$style.item" aria-label="搜索定义" @click="emit('search')">
        <i class="icon icon-search" />
      </button>
    </UTooltip>
    <UDropdownMenu :items="layoutItems" :content="{ side: 'right', align: 'start' }">
      <button type="button" :class="$style.item" aria-label="自动布局">
        <i class="icon icon-layout-grid" />
      </button>
    </UDropdownMenu>
    <span :class="$style.divider" />
    <UTooltip text="导出结构 JSON">
      <button type="button" :class="$style.item" aria-label="导出结构" @click="emit('exportJson')">
        <i class="icon icon-download" />
      </button>
    </UTooltip>
    <UTooltip :text="disabledReason || '导入结构 JSON'">
      <button type="button" :class="$style.item" :disabled="!editable" aria-label="导入结构" @click="emit('importJson')">
        <i class="icon icon-upload" />
      </button>
    </UTooltip>
    <span :class="$style.divider" />
    <UTooltip text="返回本体详情">
      <button type="button" :class="$style.item" aria-label="返回" @click="emit('back')">
        <i class="icon icon-arrow-left" />
      </button>
    </UTooltip>
  </div>
</template>

<style module src="./index.module.css"></style>
