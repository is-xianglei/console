<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { BusinessCanvas, CanvasElement, CanvasKind } from '@/interfaces/ontology/exploration'
import CanvasElementDetail from '../canvas-element-detail/index.vue'

defineOptions({ name: 'ExplorationCanvasPanel' })

const props = defineProps<{
  canvas: BusinessCanvas
  counts: Record<CanvasKind, number>
  blockingOpen: number
  editable: boolean
}>()

const GROUPS: Array<{ kind: CanvasKind; label: string; icon: string }> = [
  { kind: 'objects', label: '对象模型', icon: 'i-lucide-box' },
  { kind: 'actors', label: '主体模型', icon: 'i-lucide-users' },
  { kind: 'behaviors', label: '行为模型', icon: 'i-lucide-play' },
  { kind: 'events', label: '事件模型', icon: 'i-lucide-zap' },
  { kind: 'rules', label: '规则模型', icon: 'i-lucide-scale' },
  { kind: 'processes', label: '流程模型', icon: 'i-lucide-workflow' },
  { kind: 'scenarios', label: '场景模型', icon: 'i-lucide-map' },
]

const id = useId()
const contentRef = ref<HTMLElement | null>(null)
const activeKind = ref<CanvasKind>('objects')
const expanded = ref<Partial<Record<CanvasKind, boolean>>>({ objects: true })
const selected = ref<{ kind: CanvasKind; id: number } | null>(null)
const activeGroup = computed(() => GROUPS.find((group) => group.kind === activeKind.value)!)
const items = computed(() => props.canvas[activeKind.value])
const total = computed(() => GROUPS.reduce((sum, group) => sum + (props.counts[group.kind] ?? 0), 0))
const selectedElement = computed(() => {
  const current = selected.value
  return current ? props.canvas[current.kind].find((item) => item.id === current.id) ?? null : null
})

watch(selectedElement, (element) => {
  if (!element) selected.value = null
})

function label(item: CanvasElement): string {
  return item.display_name || item.name
}

function selectGroup(kind: CanvasKind) {
  expanded.value[kind] = activeKind.value === kind ? !expanded.value[kind] : true
  activeKind.value = kind
  selected.value = null
}

function openElement(kind: CanvasKind, item: CanvasElement) {
  activeKind.value = kind
  expanded.value[kind] = true
  selected.value = { kind, id: item.id }
}

async function backToOverview() {
  const elementId = selected.value?.id
  selected.value = null
  await nextTick()
  contentRef.value?.querySelector<HTMLButtonElement>(`[data-element-id="${elementId}"]`)?.focus()
}

function badges(item: CanvasElement): string[] {
  const result: string[] = []
  if (item.attributes?.length) result.push(`${item.attributes.length} 属性`)
  if (item.relations?.length) result.push(`${item.relations.length} 关系`)
  if (item.key_attribute) result.push(`主键 ${item.key_attribute}`)
  if (activeKind.value === 'behaviors') {
    if (item.actor) result.push(`主体 ${item.actor}`)
    if (item.object) result.push(`对象 ${item.object}`)
    if (item.needs_approval) result.push('需要审批')
  }
  if (activeKind.value === 'processes' && item.steps?.length) result.push(`${item.steps.length} 步骤`)
  if (activeKind.value === 'scenarios' && item.actors?.length) result.push(`${item.actors.length} 参与主体`)
  return result
}
</script>

<template>
  <section :class="$style.panel" aria-label="业务场景">
    <div :class="$style.layout">
      <aside :class="$style.sidebar">
        <div v-if="$slots.readiness" :class="$style.readiness"><slot name="readiness" /></div>
        <p :class="$style.modelsTitle">业务模型</p>
        <nav :class="$style.groups" aria-label="画布元素">
          <section v-for="group in GROUPS" :key="group.kind" :class="$style.group">
            <button
              type="button"
              :class="[$style.groupButton, activeKind === group.kind && $style.groupOn]"
              :aria-expanded="Boolean(expanded[group.kind])"
              :aria-controls="`${id}-${group.kind}`"
              :aria-current="activeKind === group.kind ? 'true' : undefined"
              @click="selectGroup(group.kind)"
            >
              <span :class="$style.groupIcon" :data-kind="group.kind"><UIcon :name="group.icon" /></span>
              <span :class="$style.groupLabel">{{ group.label }}</span>
              <span :class="$style.count">{{ counts[group.kind] ?? 0 }}</span>
              <UIcon :name="expanded[group.kind] ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" :class="$style.chevron" />
            </button>
            <div :id="`${id}-${group.kind}`" v-show="expanded[group.kind]" :class="$style.modelList">
              <button
                v-for="item in canvas[group.kind]"
                :key="item.id"
                type="button"
                :class="[$style.item, selected?.kind === group.kind && selected?.id === item.id && $style.itemOn]"
                :aria-current="selected?.kind === group.kind && selected?.id === item.id ? 'page' : undefined"
                :title="label(item)"
                @click="openElement(group.kind, item)"
              >{{ label(item) }}</button>
            </div>
          </section>
        </nav>
        <footer :class="$style.canvasMeta">
          <UIcon name="i-lucide-layers-2" />
          <span>画布 v{{ canvas.revision }}</span>
          <span>{{ total }} 个元素</span>
        </footer>
      </aside>

      <div ref="contentRef" :class="$style.content">
        <CanvasElementDetail
          v-if="selectedElement && selected"
          :key="`${selected.kind}-${selected.id}`"
          :element="selectedElement"
          :kind="selected.kind"
          :canvas="canvas"
          @back="backToOverview"
          @navigate="openElement"
        />
        <template v-else>
          <header :class="$style.contentHead">
            <span :class="[$style.groupIcon, $style.headingIcon]" :data-kind="activeKind"><UIcon :name="activeGroup.icon" /></span>
            <h2>{{ activeGroup.label }}</h2>
            <span :class="$style.contentCount">共 {{ items.length }} 项</span>
          </header>
          <p v-if="blockingOpen" :class="$style.banner">
            <UIcon name="i-lucide-circle-help" />
            还有 {{ blockingOpen }} 个阻塞问题待回答，回答后才能生成需求文档与草稿
          </p>
          <p v-if="!editable" :class="[$style.banner, $style.bannerMuted]">
            <UIcon name="i-lucide-lock" />
            绑定的草稿已不在编辑中，当前画布只读
          </p>
          <div :class="$style.cards">
            <button
              v-for="item in items"
              :key="item.id"
              type="button"
              :class="$style.card"
              :data-element-id="item.id"
              :aria-label="`查看${label(item)}详情`"
              @click="openElement(activeKind, item)"
            >
              <span :class="$style.cardHead">
                <strong>{{ label(item) }}</strong>
                <code v-if="item.display_name && item.display_name !== item.name">{{ item.name }}</code>
                <UIcon name="i-lucide-chevron-right" :class="$style.cardArrow" />
              </span>
              <span v-if="badges(item).length" :class="$style.badges">
                <span v-for="badge in badges(item)" :key="badge">{{ badge }}</span>
              </span>
              <span v-if="item.description" :class="$style.description">{{ item.description }}</span>
            </button>
            <UEmpty
              v-if="!items.length"
              variant="naked"
              :title="`还没有${activeGroup.label}内容`"
              description="在右侧对话中澄清业务后，模型内容会自动沉淀到这里。"
              :class="$style.empty"
            >
              <template #leading>
                <span :class="$style.emptyMark"><UIcon :name="activeGroup.icon" /></span>
              </template>
            </UEmpty>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
