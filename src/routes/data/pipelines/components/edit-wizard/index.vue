<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { DryRunResult, Pipeline, PipelineColumnDefinition, ValidateDefinitionsResult } from '@/interfaces/data-integration/model'
import { formatDateTime } from '@/routes/ontology/datetime'
import { errorText } from '../../../structured/field-contract'
import { ENGINE_META, isPublished, pipelineEngine } from '../../pipeline-model'
import { isWebhookEchoColumns } from '../../preview-model'
import DryRunPagedTable from '../preview-table/dry-run-paged-table.vue'
import SampleTable from '../preview-table/sample-table.vue'
import WebhookEchoNotice from '../webhook-echo-notice/index.vue'
import {
  CONTRACT_FIELD_TYPES,
  SAMPLE_LIMIT,
  WIZARD_STEPS,
  canAdvanceAfterValidation,
  failureResult,
  hasGateNotices,
  initColumnDefinitions,
  isCleanPass,
  isInfoDirty,
  isMultiOutput,
  isStepDisabled,
  issueByFieldKey,
  lakeDeclaredPk,
  lakePkColumns,
  lastSuccessfulSample,
  mergeDryRun,
  missingByRow,
  missingRequiredFields,
  patchColumnDefinition,
  previewSummary,
  publishedColumnDefinitions,
  requiredFieldResult,
  type LastRunSample,
  type RequiredContractField,
  type WizardStep,
} from './wizard-model'

/**
 * 编辑向导（列表页「编辑」与脚本页「发布向导」共用）：流水线信息 → 执行预览 → 设置主键组 → 确认配置。
 * 未发布：第 2 步自动试运行一次，第 3 步全量校验字段契约，第 4 步保存草稿或发布（发布不改启用状态）。
 * 已发布：不重新执行，第 2 步展示最近一次成功运行的样本，契约只读，只能改名称与描述。
 * 没有 Esc / 遮罩关闭，只能点关闭或取消；名称描述改过时先确认。
 */
defineOptions({ name: 'PipelineEditWizard' })

const props = defineProps<{
  pipeline: Pipeline
}>()

const emit = defineEmits<{
  close: []
  /** 保存基础信息、保存草稿或发布成功后的最新流水线（发布时并入发布结果）。 */
  saved: [pipeline: Pipeline]
}>()

const ids = useId()
const published = computed(() => isPublished(props.pipeline))
const engine = computed(() => pipelineEngine(props.pipeline))
const engineMeta = computed(() => ENGINE_META[engine.value])
const step = ref<WizardStep>(1)
const dialogTitle = computed(() => `${published.value ? '查看已发布流水线' : '配置流水线'}「${props.pipeline.name}」`)

// ===== 第 1 步：流水线信息 =====
const name = ref(props.pipeline.name || '')
const description = ref(props.pipeline.description || '')
const infoDirty = computed(() => isInfoDirty(name.value, description.value, props.pipeline))

// ===== 第 2 步：执行预览 =====
type DryRunPhase = 'idle' | 'running' | 'done' | 'error'
const dryRunPhase = ref<DryRunPhase>('idle')
const dryRunResult = ref<DryRunResult | null>(null)
const dryRunError = ref('')
const cachedColumns = ref<string[]>([])
const cachedSample = ref<Record<string, unknown>[]>([])
const totalRows = ref(0)
const expanded = ref(false)
const lastRun = ref<'loading' | 'none' | LastRunSample>('loading')

// ===== 第 3 步：字段契约 =====
const columnDefs = ref<PipelineColumnDefinition[]>([])
const validateResult = ref<ValidateDefinitionsResult | null>(null)
const validating = ref(false)
const requiredAttempted = ref(false)

// ===== 第 4 步与通用 =====
const saving = ref(false)
const publishing = ref(false)
const actionError = ref('')
const confirmCloseOpen = ref(false)
let alive = true

