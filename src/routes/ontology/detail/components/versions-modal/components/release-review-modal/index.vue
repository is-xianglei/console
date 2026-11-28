<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as versionsApi from '@/http/ontology/versions'
import type { ImpactReport, RuntimeStateConflict, VersionNode } from '@/interfaces/ontology/model'
import SemanticReadinessSection from '@/routes/ontology/detail/components/semantic-readiness-section/index.vue'
import { MAPPING_CODES, groupReleaseIssues, runtimeValueText } from '../../trial-plan'

/** 发布前检查：阻断/就绪结论、运行态冲突、按元素归组的问题、业务语义、结构影响与破坏性变更。 */
defineOptions({ name: 'OntologyReleaseReviewModal' })

const props = defineProps<{
  ontologyId: string
  node: VersionNode | null
  /** 当前发布版本号，用于说明基线 */
  currentVersion: string | null
}>()

const emit = defineEmits<{
  promoted: [release: VersionNode]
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

const readiness = computed(() => impact.value?.releaseReadiness)
const blocking = computed(() => {
  const value = impact.value
  if (!value) return false
  return value.baseOutdated || !value.releaseReadiness.ready
})

const conflicts = computed(() => readiness.value?.runtimeStateConflicts ?? null)
const hasConflicts = computed(() => (conflicts.value?.totalCount ?? 0) > 0)

const issues = computed(() => (readiness.value?.errors ?? []).filter((item) => item.code !== 'runtime_state_conflict'))
const groups = computed(() => groupReleaseIssues(issues.value))
/** Accordion 按 label / value 取项，归组结果补上这两个键再喂进去。 */
const groupItems = computed(() => groups.value.map((group) => ({ ...group, label: group.title, value: group.key })))
const mappingIssueCount = computed(() => issues.value.filter((item) => MAPPING_CODES.has(item.code)).length)
const repairable = computed(() => readiness.value?.repairStrategy === 'create_draft')

const blockedReason = computed(() => {
  if (hasConflicts.value) return `发现 ${conflicts.value!.totalCount} 项当前运行态与试跑候选值冲突。`
  if (mappingIssueCount.value > 0) return `发现 ${groups.value.filter((group) => group.issues.some((item) => MAPPING_CODES.has(item.code))).length} 个本体元素存在 ${mappingIssueCount.value} 项映射问题。`
  return `仍有 ${readiness.value?.blockingCount ?? issues.value.length} 项发布条件未满足。`
})

const blockedHint = computed(() => {
  if (hasConflicts.value) return '这些值来自动作、人工或其他非数据湖运行态，系统不会自动覆盖，请先结合业务事实处理冲突后重新试跑。'
  if (props.node?.lifecycle_status === 'trial_ready') return '该版本已完成试跑并被冻结，从它创建草稿补齐问题后需要重新试跑。'
  return `当前发布已变化，请先基于 ${props.currentVersion ?? '最新发布'} 合并本分支改动，再重新试跑。`
})

async function promote() {
  const node = props.node
  const report = impact.value
  if (!node || !report || submitting.value) return
  const trialRunId = readiness.value?.trialRunId ?? node.latest_trial?.id
  if (!trialRunId) return
  submitting.value = true
  actionError.value = null
  try {
    const release = await versionsApi.promote(props.ontologyId, node.id, {
      trialRunId,
      impactHash: report.impactHash,
      versionLabel: node.version_label || undefined,
    })
    emit('promoted', release)
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : '发布失败，请重新检查后再试'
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
    const draft = await versionsApi.createDraft(props.ontologyId, readiness.value?.repairSourceVersionId ?? node.id, {
      versionLabel: '发布修复',
      description: `修复 ${node.version_number} 的发布前检查问题`,
    })
    emit('repair', draft)
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : '创建修复分支失败'
  } finally {
    submitting.value = false
  }
}

function conflictTitle(conflict: RuntimeStateConflict): string {
  if (conflict.resourceKind === 'link') return `关系 ${conflict.linkId ?? ''} · ${conflict.linkTypeId ?? '未知类型'}`
  if (conflict.resourceKind === 'object') return `对象 ${conflict.objectId ?? ''} · ${conflict.objectTypeId ?? '未知类型'}`
  return `${conflict.objectId ?? ''} · ${conflict.property ?? ''}`
}

function currentValue(conflict: RuntimeStateConflict): string {
  if (conflict.resourceKind === 'objectProperty' && conflict.currentPresent === false) return '（当前不存在此属性）'
  return runtimeValueText(conflict.current, conflict.resourceKind === 'objectProperty' ? conflict.property ?? '' : conflict.resourceKind)
}

function candidateValue(conflict: RuntimeStateConflict): string {
  if (conflict.resourceKind === 'objectProperty') {
    if (conflict.candidatePresent === false) return conflict.candidateObjectPresent === false ? '（候选将删除此对象）' : '（候选将删除此属性）'
    return runtimeValueText(conflict.candidate, conflict.property ?? '')
  }
  return runtimeValueText(conflict.candidate, conflict.resourceKind)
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
              <p :class="$style.bannerText">{{ blocking ? blockedReason : '精确试跑、数据版本与映射完整性都已通过检查，可以确认发布。' }}</p>
              <p v-if="blocking" :class="$style.bannerHint">{{ blockedHint }}</p>
            </div>
          </div>

          <section v-if="hasConflicts && conflicts" :class="$style.section">
            <div :class="$style.sectionHead">
              <h3 :class="$style.sectionTitle">运行态冲突 · 当前值 vs 候选值</h3>
              <span :class="$style.sectionCount">{{ conflicts.totalCount }} 项</span>
            </div>
            <div :class="$style.conflicts">
              <article v-for="(conflict, index) in conflicts.items" :key="index" :class="$style.conflict">
                <header :class="$style.conflictHead">
                  <code :class="$style.conflictTitle">{{ conflictTitle(conflict) }}</code>
                  <span :class="$style.conflictSource">来源：{{ runtimeValueText(conflict.source) }}</span>
                </header>
                <div :class="$style.compare">
                  <div :class="$style.compareCell">
                    <span :class="$style.compareLabel">当前运行态</span>
                    <code :class="$style.compareValue">{{ currentValue(conflict) }}</code>
                  </div>
                  <UIcon name="i-lucide-arrow-right" :class="$style.compareArrow" />
                  <div :class="[$style.compareCell, $style.compareCellCandidate]">
                    <span :class="$style.compareLabel">试跑候选</span>
                    <code :class="$style.compareValue">{{ candidateValue(conflict) }}</code>
                  </div>
                </div>
              </article>
            </div>
            <p v-if="conflicts.truncated" :class="$style.note">只展示前 {{ conflicts.itemLimit }} 项，共 {{ conflicts.totalCount }} 项；全部冲突都会阻断发布。</p>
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
              :ui="{ item: 'border-(--border-subtle)' }"
            >
              <template #leading>
                <UIcon name="i-lucide-circle-alert" :class="$style.issueIcon" />
              </template>
              <template #trailing="{ item }">
                <span :class="$style.issueCount">{{ item.issues.length }} 项</span>
              </template>
              <template #body="{ item }">
                <div :class="$style.issueBody">
                  <p :class="$style.issueSub">{{ item.subtitle }}</p>
                  <div v-if="item.fields.length" :class="$style.fields">
                    <code v-for="field in item.fields" :key="field" :class="$style.field">{{ field }}</code>
                  </div>
                  <p v-for="(issue, index) in item.issues" :key="index" :class="$style.issueMessage">{{ issue.message }}</p>
                </div>
              </template>
            </UAccordion>
          </section>

          <SemanticReadinessSection v-if="impact.semanticOverview" :overview="impact.semanticOverview" />

          <section :class="$style.section">
            <h3 :class="$style.sectionTitle">结构影响</h3>
            <div :class="$style.impact">
              <div :class="$style.impactCell"><b :class="$style.added">+{{ impact.total.added }}</b><span>新增</span></div>
              <div :class="$style.impactCell"><b :class="$style.modified">~{{ impact.total.modified }}</b><span>修改</span></div>
              <div :class="$style.impactCell"><b :class="$style.deleted">-{{ impact.total.deleted }}</b><span>删除</span></div>
            </div>
            <p v-if="impact.breakingCount === 0" :class="$style.note">未发现结构性破坏。</p>
            <ul v-else :class="$style.breaking">
              <li v-for="(item, index) in impact.breaking" :key="index">
                <UIcon name="i-lucide-triangle-alert" />
                {{ item.message }}
              </li>
            </ul>
            <div v-if="impact.worldModelImpact?.length" :class="$style.worldModel">
              <p :class="$style.worldModelTitle">
                本次删除将使 {{ impact.worldModelImpact.length }} 个已发布推演服务失效
              </p>
              <p :class="$style.worldModelText">
                {{ impact.worldModelImpact.map((item) => item.name).join('、') }} 声明适用的对象类型在本版本中被删除，发布后助手将无法调用它们。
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
            label="创建修复分支"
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
