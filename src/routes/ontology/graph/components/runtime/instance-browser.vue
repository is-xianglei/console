<script setup lang="ts">
import { computed, onMounted, ref, useCssModule, watch } from 'vue'
import * as instancesApi from '@/http/ontology/instances'
import type { ObjectRow, ObjectSetAggregate } from '@/interfaces/ontology/model'
import type { GraphWorkspaceStore } from '../../store'
import InstanceFactsDrawer from './instance-facts-drawer.vue'
import {
  closeButton,
  countByType,
  formatAggregateValue,
  formatCellValue,
  instanceCellValue,
  isComputed,
  isPrimaryKey,
  matchesKeyword,
  objectTypeOptionLabel,
  pageSlice,
  runtimeCapabilities,
  runtimeStage,
  visibleProperties,
} from './runtime-model'

defineOptions({ name: 'OntologyInstanceBrowser' })

const props = defineProps<{
  store: GraphWorkspaceStore
  /** 打开时默认选中的对象类型。 */
  initialObjectTypeId?: string
}>()
const emit = defineEmits<{ close: []; runAction: [objectTypeId: string, instanceId: string] }>()

const styles = useCssModule()
const open = ref(true)

/** 参考默认不选类型（InstanceBrowser.tsx:34）。 */
const objectTypeId = ref<string | undefined>(props.initialObjectTypeId || undefined)
const keyword = ref('')
const page = ref(1)
const pageSize = 20
const rows = ref<ObjectRow[]>([])
const total = ref(0)
const loading = ref(false)
const loadError = ref('')
const showComputed = ref(true)
/** 对象类型 ID → 实例数；当前发布取自实例目录，拿不到时下拉只显示名称。 */
const instanceCounts = ref<Record<string, number>>({})
const factsTarget = ref<{ id: string; label: string } | null>(null)

const capabilities = computed(() => runtimeCapabilities(runtimeStage(props.store.mode.value, props.store.isRuntime.value)))
/** 当前发布读正式实例接口；其余阶段读版本工作区里的实例（只有试跑版本带隔离实例，参考 InstanceBrowser.tsx:88）。 */
const fromRuntime = computed(() => capabilities.value.stage === 'runtime')
const workspaceInstances = computed<ObjectRow[]>(() => props.store.workspace.value?.instances ?? [])

/** 下拉项「图标 显示名 (实例数)」（参考 InstanceBrowser.tsx:166-170）；图标只认 lucide 名。 */
const objectItems = computed(() =>
  props.store.structure.value.objectTypes.map((item) => ({
    label: objectTypeOptionLabel(item.display_name || item.name, instanceCounts.value[item.id] ?? (fromRuntime.value ? undefined : 0)),
    value: item.id,
    icon: item.icon?.startsWith('i-') ? item.icon : 'i-lucide-box',
  })),
)
const objectType = computed(() => props.store.structure.value.objectTypes.find((item) => item.id === objectTypeId.value))
const columns = computed(() => visibleProperties(objectType.value?.properties ?? [], showComputed.value))
const primaryKeyProperty = computed(() => objectType.value?.properties.find((item) => isPrimaryKey(item, objectType.value?.primary_key)))
/** 行内「执行动作」只在能执行动作的当前发布出现。 */
const hasActions = computed(() => capabilities.value.canRunActions && props.store.structure.value.actions.some((item) => item.object_type_id === objectTypeId.value))
const canTraceFacts = computed(() => fromRuntime.value)

/** 集合指标（参考 InstanceBrowser.tsx:39-84）：只在当前发布、所选类型有启用的对象集函数时读后端。 */
const aggregates = ref<ObjectSetAggregate[]>([])
const aggregatesLoading = ref(false)
const hasObjectSetFunctions = computed(() =>
  props.store.structure.value.functions.some(
    (item) => item.function_type === 'object_set' && item.target_object_type_id === objectTypeId.value && item.enabled !== false,
  ),
)
let aggregateSeq = 0

