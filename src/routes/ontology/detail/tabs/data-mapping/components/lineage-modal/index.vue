<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  REVIEW_COLOR,
  REVIEW_LABEL,
  REVIEW_REASON,
  STATUS_COLOR,
  STATUS_DETAIL,
  STATUS_LABEL,
  STATUS_NEXT_STEP,
  averageQuality,
  formatCount,
  formatFullDateTime,
  formatShortDateTime,
  instanceTypeParam,
  isReviewIssue,
  matchAppliedVersion,
  qualityPercent,
  worstReviewState,
  type AppliedVersionInfo,
  type DatasetVersionRef,
  type MappingDataset,
  type MappingRow,
  type ReconcileFeedback,
} from '../../mapping-model'

defineOptions({ name: 'OntologyMappingLineageModal' })

const props = defineProps<{
  ontologyId: number
  row: MappingRow
  versions: Record<string, DatasetVersionRef[]>
  /** 正在灌入的映射；灌入期间所有「立即灌入」都不可点。 */
  reconcilingMappingId: string | null
  /** 最近一次灌入的结果，照参考留在弹窗里显示。 */
  reconcileFeedback: ReconcileFeedback | null
}>()

const emit = defineEmits<{
  close: []
  preview: [dataset: MappingDataset]
  reconcile: [row: MappingRow]
}>()

const confirming = ref(false)

const review = computed(() => worstReviewState(props.row.datasets))
const blocked = computed(() => isReviewIssue(review.value))
const kindLabel = computed(() => (props.row.kind === 'object' ? '对象实体' : '实体关系'))
const reviewLabel = computed(() => (isReviewIssue(review.value) ? REVIEW_LABEL[review.value] : ''))
const avgQuality = computed(() => averageQuality(props.row.datasets))
const busy = computed(() => props.reconcilingMappingId !== null && props.reconcilingMappingId === props.row.mappingId)
const feedback = computed(() => {
  const value = props.reconcileFeedback
  return !blocked.value && value && value.mappingId === props.row.mappingId ? value : null
})

/** 跳实例数据：链接 + push，能新开标签，也能后退回映射标签。 */
const instancesLink = computed(() => ({ query: { tab: 'data', type: instanceTypeParam(props.row.selection) } }))

const workspaceLink = computed(() => ({
  name: 'ontology-mapping',
  params: { id: props.ontologyId },
  query: { focus: `${props.row.kind === 'object' ? 'object' : 'link'}:${props.row.selection.id}` },
}))

/** 在数据资产湖里查看来源数据集：按数据集类型带上 tab（参考只带 dataset，人工数据集会落到成品标签）。 */
function lakeLink(dataset: MappingDataset) {
  return { name: 'data-structured', query: { tab: dataset.source === 'curated' ? 'curated' : 'raw', dataset: String(dataset.id) } }
}

/** 改映射要在草稿里做：去当前发布的图谱页，由那里的「基于此版本开始修改」建草稿。 */
const graphLink = computed(() => ({ name: 'ontology-graph', params: { id: props.ontologyId } }))

function appliedFor(dataset: MappingDataset): AppliedVersionInfo | null {
  return matchAppliedVersion(props.versions[dataset.id] ?? [], props.row.appliedVersionByDataset[dataset.id] ?? null)
}

function sourceMeta(dataset: MappingDataset): string {
  const quality = qualityPercent(dataset.quality)
  const parts = [dataset.sourceLabel, dataset.rows == null ? '暂无行数' : `${formatCount(dataset.rows)} 行`]
  if (quality != null) parts.push(`质量 ${quality}%`)
  const applied = appliedFor(dataset)
  if (applied) {
    const at = formatShortDateTime(applied.processedAt)
    parts.push(`已灌入 v${applied.versionNo}${at ? ` · ${at}` : ''}`)
  }
  return parts.join(' · ')
}

function sourceTitle(dataset: MappingDataset): string {
  const applied = appliedFor(dataset)
  return applied
    ? `已灌入版本 v${applied.versionNo}，产出于 ${formatFullDateTime(applied.processedAt) || '未知时间'}`
    : dataset.name
}

/** 照参考：点「确认灌入」先关确认框，弹窗里的按钮转为「正在灌入…」，结果留在弹窗里。 */
function confirmReconcile() {
  confirming.value = false
  emit('reconcile', props.row)
}
</script>

