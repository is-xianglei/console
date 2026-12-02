<script setup lang="ts">
import { computed, shallowRef, useCssModule, watch } from 'vue'
import type { LinkType, ObjectType, OntologyAction, OntologyFunction } from '@/interfaces/ontology/model'
import {
  blankElement,
  canApplyDefinition,
  findElement,
  kindLabel,
  type DefinitionElement,
  type ElementRef,
} from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import ObjectForm from './object-form.vue'
import LinkForm from './link-form.vue'
import ActionForm from './action-form.vue'
import FunctionForm from './function-form.vue'
import ReadonlyDetail from './readonly-detail.vue'

defineOptions({ name: 'OntologyDefinitionPanel' })

const props = defineProps<{ workspace: GraphWorkspaceStore }>()
const emit = defineEmits<{ requestDelete: [ref: ElementRef] }>()
const styles = useCssModule()
const store = props.workspace

const panel = computed(() => store.panel.value)
const editable = computed(() => store.editable.value)
/** 编辑态对应的结构里的原元素；撤销、重做会换掉它的引用。 */
const source = computed(() => {
  const current = panel.value
  if (!current || current.mode !== 'edit' || !current.id) return undefined
  return findElement(store.structure.value, { kind: current.kind, id: current.id }) as DefinitionElement | undefined
})

/** 面板内的草稿：修改先缓存在这里，点「应用到画布」才写回结构，关闭面板即放弃。 */
const draft = shallowRef<DefinitionElement | null>(null)

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// 打开面板、原元素变化时重置草稿；创建表单只在打开时生成一次空白元素
watch(
  [panel, source],
  ([current, element], [previous]) => {
    if (!current) {
      draft.value = null
      return
    }
    if (current.mode === 'create') {
      if (current !== previous) draft.value = blankElement(current.kind)
      return
    }
    draft.value = element ? clone(element) : null
  },
  { immediate: true },
)

function setDraft(value: DefinitionElement) {
  draft.value = value
}

const title = computed(() => {
  const current = panel.value
  if (!current) return ''
  if (!editable.value) return source.value ? source.value.display_name || source.value.name : '查看定义'
  return `${current.mode === 'create' ? '创建' : '编辑'}${kindLabel(current.kind)}`
})

/** 只读详情头部（照参考 ReadonlyDefinitionPanel）：类型图标、名称、「只读查看」，下面是技术名。 */
const READONLY_ICON: Record<string, { icon: string; tone: string }> = {
  object: { icon: 'i-lucide-box', tone: 'var(--status-info)' },
  link: { icon: 'i-lucide-link', tone: 'var(--accent-agent)' },
  action: { icon: 'i-lucide-zap', tone: 'var(--status-warning)' },
  function: { icon: 'i-lucide-code-xml', tone: 'var(--accent-agent)' },
}
const readonlyIcon = computed(() => READONLY_ICON[panel.value?.kind ?? 'object'] ?? READONLY_ICON.object)
const technicalName = computed(() => {
  const current = source.value
  if (!current) return ''
  return panel.value?.kind === 'function' ? `${current.name}()` : current.name
})

const canApply = computed(() => {
  const current = panel.value
  return Boolean(editable.value && current && draft.value && canApplyDefinition(current.kind, draft.value))
})

function apply() {
  const current = panel.value
  const value = draft.value
  if (!current || !value || !canApply.value) return
  if (current.mode === 'create') store.commitCreate(current.kind, value, current.position)
  else store.commitEdit(current.kind, value)
  store.closePanel()
}

function requestDelete() {
  const current = panel.value
  if (current?.mode === 'edit' && current.id) emit('requestDelete', { kind: current.kind, id: current.id })
}
</script>

<template>
  <aside v-if="panel" :class="styles.panel" aria-label="定义面板">
    <div v-if="!editable && source" :class="[styles.panelHead, styles.panelHeadReadonly]">
      <span :class="styles.panelIcon" :style="{ color: readonlyIcon.tone }"><UIcon :name="readonlyIcon.icon" /></span>
      <span :class="styles.panelTitles">
        <span :class="styles.panelTitleRow">
          <span :class="styles.panelTitle" :title="title">{{ title }}</span>
          <UBadge label="只读查看" color="neutral" variant="outline" size="sm" />
        </span>
        <span :class="styles.panelSubtitle">{{ technicalName }}</span>
      </span>
      <button type="button" :class="styles.iconButton" aria-label="关闭详情" @click="store.closePanel()">
        <i class="icon icon-x" />
      </button>
    </div>
    <div v-else :class="styles.panelHead">
      <span :class="styles.panelTitle" :title="title">{{ title }}</span>
      <button type="button" :class="styles.iconButton" aria-label="关闭面板 (Esc)" @click="store.closePanel()">
        <i class="icon icon-x" />
      </button>
    </div>

    <div :class="styles.body">
      <!-- 只读阶段：分区展示的只读详情（照参考 ReadonlyDefinitionPanel） -->
      <template v-if="!editable">
        <ReadonlyDetail v-if="source" :store="store" :kind="panel.kind" :element="source" />
        <p v-else :class="styles.emptyInline">没有找到该版本中的定义</p>
      </template>
      <template v-else-if="draft">
        <ObjectForm
          v-if="panel.kind === 'object'"
          :model-value="draft as ObjectType"
          :store="store"
          :mode="panel.mode"
          @update:model-value="setDraft"
        />
        <LinkForm
          v-else-if="panel.kind === 'link'"
          :model-value="draft as LinkType"
          :store="store"
          @update:model-value="setDraft"
        />
        <ActionForm
          v-else-if="panel.kind === 'action'"
          :model-value="draft as OntologyAction"
          :store="store"
          @update:model-value="setDraft"
        />
        <FunctionForm
          v-else-if="panel.kind === 'function'"
          :model-value="draft as OntologyFunction"
          :store="store"
          :mode="panel.mode"
          @update:model-value="setDraft"
        />
      </template>
      <p v-else :class="styles.emptyInline">该元素已被删除</p>
    </div>

    <div v-if="editable" :class="styles.footer">
      <UButton
        v-if="panel.mode === 'edit' && source"
        icon="i-lucide-trash-2"
        label="删除"
        color="error"
        variant="outline"
        size="sm"
        @click="requestDelete"
      />
      <span :class="styles.spacer" />
      <UButton label="应用到画布" size="sm" :disabled="!canApply" @click="apply" />
    </div>
  </aside>
</template>

<style module src="./panel.module.css"></style>
