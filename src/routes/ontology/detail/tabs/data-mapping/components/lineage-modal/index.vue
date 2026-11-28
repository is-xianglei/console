<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import { ApiError } from '@/http'
import * as datasetsApi from '@/http/ontology/datasets'
import {
  REVIEW_LABEL,
  REVIEW_REASON,
  STATUS_ADVICE,
  STATUS_DETAIL,
  STATUS_LABEL,
  STATUS_TONE,
  formatCount,
  formatFullDateTime,
  formatShortDateTime,
  isReviewIssue,
  matchAppliedVersion,
  qualityPercent,
  worstReviewState,
  type AppliedVersionInfo,
  type DatasetVersionRef,
  type MappingDataset,
  type MappingRow,
} from '../../mapping-model'

defineOptions({ name: 'OntologyMappingLineageModal' })

const props = defineProps<{
  ontologyId: string
  row: MappingRow
  versions: Record<string, DatasetVersionRef[]>
}>()

const emit = defineEmits<{
  close: []
  preview: [dataset: MappingDataset]
  refresh: []
}>()

const router = useRouter()
const toast = useToast()

const confirming = ref(false)
const applying = ref(false)

const review = computed(() => worstReviewState(props.row.datasets))
const blocked = computed(() => isReviewIssue(review.value))
const blockReason = computed(() => (isReviewIssue(review.value) ? REVIEW_REASON[review.value] : ''))
const kindLabel = computed(() => (props.row.kind === 'object' ? '对象实体' : '实体关系'))
const reviewLabel = computed(() => (isReviewIssue(review.value) ? REVIEW_LABEL[review.value] : ''))
const instanceType = computed(() => `${props.row.kind === 'object' ? 'object' : 'link'}:${props.row.selection.id}`)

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

function openInstances() {
  void router.replace({ query: { tab: 'data', type: instanceType.value } })
}

function openMappingWorkspace() {
  void router.push({
    name: 'ontology-mapping',
    params: { id: props.ontologyId },
    query: { focus: `${props.row.kind === 'object' ? 'object' : 'link'}:${props.row.selection.id}` },
  })
}

function operationError(value: unknown): string {
  if (value instanceof ApiError) return value.message
  return value instanceof Error && value.message ? value.message : '重新灌入失败，请稍后重试'
}

