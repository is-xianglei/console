<script setup lang="ts">
import { onMounted, ref, useCssModule } from 'vue'
import * as editorApi from '@/http/ontology/editor'
import * as governanceApi from '@/http/ontology/governance'
import type { SettableAutonomyLevel } from '@/interfaces/ontology/api'
import type { AutonomyActionStat } from '@/interfaces/ontology/model'
import { useToast } from '@nuxt/ui/composables'
import type { GraphWorkspaceStore } from '../../store'

defineOptions({ name: 'OntologyAutonomyPanel' })

const props = defineProps<{ store: GraphWorkspaceStore }>()
const emit = defineEmits<{ close: [] }>()

const styles = useCssModule()
const toast = useToast()
const open = ref(true)
const stats = ref<AutonomyActionStat[]>([])
const loading = ref(false)
const loadError = ref('')
const changing = ref<string | null>(null)

const LEVEL_LABEL: Record<string, string> = { L0: 'L0 影子', L1: 'L1 人审', L2: 'L2 自动' }

async function load() {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId) return
  loading.value = true
  loadError.value = ''
  try {
    stats.value = await governanceApi.getAutonomy(ontologyId)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())

async function setLevel(stat: AutonomyActionStat, level: SettableAutonomyLevel) {
  const ontologyId = props.store.ontology.value?.id
  if (!ontologyId) return
  changing.value = stat.actionId
  try {
    await editorApi.setAutonomyLevel(ontologyId, stat.actionId, level)
    toast.add({ title: `已切换为 ${LEVEL_LABEL[level]}`, color: 'success' })
    await load()
  } catch (error) {
    toast.add({ title: error instanceof Error ? error.message : '切换失败', color: 'error' })
  } finally {
    changing.value = null
  }
}
</script>

<template>
  <USlideover v-model:open="open" title="自治等级" side="right" :ui="{ content: 'sm:max-w-xl' }" @update:open="(value) => { if (!value) emit('close') }">
    <template #body>
      <p :class="styles.hint">人审阶段积累的批准率达到要求后可晋升自动执行；切换立即生效。</p>
      <p v-if="loadError" :class="styles.error">{{ loadError }}</p>
      <p v-else-if="!loading && stats.length === 0" :class="styles.empty">暂无动作</p>
      <div v-else :class="styles.table">
        <div v-for="stat in stats" :key="stat.actionId" :class="styles.row">
          <span :class="styles.rowMain">
            <span :class="styles.rowTitle">{{ stat.actionName }}</span>
            <span :class="styles.rowSub">
              审批 {{ stat.decisions.approved }}/{{ stat.decisions.total }} · 批准率
              {{ stat.decisions.approvalRate === null ? '—' : `${Math.round(stat.decisions.approvalRate * 100)}%` }}
            </span>
          </span>
          <span :class="styles.cell">{{ LEVEL_LABEL[stat.level] }}</span>
          <span :class="styles.cell">{{ stat.pending > 0 ? `待审批 ${stat.pending}` : '' }}</span>
          <UButton
            v-if="stat.level === 'L1'"
            label="晋升 L2"
            size="xs"
            color="neutral"
            variant="outline"
            :loading="changing === stat.actionId"
            @click="setLevel(stat, 'L2')"
          />
          <UButton
            v-else-if="stat.level === 'L2'"
            label="降级 L1"
            size="xs"
            color="neutral"
            variant="outline"
            :loading="changing === stat.actionId"
            @click="setLevel(stat, 'L1')"
          />
          <span v-else :class="styles.cell">由哨兵静默决定</span>
        </div>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