<template>
  <UModal
    :open="true"
    :title="row.name"
    :description="`${kindLabel} · ${row.technicalName} · 数据血缘详情`"
    :ui="{ content: 'w-[calc(100vw-2rem)] max-w-[46rem]', header: $style.header, wrapper: $style.wrapper, close: $style.close, body: 'max-h-[68vh] overflow-y-auto' }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #title>
      <span :class="$style.headIcon" aria-hidden="true">
        <UIcon :name="row.kind === 'object' ? 'i-lucide-boxes' : 'i-lucide-git-branch'" />
      </span>
      <span :class="$style.title">
        <span :class="$style.titleText">{{ row.name }}</span>
        <UBadge
          :label="STATUS_LABEL[row.status]"
          :color="STATUS_COLOR[row.status]"
          :icon="row.status === 'ready' ? 'i-lucide-circle-check' : undefined"
          variant="soft"
          size="xs"
        />
      </span>
    </template>

    <template #actions>
      <UTooltip text="在字段级映射视图中查看该元素">
        <UButton :to="workspaceLink" icon="i-lucide-workflow" color="neutral" variant="ghost" square aria-label="查看该元素字段映射" />
      </UTooltip>
    </template>

    <template #body>
      <div :class="$style.body">
        <section :class="$style.note" :data-tone="row.status === 'ready' ? 'success' : 'warning'">
          <UIcon
            :name="row.status === 'ready' ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
            :class="$style.noteIcon"
          />
          <div :class="$style.noteText">
            <b>{{ STATUS_DETAIL[row.status] }}</b>
            <p>
              <RouterLink
                v-if="row.instanceCount > 0"
                :to="instancesLink"
                :class="$style.link"
                :title="`查看「${row.name}」的实例数据`"
              >{{ formatCount(row.instanceCount) }} 条实例</RouterLink>
              <template v-else>{{ formatCount(row.instanceCount) }} 条实例</template>可供实例查询、业务探索与治理规则使用
            </p>
          </div>
        </section>

        <section :class="$style.section">
          <h3 :class="$style.sectionTitle"><UIcon name="i-lucide-link-2" />数据链路</h3>
          <div :class="$style.chain">
            <span :class="$style.chainSide">
              <span v-for="dataset in row.datasets" :key="dataset.id" :class="$style.chainItem">
                <UIcon name="i-lucide-database" />{{ dataset.name }}
              </span>
              <span v-if="!row.datasets.length" :class="$style.chainItem" data-empty="true">
                <UIcon name="i-lucide-database" />未连接数据资产
              </span>
            </span>
            <UIcon name="i-lucide-arrow-right" :class="$style.chainArrow" />
            <span :class="[$style.chainItem, $style.chainTarget]">
              <UIcon :name="row.kind === 'object' ? 'i-lucide-boxes' : 'i-lucide-git-branch'" />{{ row.name }}
            </span>
          </div>
        </section>

        <section v-if="row.datasets.length" :class="$style.section">
          <h3 :class="$style.sectionTitle">来源数据资产</h3>
          <ul :class="$style.sources">
            <li v-for="dataset in row.datasets" :key="dataset.id" :class="$style.sourceItem">
              <div :class="$style.source">
                <span :class="$style.sourceIcon" :data-source="dataset.source"><UIcon name="i-lucide-table-2" /></span>
                <span :class="$style.sourceText">
                  <span :class="$style.sourceName">
                    <b :title="dataset.name">{{ dataset.name }}</b>
                    <UBadge
                      v-if="isReviewIssue(dataset.review)"
                      :label="REVIEW_LABEL[dataset.review]"
                      :color="REVIEW_COLOR[dataset.review]"
                      variant="soft"
                      size="xs"
                    />
                  </span>
                  <small :title="sourceTitle(dataset)">{{ sourceMeta(dataset) }}</small>
                </span>
                <UTooltip :text="isReviewIssue(dataset.review) ? REVIEW_REASON[dataset.review] : `预览数据源 ${dataset.name}`">
                  <UButton
                    icon="i-lucide-eye"
                    label="预览"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    :aria-label="`预览数据源 ${dataset.name}`"
                    :disabled="isReviewIssue(dataset.review)"
                    @click="emit('preview', dataset)"
                  />
                </UTooltip>
                <UTooltip :text="`在数据管理中查看 ${dataset.name}`">
                  <UButton
                    :to="lakeLink(dataset)"
                    icon="i-lucide-external-link"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    square
                    :aria-label="`在数据管理中查看 ${dataset.name}`"
                  />
                </UTooltip>
              </div>
              <p v-if="dataset.review === 'rejected'" :class="$style.sourceWarning" role="note">当前版本已被拒绝，仅保留审计追溯；不可预览与重新灌入。</p>
            </li>
          </ul>
          <p v-if="avgQuality != null" :class="$style.quality">来源数据平均质量 <b>{{ avgQuality }}%</b></p>
        </section>

        <section v-if="row.kind === 'object' && row.mappingId" :class="$style.section">
          <div :class="$style.reconcile">
            <div :class="$style.reconcileText">
              <b>重新灌入已批准数据</b>
              <small>只读取当前映射绑定的最新已批准版本，按当前发布结构重写对象与关系实例，并触发一次哨兵评估。</small>
            </div>
            <UTooltip :text="blocked ? '来源数据集已拒绝/待审核，不能灌入' : '从绑定数据集的最新已批准版本重新灌入'">
              <UButton
                :label="busy ? '正在灌入…' : '立即灌入'"
                icon="i-lucide-refresh-cw"
                size="sm"
                color="primary"
                variant="outline"
                :loading="busy"
                :aria-busy="busy"
                :disabled="blocked || reconcilingMappingId !== null"
                @click="confirming = true"
              />
            </UTooltip>
          </div>
          <p v-if="blocked" :class="$style.reconcileNote" data-tone="error" role="note">
            <UIcon name="i-lucide-circle-alert" />来源数据集{{ reviewLabel }}，不能灌入；请先完成数据审核。
          </p>
          <p
            v-else-if="feedback"
            :class="$style.reconcileNote"
            :data-tone="feedback.tone"
            :role="feedback.tone === 'error' ? 'alert' : 'status'"
          >
            <UIcon :name="feedback.tone === 'success' ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'" />{{ feedback.message }}
          </p>
        </section>

        <section :class="$style.section">
          <h3 :class="$style.sectionTitle">
            字段对照<span :class="$style.count">{{ row.mappedFields }} / {{ row.totalFields }}</span>
          </h3>
          <ul v-if="row.fieldPairs.length" :class="$style.pairs">
            <li v-for="(pair, index) in row.fieldPairs" :key="`${pair.source}:${pair.target}:${index}`" :class="$style.pair" :data-risk="pair.compatible === false">
              <span :class="$style.field">
                <b class="mono">{{ pair.source }}</b>
                <small>{{ pair.sourceType || '来源字段' }}</small>
              </span>
              <UIcon name="i-lucide-arrow-right" :class="$style.pairArrow" />
              <span :class="$style.field">
                <b class="mono">{{ pair.target }}</b>
                <small>{{ pair.targetType || '本体字段' }}</small>
              </span>
              <UTooltip v-if="pair.compatible === false" text="来源字段与本体字段类型不一致">
                <UIcon name="i-lucide-triangle-alert" :class="$style.riskIcon" />
                <span class="sr-only">类型不一致</span>
              </UTooltip>
            </li>
          </ul>
          <p v-else :class="$style.none">尚无字段连接</p>

          <div v-if="row.missingFields.length" :class="$style.missing">
            <b>待连接字段</b>
            <span :class="$style.missingTags">
              <UBadge v-for="field in row.missingFields" :key="field" :label="field" color="warning" variant="soft" size="xs" />
            </span>
          </div>
        </section>

        <section :class="$style.nextStep">
          <div :class="$style.nextText">
            <b>下一步</b>
            <small>{{ STATUS_NEXT_STEP[row.status] }}</small>
          </div>
          <div :class="$style.nextActions">
            <UButton
              v-if="row.status !== 'unmapped'"
              :to="workspaceLink"
              label="查看字段映射"
              trailing-icon="i-lucide-arrow-right"
              color="primary"
              variant="soft"
            />
            <UButton :to="graphLink" label="前往图谱页创建草稿" color="neutral" variant="ghost" />
          </div>
        </section>
      </div>
    </template>
  </UModal>

  <UModal
    v-model:open="confirming"
    title="确认重新灌入数据"
    :description="`将从绑定数据集的最新已批准版本读取数据，重写「${row.name}」的对象与关系实例；灌入后按当前发布结构触发哨兵评估。已存在的实例会被新版本数据覆盖更新。`"
    :ui="{ content: 'w-[min(92vw,26rem)]' }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="confirming = false" />
      <UButton label="确认灌入" color="primary" @click="confirmReconcile" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