const multiOutput = computed(() => isMultiOutput(dryRunResult.value))
const contractEditable = computed(() => !published.value && !multiOutput.value)
const declaredPk = computed(() => lakeDeclaredPk(dryRunResult.value))
const lakePk = computed(() => lakePkColumns(dryRunResult.value))
const pkFields = computed(() => columnDefs.value.filter((item) => item.is_primary_key))
const missing = computed(() => missingRequiredFields(columnDefs.value))
const missingRows = computed(() => (requiredAttempted.value ? missingByRow(missing.value) : new Map<number, Set<RequiredContractField>>()))
const issues = computed(() => issueByFieldKey(validateResult.value))
const showWebhookEcho = computed(() => !published.value && engine.value === 'n8n' && isWebhookEchoColumns(cachedColumns.value))
const sampleColumns = computed(() => (published.value && typeof lastRun.value === 'object' ? lastRun.value.columns : cachedColumns.value))
const sampleRows = computed(() => {
  if (!published.value) return cachedSample.value.slice(0, SAMPLE_LIMIT)
  return typeof lastRun.value === 'object' ? lastRun.value.sample : []
})
const sampleEmptyText = computed(() => {
  if (!published.value) return '暂无数据'
  return lastRun.value === 'loading' ? '加载最近一次执行结果…' : '暂无成功的执行记录，可在列表页「试运行」查看输出'
})
const lastRunAt = computed(() => (typeof lastRun.value === 'object' && lastRun.value.at ? formatDateTime(lastRun.value.at) : ''))
/** UStepper 把数字值当下标、字符串值才按 value 匹配，所以步骤值用字符串。 */
const stepperItems = computed(() => WIZARD_STEPS.map((item) => ({
  value: String(item.step),
  title: item.label,
  disabled: isStepDisabled(item.step, step.value, cachedColumns.value.length > 0),
})))
/** 校验通过但带提示：参考在这里卡住，这里允许继续。 */
const passedWithWarnings = computed(() => canAdvanceAfterValidation(validateResult.value) && !isCleanPass(validateResult.value))
const typeItems = [...CONTRACT_FIELD_TYPES]

function goStep(value: string | number | undefined) {
  const target = WIZARD_STEPS.find((item) => String(item.step) === String(value))
  if (target && !isStepDisabled(target.step, step.value, cachedColumns.value.length > 0)) step.value = target.step
}

function nextStep() {
  validateResult.value = null
  if (step.value < 4) step.value = (step.value + 1) as WizardStep
}

function prevStep() {
  if (step.value > 1) step.value = (step.value - 1) as WizardStep
}

// ===== 关闭 =====
function requestClose() {
  if (infoDirty.value) confirmCloseOpen.value = true
  else emit('close')
}

function confirmClose() {
  confirmCloseOpen.value = false
  emit('close')
}

// ===== 第 2 步：试运行 / 已发布读最近运行 =====
async function runDryRun() {
  dryRunPhase.value = 'running'
  dryRunError.value = ''
  expanded.value = false
  try {
    const result = await pipelinesApi.dryRunPipeline(props.pipeline.id)
    if (!alive) return
    const merged = mergeDryRun(result)
    dryRunResult.value = result
    cachedColumns.value = merged.columns
    cachedSample.value = merged.sample
    totalRows.value = merged.totalRows
    columnDefs.value = initColumnDefinitions(merged.columns, props.pipeline.column_definitions, result.outputs.length === 1 ? lakePkColumns(result) : undefined)
    requiredAttempted.value = false
    dryRunPhase.value = 'done'
  } catch (caught) {
    if (!alive) return
    dryRunError.value = errorText(caught, '试运行失败')
    dryRunPhase.value = 'error'
  }
}

async function loadPublishedPreview() {
  const definitions = publishedColumnDefinitions(props.pipeline)
  columnDefs.value = definitions
  cachedColumns.value = definitions.map((item) => item.field_key)
  dryRunPhase.value = 'done'
  try {
    const runs = await pipelinesApi.listPipelineRuns(props.pipeline.id)
    if (!alive) return
    const sample = lastSuccessfulSample(Array.isArray(runs) ? runs : [])
    lastRun.value = sample ?? 'none'
    if (sample && !cachedColumns.value.length) cachedColumns.value = sample.columns
  } catch {
    if (alive) lastRun.value = 'none'
  }
}

// 进入第 2 步：未发布首次自动试运行（再回来不重跑）；已发布只读，改读最近一次运行样本
watch(step, (value) => {
  if (value !== 2 || dryRunPhase.value !== 'idle') return
  if (published.value) void loadPublishedPreview()
  else void runDryRun()
})