async function applyNow() {
  const mappingId = props.row.mappingId
  if (!mappingId || applying.value) return
  applying.value = true
  try {
    const result = await datasetsApi.applyMappingFromDataset(props.ontologyId, mappingId)
    toast.add({
      title: '重新灌入完成',
      description: `对象实例 ${formatCount(result.total_entities)} 条 · 关系实例 ${formatCount(result.total_relations)} 条 · 哨兵评估 ${result.sentinel_dispatch.evaluated} 次、触发 ${result.sentinel_dispatch.fired} 次`,
      color: 'success',
      icon: 'i-lucide-circle-check',
    })
    confirming.value = false
    emit('refresh')
  } catch (caught) {
    toast.add({
      title: '重新灌入失败',
      description: operationError(caught),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <UModal
    :open="true"
    :title="row.name"
    :description="`${kindLabel} · ${row.technicalName}`"
    :ui="{ content: 'w-[calc(100vw-2rem)] max-w-[46rem]', body: 'max-h-[68vh] overflow-y-auto' }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <div :class="$style.body">
        <section :class="$style.note" :data-tone="STATUS_TONE[row.status]">
          <UIcon
            :name="row.status === 'ready' ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
            :class="$style.noteIcon"
          />
          <div :class="$style.noteText">
            <b>{{ STATUS_DETAIL[row.status] }}</b>
            <p>
              <template v-if="row.mappingExists && row.instanceCount > 0">
                <button type="button" :class="$style.link" @click="openInstances">{{ formatCount(row.instanceCount) }} 条实例</button>，可供实例查询与治理规则使用
              </template>
              <template v-else>暂无产出实例</template>
            </p>
            <p>{{ STATUS_ADVICE[row.status] }}</p>
          </div>
        </section>

        <section :class="$style.section">
          <h3 :class="$style.sectionTitle">数据链路</h3>
          <div :class="$style.chain">
            <span :class="$style.chainSide">
              <span v-for="dataset in row.datasets" :key="dataset.id" :class="$style.chainItem">
                <UIcon name="i-lucide-database" />{{ dataset.name }}
              </span>
              <span v-if="!row.datasets.length" :class="[$style.chainItem, $style.muted]">
                <UIcon name="i-lucide-database" />未连接数据资产
              </span>
            </span>
            <UIcon name="i-lucide-arrow-right" :class="$style.chainArrow" />
            <span :class="[$style.chainItem, $style.chainTarget]">
              <UIcon :name="row.kind === 'object' ? 'i-lucide-box' : 'i-lucide-git-branch'" />{{ row.name }}
            </span>
          </div>
        </section>

        <section v-if="row.datasets.length" :class="$style.section">
          <h3 :class="$style.sectionTitle">来源数据资产</h3>
          <ul :class="$style.sources">
            <li v-for="dataset in row.datasets" :key="dataset.id" :class="$style.source">
              <UIcon name="i-lucide-table-2" :class="$style.sourceIcon" />
              <span :class="$style.sourceText">
                <span :class="$style.sourceName">
                  <b :title="dataset.name">{{ dataset.name }}</b>
                  <span v-if="isReviewIssue(dataset.review)" :class="$style.review">
                    <i :class="$style.dot" aria-hidden="true"></i>{{ REVIEW_LABEL[dataset.review] }}
                  </span>
                </span>
                <small :title="sourceTitle(dataset)">{{ sourceMeta(dataset) }}</small>
              </span>
              <UTooltip :text="isReviewIssue(dataset.review) ? REVIEW_REASON[dataset.review] : `预览数据源 ${dataset.name}`">
                <UButton
                  icon="i-lucide-eye"
                  label="预览"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :disabled="isReviewIssue(dataset.review)"
                  @click="emit('preview', dataset)"
                />
              </UTooltip>
            </li>
          </ul>
        </section>

        <section v-if="row.kind === 'object' && row.mappingId" :class="$style.section">
          <div :class="$style.reconcile">
            <div :class="$style.reconcileText">
              <b>重新灌入已批准数据</b>
              <small>只读取绑定数据集的最新已批准版本，按当前发布结构重写对象与关系实例，并触发一次哨兵评估。</small>
            </div>
            <UTooltip :text="blocked ? blockReason : '从绑定数据集的最新已批准版本重新灌入'">
              <UButton
                label="立即灌入"
                size="sm"
                color="primary"
                :loading="applying"
                :disabled="blocked || applying"
                @click="confirming = true"
              />
            </UTooltip>
          </div>
          <p v-if="blocked" :class="$style.warning">
            <UIcon name="i-lucide-circle-alert" />来源数据集{{ reviewLabel }}，不能灌入；请先完成数据审核。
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
                <small v-if="pair.sourceType">{{ pair.sourceType }}</small>
              </span>
              <UIcon name="i-lucide-arrow-right" :class="$style.pairArrow" />
              <span :class="$style.field">
                <b>{{ pair.target }}</b>
                <small v-if="pair.targetType">{{ pair.targetType }}</small>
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
            <span>{{ row.missingFields.join('、') }}</span>
          </div>
        </section>
      </div>
    </template>

    <template #footer>
      <div :class="$style.footer">
        <span :class="$style.footerStatus" :data-tone="STATUS_TONE[row.status]">
          <i :class="$style.dot" aria-hidden="true"></i>{{ STATUS_LABEL[row.status] }}
        </span>
        <UButton
          label="查看字段映射"
          icon="i-lucide-workflow"
          color="neutral"
          variant="outline"
          @click="openMappingWorkspace"
        />
      </div>
    </template>
  </UModal>

  <UModal
    v-model:open="confirming"
    title="确认重新灌入数据"
    description="将从绑定数据集的最新已批准版本读取数据，重写该对象的对象与关系实例，并触发一次哨兵评估。已存在的实例会被新版本数据覆盖更新。"
    :ui="{ content: 'w-[min(92vw,28rem)]' }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="applying" @click="confirming = false" />
      <UButton label="确认灌入" color="primary" :loading="applying" :disabled="applying" @click="applyNow" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