async function loadAggregates() {
  const ontologyId = props.store.ontology.value?.id
  const typeId = objectTypeId.value
  const seq = ++aggregateSeq
  if (!ontologyId || !typeId || !fromRuntime.value || !hasObjectSetFunctions.value) {
    aggregates.value = []
    return
  }
  aggregatesLoading.value = true
  try {
    const result = await instancesApi.getObjectSetAggregates(ontologyId, typeId)
    if (seq === aggregateSeq) aggregates.value = result
  } catch {
    // 同参考：取不到就不显示指标条，不挡实例列表
    if (seq === aggregateSeq) aggregates.value = []
  } finally {
    if (seq === aggregateSeq) aggregatesLoading.value = false
  }
}

watch(objectTypeId, () => void loadAggregates(), { immediate: true })

async function loadCounts() {
  if (!fromRuntime.value) {
    instanceCounts.value = countByType(workspaceInstances.value)
    return
  }
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId) return
  try {
    const catalog = await instancesApi.getCatalog(ontologyId)
    instanceCounts.value = Object.fromEntries(catalog.object_types.map((item) => [item.id, item.instance_count]))
  } catch {
    instanceCounts.value = {}
  }
}

onMounted(() => void loadCounts())

function loadFromWorkspace(typeId: string) {
  const matched = workspaceInstances.value.filter((row) => row.object_type_id === typeId && matchesKeyword(row, keyword.value))
  rows.value = pageSlice(matched, page.value, pageSize)
  total.value = matched.length
}

