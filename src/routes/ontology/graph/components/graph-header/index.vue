<script setup lang="ts">
import { computed } from 'vue'
import type { GraphWorkspaceStore } from '../../store'
import type { ElementKind, ElementRef } from '../../model'
import { formatDateTime } from '../../../datetime'
import LintBadge from '../lint-badge/index.vue'

defineOptions({ name: 'OntologyGraphHeader' })

const props = defineProps<{
  workspace: GraphWorkspaceStore
  /** 当前打开的列表：对应的统计按钮显示激活态，再点一次收起（照参考 Header）。 */
  activeList: Exclude<ElementKind, 'sentinel'> | null
  /** 在线配置中仅保留画布右上方的保存、校验，不重复整页标题。 */
  compact?: boolean
}>()
const emit = defineEmits<{
  mapping: []
  focus: [ref: ElementRef]
  save: []
  reload: []
  forceSave: []
  openList: [kind: Exclude<ElementKind, 'sentinel'>]
}>()

const store = props.workspace

/** 版本号补 v 前缀（照参考 Header formatVersion）。 */
const versionText = computed(() => {
  const version = store.workspace.value?.version?.trim() ?? ''
  if (!version) return 'v0'
  return version.toLowerCase().startsWith('v') ? version : `v${version}`
})

/** 只读阶段的阶段标签（照参考 GraphWorkspace stageLabel）。 */
const stageLabel = computed(() => {
  if (store.isRuntime.value) return '当前发布'
  if (store.mode.value === 'trial') return '试跑快照'
  return '历史快照'
})

/** 头部统计：叫法按用户决定用「对象 / 关系 / 动作 / 函数」，图标与配色语义照参考 StatBadge。 */
const stats = computed(() => [
  { kind: 'object' as const, label: '对象', icon: 'i-lucide-box', tone: 'toneObject', count: store.counts.value.object },
  { kind: 'link' as const, label: '关系', icon: 'i-lucide-link', tone: 'toneLink', count: store.counts.value.link },
  { kind: 'action' as const, label: '动作', icon: 'i-lucide-zap', tone: 'toneAction', count: store.counts.value.action },
  { kind: 'function' as const, label: '函数', icon: 'i-lucide-code-xml', tone: 'toneLink', count: store.counts.value.function },
])

const updatedText = computed(() => formatDateTime(store.ontology.value?.updated_at))
</script>

<template>
  <header :class="[$style.header, { [$style.compact]: compact }]">
    <div v-if="!compact" :class="$style.left">
      <span :class="$style.logo" aria-hidden="true">
        <UIcon name="i-lucide-file-text" />
      </span>
      <span :class="$style.titles">
        <span :class="$style.title" :title="store.ontology.value?.name">{{ store.ontology.value?.name ?? '本体图谱' }}</span>
        <span :class="$style.version">{{ versionText }}</span>
      </span>
    </div>

    <div v-if="!compact" :class="$style.stats">
      <button
        v-for="item in stats"
        :key="item.kind"
        type="button"
        :class="[$style.stat, $style[item.tone], { [$style.statActive]: activeList === item.kind }]"
        :aria-label="`查看${item.label}，共 ${item.count} 个`"
        :aria-pressed="activeList === item.kind"
        @click="emit('openList', item.kind)"
      >
        <UIcon :name="item.icon" :class="$style.statIcon" />
        <span :class="$style.statLabel">{{ item.label }}</span>
        <span :class="$style.statCount">{{ item.count }}</span>
      </button>
    </div>

    <div :class="$style.actions">
      <UTooltip v-if="!compact" text="查看对象、关系与数据资产湖的映射">
        <UButton icon="i-lucide-database" label="数据映射" color="neutral" variant="outline" size="sm" @click="emit('mapping')" />
      </UTooltip>
      <span v-if="!store.editable.value" :class="$style.stage">{{ stageLabel }}</span>
      <LintBadge :workspace="store" @focus="(ref) => emit('focus', ref)" />

      <!-- 保存按钮六态（照参考 Header SaveButton），只读阶段不显示 -->
      <template v-if="store.editable.value">
        <!-- 保存被拒（其他会话已修改）：照参考由用户在这里二选一 -->
        <span
          v-if="store.saveStatus.value === 'conflict'"
          :class="[$style.saveTag, $style.saveTagWarning]"
          :title="store.saveError.value || '该本体已被其他会话修改'"
        >
          <UIcon name="i-lucide-circle-alert" />
          其他会话已修改
          <UTooltip text="放弃本地改动，重新加载最新数据">
            <UButton label="重新加载" color="neutral" variant="outline" size="xs" @click="emit('reload')" />
          </UTooltip>
          <UTooltip text="用当前画布状态覆盖数据库（丢弃他人改动）">
            <UButton label="强制覆盖" color="error" variant="soft" size="xs" @click="emit('forceSave')" />
          </UTooltip>
        </span>
        <UButton v-else-if="store.saveStatus.value === 'saving'" label="保存中…" color="neutral" variant="outline" size="sm" loading />
        <UTooltip v-else-if="store.saveStatus.value === 'error'" :text="store.saveError.value || '保存失败，点击重试'">
          <UButton icon="i-lucide-circle-alert" label="重试" color="error" variant="soft" size="sm" @click="emit('save')" />
        </UTooltip>
        <span v-else-if="store.saveStatus.value === 'saved'" :class="[$style.saveTag, $style.saveTagSuccess]">
          <UIcon name="i-lucide-circle-check" />
          已保存到数据库
        </span>
        <UButton v-else-if="store.dirty.value" icon="i-lucide-cloud-upload" label="保存全部更改" size="sm" @click="emit('save')" />
        <span v-else :class="$style.saveTag">
          <UIcon name="i-lucide-circle-check" />
          已保存到数据库
        </span>
      </template>

      <span v-if="!compact" :class="$style.updated">
        <UIcon name="i-lucide-clock" />
        更新于 {{ updatedText }}
      </span>
    </div>
  </header>
</template>

<style module src="./index.module.css"></style>
