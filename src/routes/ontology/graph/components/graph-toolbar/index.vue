<script setup lang="ts">
import { computed, ref } from 'vue'
import { LAYOUT_ALGORITHMS, LAYOUT_DIRECTIONS, type LayoutAlgorithm, type LayoutDirection } from '../../layout'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyGraphToolbar' })

const props = defineProps<{ workspace: GraphWorkspaceStore; embedded?: boolean }>()
const emit = defineEmits<{
  create: [kind: 'object' | 'link' | 'action' | 'function']
  search: []
  exportJson: []
  importJson: []
  reload: []
  back: []
}>()

const store = props.workspace
const editable = computed(() => store.editable.value)

/** 新建：4 个独立按钮（照参考 Toolbar），点开空白创建表单；按类型着色同参考。 */
const CREATE_TOOLS = [
  { kind: 'object', label: '对象', icon: 'icon-box', tone: 'toneObject' },
  { kind: 'link', label: '关系', icon: 'icon-link', tone: 'toneLink' },
  { kind: 'action', label: '动作', icon: 'icon-zap', tone: 'toneAction' },
  { kind: 'function', label: '函数', icon: 'icon-code-xml', tone: 'toneFunction' },
] as const

/** 自动布局（照参考 Toolbar）：弹层里先选算法，层次布局再选方向，点「应用布局」才执行。 */
const layoutOpen = ref(false)
const selectedAlgorithm = ref<LayoutAlgorithm>('dagre')
const selectedDirection = ref<LayoutDirection>('TB')

const ALGORITHM_ICON: Record<LayoutAlgorithm, string> = {
  dagre: 'i-lucide-network',
  grid: 'i-lucide-grid-3x3',
  circular: 'i-lucide-circle-dot',
  force: 'i-lucide-share-2',
}

/** 层次布局的四个方向（照参考 Toolbar 布局方向 ↓ ↑ → ←）。 */
const DIRECTION_ICON: Record<LayoutDirection, string> = {
  TB: 'i-lucide-arrow-down',
  BT: 'i-lucide-arrow-up',
  LR: 'i-lucide-arrow-right',
  RL: 'i-lucide-arrow-left',
}

function applyLayout() {
  store.autoLayout(selectedAlgorithm.value, selectedDirection.value)
  layoutOpen.value = false
}

/** 不可修改结构的原因，按阶段区分（照参考 workspaceCapabilities SCHEMA_DISABLED_REASONS）。 */
const disabledReason = computed(() => {
  if (editable.value) return ''
  if (store.isRuntime.value) return '当前发布版本的模型结构不可直接修改，请先创建草稿'
  switch (store.mode.value) {
    case 'trial':
      return '试跑快照已冻结结构，请创建新分支后修改'
    case 'release':
      return '历史发布版本不可修改，请基于该版本创建草稿'
    case 'archived':
      return '归档分支不可修改，请创建新分支后继续'
    default:
      return '当前状态不可修改模型结构'
  }
})
</script>