async function load() {
  const ontologyId = props.store.ontology.value?.id
  const typeId = objectTypeId.value
  loadError.value = ''
  if (!typeId) {
    rows.value = []
    total.value = 0
    return
  }
  if (!fromRuntime.value) {
    loadFromWorkspace(typeId)
    return
  }
  if (!ontologyId) return
  loading.value = true
  try {
    const result = await instancesApi.listObjects(ontologyId, {
      object_type_id: typeId,
      page: page.value,
      page_size: pageSize,
      keyword: keyword.value || undefined,
    })
    rows.value = result.items
    total.value = result.total
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败'
    rows.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

watch(objectTypeId, () => {
  page.value = 1
})
watch([objectTypeId, page], () => void load(), { immediate: true })

function search() {
  page.value = 1
  void load()
}

function primaryKeyOf(row: ObjectRow): string {
  const property = primaryKeyProperty.value
  const value = property ? row.properties[property.name] : undefined
  return value === undefined || value === null ? row.primary_key_value || row.id : String(value)
}

function openFacts(row: ObjectRow) {
  const typeName = objectType.value?.display_name || objectType.value?.name || ''
  factsTarget.value = { id: row.id, label: `${typeName} · ${primaryKeyOf(row)}` }
}

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
</script>

<template>
  <USlideover
    v-model:open="open"
    title="对象实例浏览器"
    side="right"
    :close="closeButton('关闭对象实例浏览器')"
    :ui="{ content: 'sm:max-w-6xl' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #body>
      <div :class="styles.toolbar">
        <USelect v-model="objectTypeId" :items="objectItems" placeholder="选择对象..." :class="styles.grow" size="sm" />
        <UInput v-model="keyword" placeholder="搜索实例" size="sm" :class="styles.grow" @keyup.enter="search" />
        <UCheckbox v-if="objectType" v-model="showComputed" label="显示派生属性" size="sm" />
      </div>
      <div v-if="objectType && aggregates.length > 0" :class="styles.metrics">
        <div :class="styles.metricsHead">
          <UIcon name="i-lucide-chart-column" :class="[styles.icon, styles.tone]" data-tone="primary" />
          <span :class="styles.metricsTitle">集合指标</span>
          <span :class="styles.metricsBase">· 基于 {{ instanceCounts[objectType.id] ?? total }} 条实例</span>
          <UTooltip text="刷新集合指标">
            <UButton
              icon="i-lucide-refresh-cw"
              size="xs"
              color="neutral"
              variant="ghost"
              aria-label="刷新集合指标"
              :loading="aggregatesLoading"
              :class="styles.metricsRefresh"
              @click="loadAggregates"
            />
          </UTooltip>
        </div>
        <div :class="styles.metricList">
          <div v-for="item in aggregates" :key="item.function_id" :class="styles.metric" :title="item.name">
            <span :class="styles.metricName">{{ item.display_name }}</span>
            <span v-if="item.success" :class="styles.metricValue">{{ formatAggregateValue(item.result) }}</span>
            <span v-else :class="[styles.metricError, styles.tone]" data-tone="error" :title="item.error ?? undefined">计算失败</span>
          </div>
        </div>
      </div>
      <p v-if="loadError" :class="styles.error">{{ loadError }}</p>
      <p v-if="!objectType" :class="styles.empty">请选择一个对象查看实例数据</p>
      <p v-else-if="loading" :class="styles.empty">正在加载</p>
      <p v-else-if="rows.length === 0" :class="styles.empty">暂无实例数据</p>
      <div v-else :class="styles.gridWrap">
        <table :class="styles.grid">
          <thead>
            <tr>
              <th v-for="column in columns" :key="column.id">
                <span :class="styles.th">
                  <UTooltip v-if="isPrimaryKey(column, objectType?.primary_key)" text="主键">
                    <UIcon name="i-lucide-key-round" :class="[styles.icon, styles.tone]" data-tone="warning" />
                  </UTooltip>
                  <span v-if="isPrimaryKey(column, objectType?.primary_key)" class="sr-only">主键</span>
                  <UTooltip v-if="isComputed(column)" text="派生属性">
                    <UIcon name="i-lucide-cpu" :class="[styles.icon, styles.tone]" data-tone="primary" />
                  </UTooltip>
                  <span v-if="isComputed(column)" class="sr-only">派生属性</span>
                  {{ column.display_name || column.name }}
                  <span :class="styles.thName">({{ column.name }})</span>
                </span>
              </th>
              <th v-if="canTraceFacts" :class="styles.thRight">溯源</th>
              <th v-if="hasActions"><span class="sr-only">执行动作</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td
                v-for="column in columns"
                :key="column.id"
                :class="isPrimaryKey(column, objectType?.primary_key) && styles.keyCell"
                :title="formatCellValue(instanceCellValue(row, column))"
              >
                {{ formatCellValue(instanceCellValue(row, column)) }}
              </td>
              <td v-if="canTraceFacts" :class="styles.thRight">
                <UTooltip text="属性溯源（变更历史）">
                  <UButton
                    icon="i-lucide-clock"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="`查看 ${objectType?.display_name || objectType?.name || ''} ${primaryKeyOf(row)} 的属性溯源`"
                    @click="openFacts(row)"
                  />
                </UTooltip>
              </td>
              <td v-if="hasActions">
                <UButton label="执行动作" size="xs" color="neutral" variant="ghost" @click="objectTypeId && emit('runAction', objectTypeId, row.id)" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="objectType" :class="styles.pager">
        <span>{{ total }} 条</span>
        <UButton icon="i-lucide-chevron-left" size="xs" color="neutral" variant="ghost" :disabled="page <= 1" @click="page -= 1" />
        <span>{{ page }} / {{ totalPages }}</span>
        <UButton icon="i-lucide-chevron-right" size="xs" color="neutral" variant="ghost" :disabled="page >= totalPages" @click="page += 1" />
      </div>

      <InstanceFactsDrawer
        v-if="factsTarget && store.ontology.value"
        :key="factsTarget.id"
        :ontology-id="store.ontology.value.id"
        :instance-id="factsTarget.id"
        :instance-label="factsTarget.label"
        @close="factsTarget = null"
      />
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
