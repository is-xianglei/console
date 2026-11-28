<script setup lang="ts">
import { computed, ref, useCssModule, watch } from 'vue'
import * as instancesApi from '@/http/ontology/instances'
import type { ObjectRow } from '@/interfaces/ontology/model'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyInstanceBrowser' })

const props = defineProps<{
  store: GraphWorkspaceStore
  /** 打开时默认选中的对象类型。 */
  initialObjectTypeId?: string
}>()
const emit = defineEmits<{ close: []; runAction: [objectTypeId: string, instanceId: string] }>()

const styles = useCssModule()
const open = ref(true)

const objectTypeId = ref(props.initialObjectTypeId ?? props.store.structure.value.objectTypes[0]?.id ?? '')
const keyword = ref('')
const page = ref(1)
const pageSize = 20
const rows = ref<ObjectRow[]>([])
const total = ref(0)
const loading = ref(false)
const loadError = ref('')

const objectItems = computed(() => props.store.structure.value.objectTypes.map((item) => ({ label: item.displayName || item.name, value: item.id })))
const objectType = computed(() => props.store.structure.value.objectTypes.find((item) => item.id === objectTypeId.value))
const columns = computed(() => objectType.value?.properties.slice(0, 3) ?? [])
const hasActions = computed(() => props.store.structure.value.actions.some((item) => item.objectTypeId === objectTypeId.value))

async function load() {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId || !objectTypeId.value) return
  loading.value = true
  loadError.value = ''
  try {
    const result = await instancesApi.listObjects(ontologyId, {
      object_type_id: objectTypeId.value,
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

watch([objectTypeId, page], () => void load(), { immediate: true })

function search() {
  page.value = 1
  void load()
}

function valueOf(row: ObjectRow, name: string): string {
  const value = row.properties[name] ?? row.computed[name]
  return value === undefined || value === null ? '—' : String(value)
}

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
</script>

<template>
  <USlideover v-model:open="open" title="实例浏览" side="right" :ui="{ content: 'sm:max-w-xl' }" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <div :class="styles.toolbar">
        <USelect v-model="objectTypeId" :items="objectItems" :class="styles.grow" size="sm" />
        <UInput v-model="keyword" placeholder="搜索实例" size="sm" :class="styles.grow" @keyup.enter="search" />
      </div>
      <p v-if="loadError" :class="styles.error">{{ loadError }}</p>
      <div :class="styles.head">
        <span :class="styles.cell">ID</span>
        <span v-for="column in columns" :key="column.id" :class="styles.cellWide">{{ column.displayName || column.name }}</span>
      </div>
      <p v-if="loading" :class="styles.empty">正在加载</p>
      <p v-else-if="rows.length === 0" :class="styles.empty">暂无实例</p>
      <div v-else :class="styles.table">
        <div v-for="row in rows" :key="row.id" :class="styles.row">
          <span :class="styles.cell">{{ row.id }}</span>
          <span v-for="column in columns" :key="column.id" :class="styles.cellWide">{{ valueOf(row, column.name) }}</span>
          <UButton
            v-if="hasActions"
            label="执行动作"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="emit('runAction', objectTypeId, row.id)"
          />
        </div>
      </div>
      <div :class="styles.pager">
        <span>{{ total }} 条</span>
        <UButton icon="i-lucide-chevron-left" size="xs" color="neutral" variant="ghost" :disabled="page <= 1" @click="page -= 1" />
        <span>{{ page }} / {{ totalPages }}</span>
        <UButton icon="i-lucide-chevron-right" size="xs" color="neutral" variant="ghost" :disabled="page >= totalPages" @click="page += 1" />
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
