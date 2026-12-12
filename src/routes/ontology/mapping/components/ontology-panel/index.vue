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
  /** 不在画布上、也没有已保存映射的数量，按标签分开（同参考只显示当前标签的）。 */
  unmappedCount: Record<'object' | 'relation', number>
}>()

const emit = defineEmits<{ add: [kind: 'object' | 'relation', id: string] }>()

const kind = ref<'object' | 'relation'>('object')
const search = ref('')

const KIND_LABEL = { object: '对象实体', relation: '实体关系' } as const

const tabItems = computed(() => [
  { label: KIND_LABEL.object, value: 'object', badge: props.objectTypes.length },
  { label: KIND_LABEL.relation, value: 'relation', badge: props.linkTypes.length },
])

const filtered = computed(() => {
  const items: Array<ObjectType | LinkType> = kind.value === 'object' ? props.objectTypes : props.linkTypes
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return items
  return items.filter((item) =>
    (item.display_name || '').toLowerCase().includes(keyword) || item.name.toLowerCase().includes(keyword))
})

function nodeId(item: ObjectType | LinkType): string {
  return `${kind.value}:${item.id}`
}

function progress(item: ObjectType | LinkType): TargetProgress {
  return targetProgress(kind.value, item, props.edges)
}

/** 同参考：一条都没有 = 未配置，连满 = 已完成，其余 = 配置中；只有已完成是绿色。 */
function stateOf(item: ObjectType | LinkType): { color: 'success' | 'warning'; text: string } {
  const { mapped, total } = progress(item)
  if (mapped === 0) return { color: 'warning', text: '未配置' }
  if (mapped >= total) return { color: 'success', text: '已完成' }
  return { color: 'warning', text: '配置中' }
}
</script>

<template>
  <aside :class="$style.panel" aria-labelledby="mapping-ontology-title">
    <header :class="$style.head">
      <h2 id="mapping-ontology-title" :class="$style.title">本体清单</h2>
      <span :class="$style.count">{{ objectTypes.length + linkTypes.length }}</span>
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
      <UInput v-model="search" icon="i-lucide-search" placeholder="搜索本体元素或属性" size="sm" class="w-full" aria-label="搜索本体元素或属性" />
    </div>

    <ul v-if="filtered.length" :class="$style.list">
      <li v-for="item in filtered" :key="item.id" :class="$style.row">
        <span :class="[$style.kindIcon, $style[kind]]" aria-hidden="true">
          <i :class="['icon', kind === 'object' ? 'icon-boxes' : 'icon-git-branch']"></i>
        </span>
        <span :class="$style.main">
          <span :class="$style.name" :title="item.display_name || item.name">{{ item.display_name || item.name }}</span>
          <span :class="$style.progress">{{ KIND_LABEL[kind] }} · {{ progress(item).mapped }}/{{ progress(item).total }} 已映射</span>
        </span>
        <UBadge :label="stateOf(item).text" :color="stateOf(item).color" variant="soft" size="sm" :class="$style.state" />
        <!-- 同参考：只读时加号悬停提示；按钮禁用时收不到悬停，由外层 span 接住 -->
        <UTooltip text="只读快照不可添加节点" :disabled="editable">
          <span :class="$style.addWrap">
            <UButton
              :icon="onCanvas.has(nodeId(item)) ? 'i-lucide-check' : 'i-lucide-plus'"
              size="xs"
              color="neutral"
              variant="ghost"
              square
              :disabled="!editable || onCanvas.has(nodeId(item))"
              :aria-label="onCanvas.has(nodeId(item)) ? `「${item.display_name || item.name}」已在画布上` : `把「${item.display_name || item.name}」加到画布`"
              @click="emit('add', kind, item.id)"
            />
          </span>
        </UTooltip>
      </li>
    </ul>
    <p v-else :class="$style.empty">{{ search ? '没有匹配的本体元素' : `还没有${KIND_LABEL[kind]}` }}</p>

    <footer :class="$style.foot">
      <i :class="['icon', 'icon-circle-alert', $style.footWarn]" aria-hidden="true"></i>
      {{ unmappedCount[kind] }} 个尚未配置
    </footer>
  </aside>
</template>

<style module src="./index.module.css"></style>