<template>
  <div :class="[$style.bar, { [$style.embedded]: embedded }]" role="toolbar" aria-label="图谱工具">
    <UTooltip
      v-for="tool in CREATE_TOOLS"
      :key="tool.kind"
      :text="disabledReason ? `${tool.label} · ${disabledReason}` : tool.label"
    >
      <button type="button" :class="[$style.item, $style[tool.tone]]" :disabled="!editable" :aria-label="tool.label" @click="emit('create', tool.kind)">
        <i :class="['icon', tool.icon]" />
      </button>
    </UTooltip>
    <span :class="$style.divider" />
    <UTooltip :text="disabledReason ? `撤销：${disabledReason}` : '撤销 (Ctrl+Z)'">
      <button type="button" :class="$style.item" :disabled="!editable || !store.history.value.canUndo" aria-label="撤销" @click="store.undo()">
        <i class="icon icon-undo-2" />
      </button>
    </UTooltip>
    <UTooltip :text="disabledReason ? `重做：${disabledReason}` : '重做 (Ctrl+Shift+Z)'">
      <button type="button" :class="$style.item" :disabled="!editable || !store.history.value.canRedo" aria-label="重做" @click="store.redo()">
        <i class="icon icon-redo-2" />
      </button>
    </UTooltip>
    <span :class="$style.divider" />
    <UTooltip text="搜索定义 (Ctrl+K)">
      <button type="button" :class="$style.item" aria-label="搜索定义" @click="emit('search')">
        <i class="icon icon-search" />
      </button>
    </UTooltip>
    <span :class="$style.divider" />
    <UPopover v-model:open="layoutOpen" :content="{ side: 'right', align: 'center', sideOffset: 12 }">
      <button type="button" :class="[$style.item, $style.toneLayout]" aria-label="自动布局" title="自动布局">
        <i class="icon icon-layout-grid" />
      </button>
      <template #content>
        <div :class="$style.layoutPanel">
          <div :class="$style.layoutHead">
            <span :class="$style.layoutTitle">自动布局</span>
            <button type="button" :class="$style.layoutClose" aria-label="关闭" @click="layoutOpen = false">
              <UIcon name="i-lucide-x" />
            </button>
          </div>
          <div :class="$style.layoutField" role="radiogroup" aria-label="布局算法">
            <span :class="$style.layoutLabel">布局算法</span>
            <button
              v-for="algorithm in LAYOUT_ALGORITHMS"
              :key="algorithm.id"
              type="button"
              role="radio"
              :aria-checked="selectedAlgorithm === algorithm.id"
              :class="[$style.option, { [$style.optionActive]: selectedAlgorithm === algorithm.id }]"
              @click="selectedAlgorithm = algorithm.id"
            >
              <UIcon :name="ALGORITHM_ICON[algorithm.id]" />
              <span :class="$style.optionName">{{ algorithm.name }}</span>
              <UIcon v-if="selectedAlgorithm === algorithm.id" name="i-lucide-chevron-right" />
            </button>
          </div>
          <div v-if="selectedAlgorithm === 'dagre'" :class="$style.layoutField" role="radiogroup" aria-label="布局方向">
            <span :class="$style.layoutLabel">布局方向</span>
            <div :class="$style.directions">
              <button
                v-for="direction in LAYOUT_DIRECTIONS"
                :key="direction.id"
                type="button"
                role="radio"
                :aria-checked="selectedDirection === direction.id"
                :class="[$style.direction, { [$style.optionActive]: selectedDirection === direction.id }]"
                @click="selectedDirection = direction.id"
              >
                <UIcon :name="DIRECTION_ICON[direction.id]" />
                <span>{{ direction.name }}</span>
              </button>
            </div>
          </div>
          <UButton icon="i-lucide-layout-grid" label="应用布局" block @click="applyLayout" />
        </div>
      </template>
    </UPopover>
    <span :class="$style.divider" />
    <UTooltip text="导出">
      <button type="button" :class="$style.item" aria-label="导出" @click="emit('exportJson')">
        <i class="icon icon-download" />
      </button>
    </UTooltip>
    <UTooltip :text="disabledReason ? `导入 · ${disabledReason}` : '导入'">
      <button type="button" :class="$style.item" :disabled="!editable" aria-label="导入" @click="emit('importJson')">
        <i class="icon icon-upload" />
      </button>
    </UTooltip>
    <span :class="$style.divider" />
    <UTooltip text="重新加载">
      <button type="button" :class="[$style.item, $style.toneReload]" aria-label="重新加载" @click="emit('reload')">
        <i class="icon icon-refresh-cw" />
      </button>
    </UTooltip>
    <UTooltip text="返回">
      <button type="button" :class="$style.item" aria-label="返回" @click="emit('back')">
        <i class="icon icon-arrow-left" />
      </button>
    </UTooltip>
  </div>
</template>

<style module src="./index.module.css"></style>
