<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LinkType, ObjectType } from '@/interfaces/ontology/model'
import { type MappingWire, type TargetProgress, targetProgress } from '../../mapping-model'

defineOptions({ name: 'MappingOntologyPanel' })

const props = defineProps<{
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  edges: MappingWire[]
  /** 已在画布上的节点 id。 */
  onCanvas: ReadonlySet<string>
  editable: boolean
  /** 已有映射但不在画布上的数量，用于右栏底部提示。 */
  unmappedCount: number
}>()

const emit = defineEmits<{ add: [kind: 'object' | 'relation', id: string] }>()

const kind = ref<'object' | 'relation'>('object')
const search = ref('')

const tabItems = computed(() => [
  { label: '对象', value: 'object', badge: props.objectTypes.length },
  { label: '关系', value: 'relation', badge: props.linkTypes.length },
])

const filtered = computed(() => {
  const items: Array<ObjectType | LinkType> = kind.value === 'object' ? props.objectTypes : props.linkTypes
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return items
  return items.filter((item) =>
    (item.displayName || '').toLowerCase().includes(keyword) || item.name.toLowerCase().includes(keyword))
})

function nodeId(item: ObjectType | LinkType): string {
  return `${kind.value}:${item.id}`
}

function progress(item: ObjectType | LinkType): TargetProgress {
  return targetProgress(kind.value, item, props.edges)
}

/** 已连满 = 已接通，有连线但没连满 = 待补齐，一条都没有 = 未配置。 */
function stateOf(item: ObjectType | LinkType): { tone: 'success' | 'warning' | 'muted'; text: string; icon: string } {
  const { mapped, total } = progress(item)
  if (mapped === 0) return { tone: 'muted', text: '未配置', icon: 'icon-circle' }
  if (total > 0 && mapped >= total) return { tone: 'success', text: '已接通', icon: 'icon-circle-check' }
  return { tone: 'warning', text: '待补齐', icon: 'icon-circle-dashed' }
}
</script>

<template>
  <aside :class="$style.panel" aria-labelledby="mapping-ontology-title">
    <header :class="$style.head">
      <h2 id="mapping-ontology-title" :class="$style.title">本体清单</h2>
    </header>

    <UTabs
      v-model="kind"
      :items="tabItems"
      :content="false"
      size="xs"
      variant="link"
      :ui="{ list: 'w-full', trigger: 'flex-1' }"
      :class="$style.tabs"
    />

    <div :class="$style.search">
      <UInput v-model="search" icon="i-lucide-search" placeholder="搜索对象或关系" size="sm" class="w-full" aria-label="搜索对象或关系" />
    </div>

    <ul v-if="filtered.length" :class="$style.list">
      <li v-for="item in filtered" :key="item.id" :class="$style.row">
        <span :class="[$style.status, $style[stateOf(item).tone]]" :title="stateOf(item).text">
          <i :class="['icon', stateOf(item).icon]" aria-hidden="true"></i>
          <span class="sr-only">{{ stateOf(item).text }}</span>
        </span>
        <span :class="$style.name" :title="item.displayName || item.name">{{ item.displayName || item.name }}</span>
        <span :class="$style.progress">{{ progress(item).mapped }}/{{ progress(item).total }}</span>
        <UButton
          :icon="onCanvas.has(nodeId(item)) ? 'i-lucide-check' : 'i-lucide-plus'"
          size="xs"
          color="neutral"
          variant="ghost"
          square
          :disabled="!editable || onCanvas.has(nodeId(item))"
          :aria-label="onCanvas.has(nodeId(item)) ? `「${item.displayName}」已在画布上` : `把「${item.displayName}」加到画布`"
          :title="onCanvas.has(nodeId(item)) ? '已在画布上' : '加到画布'"
          @click="emit('add', kind, item.id)"
        />
      </li>
    </ul>
    <p v-else :class="$style.empty">{{ search ? '没有匹配的本体元素' : `还没有${kind === 'object' ? '对象' : '关系'}` }}</p>

    <footer :class="$style.foot">
      <i :class="['icon', unmappedCount ? 'icon-triangle-alert' : 'icon-circle-check', unmappedCount ? $style.footWarn : $style.footOk]" aria-hidden="true"></i>
      {{ unmappedCount ? `${unmappedCount} 个尚未配置` : '全部已配置' }}
    </footer>
  </aside>
</template>

<style module src="./index.module.css"></style>
