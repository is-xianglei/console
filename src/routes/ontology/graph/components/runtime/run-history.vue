<script setup lang="ts">
import { computed, onMounted, ref, useCssModule } from 'vue'
import * as governanceApi from '@/http/ontology/governance'
import type { ActionExecutionLog } from '@/interfaces/ontology/model'
import { RelativeTime } from '@/components'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyRunHistory' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const open = ref(true)
const logs = ref<ActionExecutionLog[]>([])
const loading = ref(false)
const loadError = ref('')
const statusFilter = ref('all')

const FILTERS = [
  { label: '全部', value: 'all' },
  { label: '待审批', value: 'pending' },
  { label: '成功', value: 'success' },
  { label: '失败', value: 'failed' },
  { label: '已校验', value: 'validated' },
]

const STATUS_META: Record<string, { label: string; tone: string }> = {
  pending: { label: '待审批', tone: 'dotWarning' },
  success: { label: '成功', tone: 'dotSuccess' },
  failed: { label: '失败', tone: 'dotError' },
  validated: { label: '已校验', tone: 'dotInfo' },
  approved: { label: '已批准', tone: 'dotSuccess' },
  rejected: { label: '已拒绝', tone: 'dotError' },
  executing: { label: '执行中', tone: 'dotInfo' },
  validating: { label: '校验中', tone: 'dotInfo' },
  rolled_back: { label: '已回滚', tone: 'dotWarning' },
}

const filtered = computed(() => {
  if (statusFilter.value === 'all') return logs.value
  if (statusFilter.value === 'validated') return logs.value.filter((item) => item.status === 'validated')
  return logs.value.filter((item) => item.status === statusFilter.value)
})

async function load() {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId) return
  loading.value = true
  loadError.value = ''
  try {
    logs.value = await governanceApi.listExecutionLogs(ontologyId)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())

function targetOf(log: ActionExecutionLog): string {
  return log.objectInstanceLabel || log.objectInstanceId || log.objectTypeName || ''
}
</script>

<template>
  <USlideover v-model:open="open" title="运行历史" side="right" :ui="{ content: 'sm:max-w-xl' }" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <div :class="styles.toolbar">
        <USelect v-model="statusFilter" :items="FILTERS" size="sm" />
        <span :class="styles.grow" />
        <UButton icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" aria-label="刷新" :loading="loading" @click="load" />
      </div>
      <p v-if="loadError" :class="styles.error">{{ loadError }}</p>
      <p v-else-if="!loading && filtered.length === 0" :class="styles.empty">暂无执行记录</p>
      <div v-else :class="styles.table">
        <div v-for="log in filtered" :key="log.id" :class="styles.row">
          <span
            :class="[styles.dot, styles[STATUS_META[log.status]?.tone ?? 'dotIdle']]"
            :aria-label="STATUS_META[log.status]?.label ?? log.status"
          />
          <span :class="styles.rowMain">
            <span :class="styles.rowTitle">{{ log.actionName }}</span>
            <span :class="styles.rowSub">{{ targetOf(log) || '—' }}</span>
          </span>
          <span :class="styles.cell">{{ STATUS_META[log.status]?.label ?? log.status }}</span>
          <span :class="styles.cell">{{ log.triggerSource === 'manual' ? '手动' : log.triggerSource?.startsWith('sentinel') ? '哨兵' : log.triggerSource || '—' }}</span>
          <RelativeTime :value="log.executedAt" />
        </div>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