// ===== 第 3 步：字段契约 =====
function updateColumn(index: number, patch: Partial<PipelineColumnDefinition>) {
  validateResult.value = null
  columnDefs.value = patchColumnDefinition(columnDefs.value, index, patch)
}

/** 行标红：缺必填项或有阻断错误；只是提示（warning）不标红。 */
function rowInvalid(index: number, definition: PipelineColumnDefinition): boolean {
  return issues.value.get(definition.field_key)?.severity === 'error' || Boolean(missingRows.value.get(index)?.size)
}

function fieldMissing(index: number, field: RequiredContractField): boolean {
  return Boolean(missingRows.value.get(index)?.has(field))
}

function fieldKeyTitle(definition: PipelineColumnDefinition): string | undefined {
  if (lakePk.value.has(definition.field_key)) return '湖中已固化的主键列：改名后需以「全量覆盖」运行一次重建资产'
  return definition.source_key !== definition.field_key ? `入湖时 ${definition.source_key} → ${definition.field_key}` : undefined
}

async function runValidate() {
  requiredAttempted.value = true
  if (missing.value.length) {
    validateResult.value = requiredFieldResult(missing.value)
    return
  }
  const dryRunId = dryRunResult.value?.dry_run_id
  if (!dryRunId) {
    validateResult.value = failureResult('缺少试运行数据，请回到「执行预览」重新执行')
    return
  }
  validating.value = true
  validateResult.value = null
  try {
    const result = await pipelinesApi.validateDefinitions(props.pipeline.id, dryRunId, columnDefs.value)
    if (!alive) return
    validateResult.value = result
    if (isCleanPass(result)) step.value = 4
  } catch (caught) {
    if (alive) validateResult.value = failureResult(errorText(caught, '校验请求失败'))
  } finally {
    if (alive) validating.value = false
  }
}

// ===== 保存与发布 =====
async function saveBasicInfo() {
  if (!name.value.trim()) {
    actionError.value = '流水线名称不能为空'
    return
  }
  saving.value = true
  actionError.value = ''
  try {
    const updated = await pipelinesApi.updatePipeline(props.pipeline.id, { name: name.value.trim(), description: description.value })
    emit('saved', updated)
    emit('close')
  } catch (caught) {
    actionError.value = errorText(caught, '基础信息保存失败')
  } finally {
    saving.value = false
  }
}

function draftPayload() {
  return { name: name.value, description: description.value, column_definitions: multiOutput.value ? undefined : columnDefs.value }
}

async function saveDraft() {
  saving.value = true
  actionError.value = ''
  try {
    const updated = await pipelinesApi.updatePipeline(props.pipeline.id, draftPayload())
    emit('saved', updated)
    emit('close')
  } catch (caught) {
    actionError.value = errorText(caught, '保存失败')
  } finally {
    saving.value = false
  }
}

/** 发布没有二次确认（照参考）：先保存草稿再发布，enable 固定 false。 */
async function publish() {
  publishing.value = true
  actionError.value = ''
  try {
    const updated = await pipelinesApi.updatePipeline(props.pipeline.id, draftPayload())
    const release = await pipelinesApi.publishPipeline(props.pipeline.id, false)
    emit('saved', { ...updated, id: release.id, status: release.status, version: release.version, enabled: release.enabled })
    emit('close')
  } catch (caught) {
    actionError.value = errorText(caught, '发布失败')
  } finally {
    publishing.value = false
  }
}

onBeforeUnmount(() => {
  alive = false
})
</script>

