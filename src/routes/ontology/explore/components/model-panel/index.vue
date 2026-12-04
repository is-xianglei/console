<script setup lang="ts">
import { computed, defineAsyncComponent, onActivated, onDeactivated, ref, watch } from 'vue'
import { getVersionSemantic } from '@/http/ontology/workspace'
import type { VersionSemantic } from '@/interfaces/ontology/model'
import type { ExplorationSessionDetail } from '@/interfaces/ontology/exploration'
import {
  canvasCountRows,
  consistencyView,
  documentStateView,
  normalizeSemanticOverview,
  structureCountRows,
} from '../../../detail/components/versions-modal/semantic-readiness'

const GraphWorkspace = defineAsyncComponent(() => import('../../../graph/index.vue'))

defineOptions({ name: 'ExplorationModelPanel' })

const props = withDefaults(defineProps<{
  detail: ExplorationSessionDetail
  refreshKey?: number
}>(), { refreshKey: 0 })
const emit = defineEmits<{
  mapping: []
  document: []
  saved: []
  dirtyChange: [dirty: boolean]
}>()

const semantic = ref<VersionSemantic | null>(null)
const loading = ref(false)
const error = ref('')
const previewOpen = ref(false)
const consistencyOpen = ref(false)
const dirty = ref(false)
const active = ref(true)
let pending = false
let requestId = 0

const versionId = computed(() => props.detail.context.target_id)
const overview = computed(() => normalizeSemanticOverview(semantic.value?.overview))
const consistency = computed(() => overview.value ? consistencyView(overview.value) : null)
const document = computed(() => overview.value ? documentStateView(overview.value) : null)
const structureRows = computed(() => overview.value ? structureCountRows(overview.value) : [])
const canvasRows = computed(() => overview.value ? canvasCountRows(overview.value) : [])
const emptyStructure = computed(() => overview.value && structureRows.value.every((row) => row.count === 0))
const summary = computed(() => {
  if (loading.value) return '正在检查…'
  if (error.value) return '检查暂不可用'
  if (!overview.value?.has_semantic_layer) return '尚未建立业务语义'
  return consistency.value?.text ?? '等待检查'
})
const hasIssues = computed(() => Boolean(error.value || !overview.value?.has_semantic_layer || overview.value.consistency.issue_count))

async function loadSemantic() {
  const currentRequest = ++requestId
  const id = versionId.value
  if (!id) {
    semantic.value = null
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  pending = false
  try {
    const loaded = await getVersionSemantic(props.detail.ontology_id, id)
    if (currentRequest === requestId) semantic.value = loaded
  } catch (value) {
    if (currentRequest !== requestId) return
    semantic.value = null
    error.value = value instanceof Error ? value.message : '加载一致性状态失败'
  } finally {
    if (currentRequest === requestId) loading.value = false
  }
}

function setDirty(value: boolean) {
  dirty.value = value
  emit('dirtyChange', value)
}

function saved() {
  void loadSemantic()
  emit('saved')
}

watch([() => props.detail.ontology_id, versionId], () => void loadSemantic(), { immediate: true })
watch([() => props.refreshKey, () => props.detail.canvas.revision], () => {
  if (active.value) void loadSemantic()
  else pending = true
})
onActivated(() => {
  active.value = true
  if (pending) void loadSemantic()
})
onDeactivated(() => { active.value = false })
</script>

<template>
  <section :class="$style.panel" aria-label="本体模型">
    <div :class="$style.summaries">
      <section :class="$style.summarySection">
        <button type="button" :class="$style.summaryToggle" :aria-expanded="previewOpen" @click="previewOpen = !previewOpen">
          <UIcon name="i-lucide-scan-eye" :class="$style.leading" />
          <span :class="$style.summaryTitle">结构预览</span>
          <span v-if="overview" :class="$style.summaryNote">{{ overview.structure_counts.object_types }} 对象 · {{ overview.structure_counts.link_types }} 关系 · {{ overview.structure_counts.actions }} 动作</span>
          <span v-else :class="$style.summaryNote">当前绑定版本的结构快照</span>
          <UIcon :name="previewOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :class="$style.chevron" />
        </button>
        <div v-if="previewOpen" :class="$style.summaryBody">
          <p>业务场景沉淀七类模型，在下方画布完善当前版本的本体结构。</p>
          <div v-if="overview" :class="$style.countRow">
            <span :class="$style.rowLabel">本体结构</span>
            <span v-for="row in structureRows" :key="row.key">{{ row.label }} <b>{{ row.count }}</b></span>
          </div>
          <div v-if="overview" :class="$style.countRow">
            <span :class="$style.rowLabel">业务场景</span>
            <span v-for="row in canvasRows" :key="row.key">{{ row.label }} <b>{{ row.count }}</b></span>
          </div>
          <p v-if="document">{{ document.text }}</p>
        </div>
      </section>

      <section :class="$style.summarySection">
        <div :class="$style.consistencyRow">
          <button type="button" :class="$style.summaryToggle" :aria-expanded="consistencyOpen" @click="consistencyOpen = !consistencyOpen">
            <UIcon :name="loading ? 'i-lucide-loader-circle' : hasIssues ? 'i-lucide-shield-alert' : 'i-lucide-shield-check'" :class="[$style.leading, loading ? $style.spin : hasIssues ? $style.warning : $style.success]" />
            <span :class="$style.summaryTitle">一致性状态</span>
            <span :class="[$style.summaryNote, hasIssues ? $style.warning : $style.success]">{{ summary }}</span>
            <span v-if="dirty" :class="$style.summaryNote">含未保存修改</span>
            <UIcon :name="consistencyOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :class="$style.chevron" />
          </button>
          <UButton label="需求文档" icon="i-lucide-file-text" size="xs" color="neutral" variant="ghost" @click="emit('document')" />
        </div>
        <div v-if="consistencyOpen" :class="$style.summaryBody">
          <template v-if="error">
            <p role="alert">{{ error }}</p>
            <UButton label="重新检查" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="outline" @click="loadSemantic" />
          </template>
          <p v-else-if="!overview?.has_semantic_layer">当前版本尚未沉淀业务语义，可继续在对话中澄清业务并生成需求文档。</p>
          <p v-else-if="!overview.consistency.issue_count">业务场景、需求文档与已保存的本体结构保持一致。</p>
          <ul v-if="semantic?.issues.length" :class="$style.issueList">
            <li v-for="(issue, index) in semantic.issues" :key="`${issue.code}:${issue.id}:${index}`">
              <strong>{{ issue.name || '需求文档' }}</strong>
              <span>{{ issue.message }}</span>
            </li>
          </ul>
          <p v-if="dirty">一致性检查以已保存结构为准，保存后重新检查。</p>
        </div>
      </section>
    </div>

    <div v-if="emptyStructure" :class="$style.pipelineHint">
      <UIcon name="i-lucide-route" />
      <span>本体结构尚未生成，可先完善需求文档并审阅草稿，也可直接在画布创建对象。</span>
      <UButton label="查看需求文档" size="xs" color="neutral" variant="ghost" @click="emit('document')" />
    </div>

    <div v-if="versionId" :class="$style.workspace">
      <GraphWorkspace
        embedded
        :ontology-id="detail.ontology_id"
        :version-id="versionId"
        :read-only="!detail.editable"
        :refresh-key="refreshKey"
        @mapping="emit('mapping')"
        @saved="saved"
        @dirty-change="setDirty"
      />
    </div>
    <div v-else :class="$style.empty">
      <UIcon name="i-lucide-unplug" />
      <p>当前会话尚未绑定本体版本，请从版本演进入口打开在线配置。</p>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
