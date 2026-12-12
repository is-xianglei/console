<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as versionsApi from '@/http/ontology/versions'
import type { ImpactReport, RuntimeStateConflict, VersionNode } from '@/interfaces/ontology/model'
import SemanticReadinessSection from '@/routes/ontology/detail/components/semantic-readiness-section/index.vue'
import { MAPPING_CODES, PROPERTY_MAPPING_CODES, concisePromotionError, groupReleaseIssues, runtimeValueText } from '../../trial-plan'

/** 发布前检查：阻断/就绪结论、运行态冲突、按元素归组的问题、业务语义、结构影响与破坏性变更。 */
defineOptions({ name: 'OntologyReleaseReviewModal' })

const props = defineProps<{
  ontologyId: number
  node: VersionNode | null
}>()

const emit = defineEmits<{
  promoted: [release: VersionNode]
  /** 发布失败：版本弹窗顶部的提示条也记一笔（照参考） */
  failed: [message: string]
  repair: [draft: VersionNode]
  clear: []
}>()

const open = computed({
  get: () => props.node !== null,
  set: (value: boolean) => { if (!value) emit('clear') },
})

const impact = ref<ImpactReport | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const submitting = ref(false)
const actionError = ref<string | null>(null)
let requestSeq = 0

async function load() {
  const node = props.node
  if (!node) return
  const seq = ++requestSeq
  loading.value = true
  loadError.value = null
  actionError.value = null
  try {
    const value = await versionsApi.getImpact(props.ontologyId, node.id)
    if (seq !== requestSeq) return
    impact.value = value
  } catch (error) {
    if (seq !== requestSeq) return
    impact.value = null
    loadError.value = error instanceof Error ? error.message : '发布前检查加载失败'
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(() => props.node?.id, (id) => {
  if (!id) {
    impact.value = null
    loadError.value = null
    return
  }
  void load()
}, { immediate: true })

const readiness = computed(() => impact.value?.release_readiness)
const blocking = computed(() => {
  const value = impact.value
  if (!value) return false
  return value.base_outdated || !value.release_readiness.ready
})

const conflicts = computed(() => readiness.value?.runtime_state_conflicts ?? null)
const hasConflicts = computed(() => (conflicts.value?.total_count ?? 0) > 0)

const issues = computed(() => (readiness.value?.errors ?? []).filter((item) => item.code !== 'runtime_state_conflict'))
const groups = computed(() => groupReleaseIssues(issues.value))
/**
 * Accordion 按 label / value 取项，归组结果补上这两个键再喂进去。
 * 属性未映射的问题已经用字段标签列过，逐条消息里不再重复（照参考）。
 */
const groupItems = computed(() => groups.value.map((group) => ({
  ...group,
  label: group.title,
  value: group.key,
  messages: group.issues.filter((issue) => !PROPERTY_MAPPING_CODES.has(issue.code)),
})))
const mappingIssueCount = computed(() => issues.value.filter((item) => MAPPING_CODES.has(item.code)).length)
const propertyIssueCount = computed(() => issues.value.filter((item) => PROPERTY_MAPPING_CODES.has(item.code)).length)
/** 后端给 create_draft 表示可以从这个已冻结的版本分出修复草稿；rebase 表示发布基线变了，要先合并最新发布。 */
const repairable = computed(() => readiness.value?.repair_strategy === 'create_draft')

const blockedReason = computed(() => {
  if (hasConflicts.value) return `发现 ${conflicts.value!.total_count} 项当前运行态与试跑候选值冲突。`
  if (mappingIssueCount.value > 0) {
    const elements = groups.value.filter((group) => group.issues.some((item) => MAPPING_CODES.has(item.code))).length
    const properties = propertyIssueCount.value > 0 ? `，其中 ${propertyIssueCount.value} 个存储属性尚未映射` : ''
    return `发现 ${elements} 个本体元素存在 ${mappingIssueCount.value} 项映射问题${properties}。`
  }
  return `仍有 ${readiness.value?.blocking_count ?? issues.value.length} 项发布条件未满足。`
})

const blockedHint = computed(() => {
  if (hasConflicts.value) return '这些值来自动作、人工或其他非数据湖运行态。系统不会自动选择保留或覆盖，请先结合业务事实处理冲突后重新试跑。'
  if (repairable.value) return `${props.node?.version_number ?? ''} 已完成试跑并被冻结，系统会从它创建一个完整草稿分支；补齐后需重新试跑。`
  return '当前发布基线已经变化，请先基于最新发布版合并本分支改动，再重新试跑。'
})

async function promote() {
  const node = props.node
  const report = impact.value
  if (!node || !report || submitting.value) return
  const trialRunId = readiness.value?.trial_run_id ?? node.latest_trial?.id
  if (!trialRunId) return
  submitting.value = true
  actionError.value = null
  try {
    const release = await versionsApi.promote(props.ontologyId, node.id, {
      trial_run_id: trialRunId,
      impact_hash: report.impact_hash,
      version_label: node.version_label || undefined,
    })
    emit('promoted', release)
  } catch (error) {
    actionError.value = concisePromotionError(error)
    emit('failed', actionError.value)
  } finally {
    submitting.value = false
  }
}

async function createRepairDraft() {
  const node = props.node
  if (!node || submitting.value) return
  submitting.value = true
  actionError.value = null
  try {
    const draft = await versionsApi.createDraft(props.ontologyId, readiness.value?.repair_source_version_id ?? node.id, {
      version_label: '发布修复',
      description: `修复 ${node.version_number} 的发布前检查问题`,
    })
    emit('repair', draft)
  } catch (error) {
    actionError.value = `创建修复分支失败：${error instanceof Error ? error.message : '操作失败'}`
  } finally {
    submitting.value = false
  }
}

function conflictTitle(conflict: RuntimeStateConflict): string {
  if (conflict.resource_kind === 'link') return `链接 ${conflict.link_id ?? ''} · ${conflict.link_type_id ?? '未知类型'}`
  if (conflict.resource_kind === 'object') return `对象 ${conflict.object_id ?? ''} · ${conflict.object_type_id ?? '未知类型'}`
  return `${conflict.object_id ?? ''} · ${conflict.property ?? ''}`
}

/** 对比两侧的标签按资源类型区分（照参考）：关系、对象、属性值。 */
function currentLabel(conflict: RuntimeStateConflict): string {
  if (conflict.resource_kind === 'link') return '当前正式关系'
  if (conflict.resource_kind === 'object') return '当前正式对象'
  return '当前运行态值'
}

function candidateLabel(conflict: RuntimeStateConflict): string {
  if (conflict.resource_kind === 'link') return '试跑候选关系'
  if (conflict.resource_kind === 'object') return '试跑候选对象'
  return '试跑候选值'
}

function currentValue(conflict: RuntimeStateConflict): string {
  if (conflict.resource_kind === 'objectProperty' && conflict.current_present === false) return '（当前不存在此属性）'
  return runtimeValueText(conflict.current, conflict.resource_kind === 'objectProperty' ? conflict.property ?? '' : conflict.resource_kind)
}

function candidateValue(conflict: RuntimeStateConflict): string {
  if (conflict.resource_kind === 'objectProperty') {
    if (conflict.candidate_present === false) return conflict.candidate_object_present === false ? '（候选将删除此对象）' : '（候选将删除此属性）'
    return runtimeValueText(conflict.candidate, conflict.property ?? '')
  }
  return runtimeValueText(conflict.candidate, conflict.resource_kind)
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="`发布前检查 · ${node?.version_number ?? ''}`"
    :close="!submitting"
    :dismissible="!submitting"
    :ui="{ body: 'max-h-[76dvh] overflow-y-auto', content: 'sm:max-w-4xl', footer: 'justify-end' }"
  >
    <template #body>
      <div :class="$style.body">
        <div v-if="loading && !impact" :class="$style.loading" aria-busy="true">
          <USkeleton :class="$style.skeleton" />
          <USkeleton :class="$style.skeleton" />
        </div>

        <div v-else-if="loadError && !impact" :class="$style.failed">
          <span>{{ loadError }}</span>
          <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="load" />
        </div>

        <template v-else-if="impact">
          <div :class="$style.banner" :data-tone="blocking ? 'error' : 'success'">
            <UIcon :name="blocking ? 'i-lucide-lock' : 'i-lucide-shield-check'" :class="$style.bannerIcon" />
            <div>
              <p :class="$style.bannerTitle">{{ blocking ? '当前版本暂时不能发布' : '发布条件已满足' }}</p>
              <p :class="$style.bannerText">{{ blocking ? blockedReason : '精确试跑、数据版本和映射完整性均已通过检查，可以确认发布。' }}</p>
              <p v-if="blocking" :class="$style.bannerHint">{{ blockedHint }}</p>
            </div>
          </div>

          <section v-if="hasConflicts && conflicts" :class="$style.section">
            <div :class="$style.sectionHead">
              <h3 :class="$style.sectionTitle">当前运行态值 vs 试跑候选值</h3>
              <span :class="$style.sectionCount">{{ conflicts.total_count }} 项</span>
            </div>
            <div :class="$style.conflicts">
              <article v-for="(conflict, index) in conflicts.items" :key="index" :class="$style.conflict">
                <header :class="$style.conflictHead">
                  <code :class="$style.conflictTitle">{{ conflictTitle(conflict) }}</code>
                  <span :class="$style.conflictSource">来源：{{ runtimeValueText(conflict.source) }}</span>
                </header>
                <div :class="$style.compare">
                  <div :class="$style.compareCell">
                    <span :class="$style.compareLabel">{{ currentLabel(conflict) }}</span>
                    <code :class="$style.compareValue">{{ currentValue(conflict) }}</code>
                  </div>
                  <UIcon name="i-lucide-arrow-right" :class="$style.compareArrow" />
                  <div :class="[$style.compareCell, $style.compareCellCandidate]">
                    <span :class="$style.compareLabel">{{ candidateLabel(conflict) }}</span>
                    <code :class="$style.compareValue">{{ candidateValue(conflict) }}</code>
                  </div>
                </div>
                <p :class="$style.factId">Fact ID：{{ conflict.fact_id || '无可验证 Fact（未知来源）' }}</p>
              </article>
            </div>
            <p v-if="conflicts.truncated" :class="$style.note">当前仅展示前 {{ conflicts.item_limit }} 项，共 {{ conflicts.total_count }} 项；全部冲突仍会阻断发布。</p>
          </section>

          <section v-if="blocking && groups.length" :class="$style.section">
            <div :class="$style.sectionHead">
              <h3 :class="$style.sectionTitle">需要处理的问题</h3>
              <span :class="$style.sectionCount">{{ issues.length }} 项 · 按本体元素归组</span>
            </div>
            <UAccordion
              :items="groupItems"
              type="multiple"
              :unmount-on-hide="false"
              :ui="{ item: 'border-(--border-subtle)', label: 'min-w-0 flex-1' }"
            >
              <template #leading>
                <UIcon name="i-lucide-circle-alert" :class="$style.issueIcon" />
              </template>
              <!-- 折叠行：标题下面是归属（对象实体 / 实体关系 · 映射 X），照参考 -->
              <template #default="{ item }">
                <span :class="$style.issueTitle">{{ item.title }}</span>
                <span :class="$style.issueSub">{{ item.subtitle }}</span>
              </template>
              <template #trailing="{ item, ui }">
                <span :class="$style.issueCount">{{ item.issues.length }} 项</span>
                <UIcon name="i-lucide-chevron-down" :class="ui.trailingIcon({ class: 'ms-0 size-4' })" />
              </template>
              <template #body="{ item }">
                <div :class="$style.issueBody">
                  <div v-if="item.fields.length" :class="$style.fields">
                    <code v-for="field in item.fields" :key="field" :class="$style.field">{{ field }}</code>
                  </div>
                  <p v-for="(issue, index) in item.messages" :key="index" :class="$style.issueMessage">{{ issue.message }}</p>
                </div>
              </template>
            </UAccordion>
          </section>

          <SemanticReadinessSection
            v-if="impact.semantic_overview && node"
            :overview="impact.semantic_overview"
            :ontology-id="ontologyId"
            :version-id="node.id"
          />

          <section :class="$style.section">
            <h3 :class="$style.sectionTitle">结构影响</h3>
            <div :class="$style.impact">
              <div :class="$style.impactCell"><b :class="$style.added">+{{ impact.total.added }}</b><span>新增</span></div>
              <div :class="$style.impactCell"><b :class="$style.modified">~{{ impact.total.modified }}</b><span>修改</span></div>
              <div :class="$style.impactCell"><b :class="$style.deleted">-{{ impact.total.deleted }}</b><span>删除</span></div>
            </div>
            <p v-if="impact.breaking_count === 0" :class="$style.note">未发现结构性破坏。</p>
            <ul v-else :class="$style.breaking">
              <li v-for="(item, index) in impact.breaking" :key="index">
                <UIcon name="i-lucide-triangle-alert" />
                {{ item.message }}
              </li>
            </ul>
            <div v-if="impact.world_model_impact?.length" :class="$style.worldModel">
              <p :class="$style.worldModelTitle">
                本次删除将使 {{ impact.world_model_impact.length }} 个已发布推演服务失效
              </p>
              <p :class="$style.worldModelText">
                {{ impact.world_model_impact.map((item) => item.name).join('、') }} 声明适用的对象类型在本版本中被删除，发布后助手将无法调用它们。
              </p>
            </div>
          </section>

          <p v-if="actionError" :class="$style.error" role="alert">{{ actionError }}</p>
        </template>
      </div>
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="submitting" @click="emit('clear')" />
      <template v-if="impact">
        <template v-if="blocking">
          <UButton label="暂不可发布" icon="i-lucide-lock" color="neutral" variant="outline" disabled />
          <UButton
            v-if="repairable"
            label="创建修复分支并完善映射"
            icon="i-lucide-wrench"
            :loading="submitting"
            :disabled="submitting"
            @click="createRepairDraft"
          />
        </template>
        <UButton
          v-else
          label="确认发布"
          icon="i-lucide-rocket"
          :loading="submitting"
          :disabled="submitting"
          @click="promote"
        />
      </template>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