<template>
  <UModal
    :open="true"
    :dismissible="false"
    :close="false"
    :title="dialogTitle"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
  >
    <template #content>
      <header :class="$style.header">
        <h2 :class="$style.title">
          <span :class="$style.titleText">{{ dialogTitle }}</span>
          <UBadge :label="engineMeta.label" :icon="engineMeta.icon" :color="engineMeta.color" variant="soft" size="sm" :class="$style.engineBadge" />
        </h2>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭" @click="requestClose" />
      </header>

      <nav :class="$style.steps" aria-label="向导步骤">
        <UStepper
          :model-value="String(step)"
          :items="stepperItems"
          :linear="false"
          size="xs"
          :class="$style.stepper"
          @update:model-value="goStep"
        >
          <template #indicator="{ item }">
            <UIcon v-if="Number(item.value) < step" name="i-lucide-check" />
            <span v-else class="mono">{{ item.value }}</span>
          </template>
        </UStepper>
      </nav>

      <main :class="$style.body">
        <!-- 第 1 步：流水线信息 -->
        <section v-if="step === 1" :class="$style.stack">
          <UFormField label="流水线名称" :ui="{ label: $style.fieldLabel }">
            <UInput v-model="name" placeholder="输入流水线名称" class="w-full" />
          </UFormField>
          <UFormField label="描述" :ui="{ label: $style.fieldLabel }">
            <UTextarea v-model="description" :rows="3" :maxrows="6" autoresize placeholder="输入流水线描述（可选）" class="w-full" />
          </UFormField>
          <UAlert v-if="actionError" role="alert" color="error" variant="subtle" icon="i-lucide-circle-x" :title="actionError" />
        </section>

        <!-- 第 2 步：执行预览 -->
        <section v-else-if="step === 2" :class="$style.stack">
          <p v-if="dryRunPhase === 'running'" :class="$style.running" role="status">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            正在执行流水线，获取预览数据…
          </p>

          <UAlert v-else-if="dryRunPhase === 'error'" color="error" variant="subtle" icon="i-lucide-circle-x" title="试运行失败" :description="dryRunError">
            <template #actions>
              <UButton label="重试" color="error" variant="link" size="xs" :class="$style.retry" @click="runDryRun" />
            </template>
          </UAlert>

          <template v-else-if="dryRunPhase === 'done'">
            <template v-if="!published">
              <div :class="$style.previewBar">
                <span>{{ previewSummary(totalRows, cachedSample.length) }}</span>
                <div :class="$style.previewActions">
                  <UButton
                    v-if="totalRows > cachedSample.length && dryRunResult && !expanded"
                    label="展开查看全部数据"
                    icon="i-lucide-table-2"
                    color="primary"
                    variant="link"
                    size="xs"
                    @click="expanded = true"
                  />
                  <UButton label="重新执行" icon="i-lucide-eye" color="primary" variant="link" size="xs" @click="runDryRun" />
                </div>
              </div>

              <UAlert v-if="hasGateNotices(dryRunResult)" color="warning" variant="subtle" icon="i-lucide-triangle-alert">
                <template #description>
                  <div :class="$style.gateList">
                    <template v-for="(output, index) in dryRunResult?.outputs ?? []" :key="index">
                      <p v-if="output.gate_error" :class="$style.gateError">入湖预检：{{ output.gate_error }}</p>
                      <p v-for="(warning, warningIndex) in output.warnings" :key="warningIndex">{{ warning }}</p>
                    </template>
                  </div>
                </template>
              </UAlert>

              <WebhookEchoNotice v-if="showWebhookEcho" />
            </template>

            <p v-else :class="$style.infoLine">
              <UIcon name="i-lucide-info" />
              <span>已发布流水线不在此处重新执行（避免触发生产工作流）。<template v-if="lastRunAt">下方为最近一次执行（{{ lastRunAt }}）的输出样本。</template></span>
            </p>

            <DryRunPagedTable
              v-if="expanded && dryRunResult"
              :pipeline-id="pipeline.id"
              :dry-run-id="dryRunResult.dry_run_id"
              :output-count="dryRunResult.outputs.length"
              collapsible
              @collapse="expanded = false"
            />
            <SampleTable v-else :columns="sampleColumns" :rows="sampleRows" :empty-text="sampleEmptyText" />

            <div v-if="!published && !cachedColumns.length" :class="$style.noColumns">
              <UIcon name="i-lucide-triangle-alert" />
              <p>流水线执行未产生任何数据列</p>
            </div>
          </template>
        </section>

        <!-- 第 3 步：设置主键组 -->
        <section v-else-if="step === 3" :class="$style.stack">
          <UBadge v-if="published" label="已发布 · 只读" icon="i-lucide-lock" color="warning" variant="soft" size="sm" :class="$style.readonlyBadge" />

          <UAlert
            v-if="multiOutput && !published"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="该流水线单次执行产出多个数据集，流水线级字段契约暂不适用（主键的正确粒度是每个数据集一个，请在任务/资产湖粒度管理）。可直接进入下一步。"
          />

          <UAlert v-if="lakePk.size" color="warning" variant="subtle" icon="i-lucide-lock">
            <template #description>
              资产湖已固化主键契约 <b class="mono">{{ declaredPk }}</b>（已自动勾选）。可以修改，但改动后需以「全量覆盖」方式运行一次重建资产（会重写湖中声明并重建实例身份）；增量/合并入库在对齐前会失败。
            </template>
          </UAlert>

          <p v-if="pkFields.length" :class="$style.pkLine">
            主键：{{ pkFields.map((item) => item.field_key).join('、') }}<template v-if="pkFields.length > 1">（复合主键）</template>
          </p>

          <div :class="$style.contractWrap">
            <table :class="$style.contract">
              <thead>
                <tr>
                  <th :class="$style.colSource">原始列名</th>
                  <th :class="$style.colKey">字段标识（入湖列名）<span :class="$style.required" aria-label="必填">*</span></th>
                  <th :class="$style.colName">字段名称<span :class="$style.required" aria-label="必填">*</span></th>
                  <th :class="$style.colType">字段类型<span :class="$style.required" aria-label="必填">*</span></th>
                  <th :class="$style.colCheck">主键</th>
                  <th :class="$style.colCheck">允许空</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(definition, index) in columnDefs" :key="index" :data-invalid="rowInvalid(index, definition) || undefined">
                  <td :title="definition.source_key">
                    <span :class="$style.sourceCell">
                      <span :class="$style.sourceKey">{{ definition.source_key }}</span>
                      <span v-if="definition.is_primary_key" role="img" aria-label="主键" title="主键" :class="$style.flag" data-kind="pk">
                        <UIcon name="i-lucide-key-round" />
                      </span>
                      <span v-if="!definition.nullable" role="img" aria-label="非空" title="非空" :class="$style.flag">
                        <UIcon name="i-lucide-lock" />
                      </span>
                    </span>
                  </td>
                  <td>
                    <UInput
                      :model-value="definition.field_key"
                      :disabled="!contractEditable"
                      required
                      aria-required="true"
                      :title="fieldKeyTitle(definition)"
                      :color="fieldMissing(index, 'field_key') ? 'error' : undefined"
                      :highlight="fieldMissing(index, 'field_key')"
                      :aria-invalid="fieldMissing(index, 'field_key') || undefined"
                      :aria-describedby="fieldMissing(index, 'field_key') ? `${ids}-key-${index}` : undefined"
                      :aria-label="`原始列 ${definition.source_key} 的字段标识`"
                      :trailing-icon="lakePk.has(definition.field_key) ? 'i-lucide-lock' : undefined"
                      :ui="{ base: [$style.codeInput, definition.source_key !== definition.field_key ? $style.renamed : ''], trailingIcon: $style.lockIcon }"
                      size="sm"
                      class="w-full"
                      @update:model-value="(value: string) => updateColumn(index, { field_key: value })"
                    />
                    <p v-if="fieldMissing(index, 'field_key')" :id="`${ids}-key-${index}`" :class="$style.fieldError">字段标识为必填项</p>
                  </td>
                  <td>
                    <UInput
                      :model-value="definition.field_name"
                      :disabled="!contractEditable"
                      required
                      aria-required="true"
                      :color="fieldMissing(index, 'field_name') ? 'error' : undefined"
                      :highlight="fieldMissing(index, 'field_name')"
                      :aria-invalid="fieldMissing(index, 'field_name') || undefined"
                      :aria-describedby="fieldMissing(index, 'field_name') ? `${ids}-name-${index}` : undefined"
                      :aria-label="`原始列 ${definition.source_key} 的字段名称`"
                      size="sm"
                      class="w-full"
                      @update:model-value="(value: string) => updateColumn(index, { field_name: value })"
                    />
                    <p v-if="fieldMissing(index, 'field_name')" :id="`${ids}-name-${index}`" :class="$style.fieldError">字段名称为必填项</p>
                  </td>
                  <td>
                    <USelect
                      :model-value="definition.field_type"
                      :items="typeItems"
                      :disabled="!contractEditable"
                      aria-required="true"
                      :color="fieldMissing(index, 'field_type') ? 'error' : undefined"
                      :highlight="fieldMissing(index, 'field_type')"
                      :aria-invalid="fieldMissing(index, 'field_type') || undefined"
                      :aria-describedby="fieldMissing(index, 'field_type') ? `${ids}-type-${index}` : undefined"
                      :aria-label="`原始列 ${definition.source_key} 的字段类型`"
                      size="sm"
                      class="w-full"
                      @update:model-value="(value: string) => updateColumn(index, { field_type: value })"
                    />
                    <p v-if="fieldMissing(index, 'field_type')" :id="`${ids}-type-${index}`" :class="$style.fieldError">字段类型为必填项</p>
                  </td>
                  <td :class="$style.center">
                    <UCheckbox
                      :model-value="definition.is_primary_key"
                      :disabled="!contractEditable"
                      color="warning"
                      :aria-label="`原始列 ${definition.source_key} 设为主键`"
                      @update:model-value="(value: boolean | 'indeterminate') => updateColumn(index, { is_primary_key: value === true })"
                    />
                  </td>
                  <td :class="$style.center">
                    <span :title="definition.is_primary_key ? '主键列必须非空' : '允许该列为空'">
                      <UCheckbox
                        :model-value="definition.is_primary_key ? false : definition.nullable"
                        :disabled="!contractEditable || definition.is_primary_key"
                        :aria-label="`原始列 ${definition.source_key} 允许为空`"
                        @update:model-value="(value: boolean | 'indeterminate') => updateColumn(index, { nullable: value === true })"
                      />
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <UAlert v-if="validateResult && !validateResult.valid" role="alert" aria-live="polite" color="error" variant="subtle">
            <template #description>
              <ul :class="$style.issueList">
                <li v-for="(issue, index) in validateResult.errors" :key="index" :data-severity="issue.severity">
                  <UIcon :name="issue.severity === 'warning' ? 'i-lucide-triangle-alert' : 'i-lucide-circle-x'" :class="$style.issueIcon" />
                  <span><span v-if="issue.field_key" class="mono">[{{ issue.field_key }}]</span>{{ issue.message }}</span>
                </li>
              </ul>
            </template>
          </UAlert>
          <UAlert
            v-else-if="validateResult && isCleanPass(validateResult)"
            color="success"
            variant="subtle"
            icon="i-lucide-circle-check"
            :title="`全量校验通过（共 ${totalRows.toLocaleString('zh-CN')} 行），可以进入下一步`"
          />
          <UAlert v-else-if="passedWithWarnings" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="校验完成，但存在以下问题需要处理">
            <template #description>
              <ul :class="$style.issueList">
                <li v-for="(issue, index) in validateResult?.errors ?? []" :key="index" data-severity="warning">
                  <span><span v-if="issue.field_key" class="mono">[{{ issue.field_key }}]</span>{{ issue.message }}</span>
                </li>
              </ul>
            </template>
          </UAlert>
        </section>

        <!-- 第 4 步：确认配置 -->
        <section v-else :class="$style.stack">
          <div :class="$style.summary">
            <div :class="$style.summaryCard">
              <p :class="$style.summaryLabel">流水线名称</p>
              <p :class="$style.summaryValue">{{ name || '未设置' }}</p>
            </div>
            <div :class="$style.summaryCard">
              <p :class="$style.summaryLabel">描述</p>
              <p :class="$style.summaryText">{{ description || '未填写' }}</p>
            </div>
          </div>

          <div v-if="!multiOutput && columnDefs.length">
            <p :class="$style.blockTitle">字段契约预览{{ published ? '（已封版）' : '（发布后封版）' }}</p>
            <div :class="$style.previewWrap">
              <table :class="$style.contractPreview">
                <thead>
                  <tr>
                    <th>原始列名</th>
                    <th>字段标识</th>
                    <th>字段名称</th>
                    <th>类型</th>
                    <th :class="$style.center">主键</th>
                    <th :class="$style.center">允许空</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(definition, index) in columnDefs" :key="index">
                    <td class="mono" :class="$style.dim">{{ definition.source_key }}</td>
                    <td class="mono">
                      {{ definition.field_key }}<span v-if="definition.source_key !== definition.field_key" :class="$style.renamedTag">（改名）</span>
                    </td>
                    <td>{{ definition.field_name }}</td>
                    <td><UBadge :label="definition.field_type" color="neutral" variant="soft" size="xs" /></td>
                    <td :class="$style.center">
                      <UIcon v-if="definition.is_primary_key" name="i-lucide-key-round" :class="$style.pkIcon" aria-label="主键" />
                      <template v-else>-</template>
                    </td>
                    <td :class="$style.center">
                      <template v-if="definition.nullable">是</template>
                      <b v-else :class="$style.notNull">否</b>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <DryRunPagedTable
            v-if="!published && dryRunResult"
            :pipeline-id="pipeline.id"
            :dry-run-id="dryRunResult.dry_run_id"
            :output-count="dryRunResult.outputs.length"
            title="执行预览数据"
          />

          <UAlert v-if="multiOutput" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="多产物流水线：本次仅保存名称与描述，字段契约不适用（主键在任务/资产湖粒度管理）。" />
          <UAlert
            v-if="!published && engine === 'n8n'"
            color="primary"
            variant="subtle"
            icon="i-lucide-sparkles"
            title="发布会锁定当前 n8n 版本、唯一输入输出节点与字段契约。发布后不可撤回或编辑；如需变更，请新建流水线并在验证通过后替换旧版本。"
          />
          <UAlert v-if="published" color="primary" variant="subtle" icon="i-lucide-shield-check" title="已发布，版本已锁定" />
          <UAlert v-if="actionError" role="alert" color="error" variant="subtle" icon="i-lucide-circle-x" :title="actionError" />
        </section>
      </main>

      <footer :class="$style.footer">
        <UButton v-if="step === 1" label="取消" icon="i-lucide-x" color="neutral" variant="outline" @click="requestClose" />
        <UButton v-else label="上一步" icon="i-lucide-chevron-left" color="neutral" variant="outline" @click="prevStep" />

        <div :class="$style.footerActions">
          <template v-if="step === 1">
            <UButton label="下一步" trailing-icon="i-lucide-chevron-right" color="primary" @click="nextStep" />
            <UButton
              label="保存基础信息"
              icon="i-lucide-save"
              color="primary"
              variant="outline"
              :loading="saving"
              :disabled="saving || !infoDirty || !name.trim()"
              @click="saveBasicInfo"
            />
          </template>

          <UButton v-else-if="step === 2" label="下一步" trailing-icon="i-lucide-chevron-right" color="primary" :disabled="dryRunPhase !== 'done'" @click="nextStep" />

          <template v-else-if="step === 3">
            <template v-if="contractEditable">
              <!-- 校验通过但有提示时也能继续（参考在这里没有前进入口） -->
              <UButton v-if="passedWithWarnings" label="下一步" trailing-icon="i-lucide-chevron-right" color="primary" variant="outline" @click="step = 4" />
              <UButton :label="validating ? '全量校验中…' : '校验并下一步'" color="primary" :loading="validating" :disabled="validating" @click="runValidate" />
            </template>
            <UButton v-else label="下一步" trailing-icon="i-lucide-chevron-right" color="primary" @click="nextStep" />
          </template>

          <template v-else-if="!published">
            <UButton
              label="保存草稿"
              icon="i-lucide-save"
              color="neutral"
              variant="outline"
              :loading="saving"
              :disabled="saving || publishing"
              @click="saveDraft"
            />
            <UButton label="发布" icon="i-lucide-rocket" color="primary" :loading="publishing" :disabled="saving || publishing" @click="publish" />
          </template>

          <UButton
            v-else
            :label="infoDirty ? '保存并完成' : '完成'"
            :icon="infoDirty ? 'i-lucide-save' : undefined"
            color="primary"
            :loading="saving"
            :disabled="saving || !name.trim()"
            @click="infoDirty ? saveBasicInfo() : emit('close')"
          />
        </div>
      </footer>
    </template>
  </UModal>

  <UModal
    :open="confirmCloseOpen"
    title="关闭并放弃未保存修改"
    description="流水线名称/描述有未保存的修改，关闭后将丢失。确认关闭？"
    :ui="{ content: $style.confirm }"
    @update:open="(open: boolean) => { if (!open) confirmCloseOpen = false }"
  >
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="confirmCloseOpen = false" />
      <UButton label="确认" color="warning" @click="confirmClose" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
