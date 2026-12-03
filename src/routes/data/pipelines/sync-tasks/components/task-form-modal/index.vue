<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import * as tasksApi from '@/http/data-integration/pipeline-tasks'
import type { PipelineTask, PipelineTaskScheduleType, PipelineTaskWriteMode, SelectablePipeline } from '@/interfaces/data-integration/model'
import { errorText, splitPrimaryKey } from '../../../../structured/field-contract'
import { usePipelineToast } from '../../../use-pipeline-toast'
import { WRITE_MODES, WRITE_MODE_META } from '../../task-model'
import CuratedPreview from './curated-preview.vue'
import {
  LAST_FORM_STEP,
  SCHEDULE_CARDS,
  SELECT_NONE,
  TASK_FORM_STEPS,
  activeCuratedOf,
  buildEffectText,
  columnSelectItems,
  curatedOptionLabel,
  defaultTaskForm,
  firstInvalidStep,
  isPkMismatch,
  parseIntervalInput,
  pipelineCardMeta,
  schemaColumns,
  summaryRows,
  taskPayload,
  validateStep,
  writeModeCardDesc,
  type TaskFormStep,
} from './form-model'

/**
 * 新建 / 编辑调度任务（同一套 5 步）：基本信息 → 选择流水线（已发布且已启用）→ 设置入库方式 → 调度设置 → 确认配置。
 * 步骤条不能点；点「下一步」只校验当前步，提交时按 0→3 依次校验，失败就跳回那一步。
 * 不响应 Esc 和点遮罩（照参考），只能点关闭或取消。候选加载失败时「重新加载」整页刷新（照参考）。
 * 新建成功提示「任务「名称」已创建」，编辑保存不提示。
 */
defineOptions({ name: 'TaskFormModal' })

const props = defineProps<{
  /** 编辑的任务；新建为 null。 */
  task: PipelineTask | null
  /** ?pipeline= 带来的预选流水线。 */
  presetPipelineId: number | null
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const router = useRouter()
const toast = usePipelineToast()
const isEdit = computed(() => props.task !== null)
const step = ref<TaskFormStep>(0)
const submitting = ref(false)
const error = ref('')
const form = reactive(defaultTaskForm(props.task, props.presetPipelineId))

const pipelines = ref<SelectablePipeline[]>([])
const pipelinesLoading = ref(true)
const pipelinesError = ref('')
/** 当前预览的成品集（流水线可能产出多个）。 */
const activeCuratedId = ref<number | null>(null)
let alive = true

const selectedPipeline = computed(() => pipelines.value.find((pipeline) => pipeline.id === form.pipeline_id) ?? null)
const curatedList = computed(() => selectedPipeline.value?.curated_datasets ?? [])
const activeCurated = computed(() => activeCuratedOf(selectedPipeline.value, activeCuratedId.value))
const contract = computed(() => selectedPipeline.value?.contract ?? null)
const contractColumns = computed(() => contract.value?.columns ?? [])
// 主键唯一权威源是流水线发布契约；湖中值只用于发现历史漂移，不能反向改写任务
const declaredPk = computed(() => (activeCurated.value?.primary_key || '').trim())
const contractPk = computed(() => (contract.value?.primary_key || '').trim())
const pkMismatch = computed(() => isPkMismatch(declaredPk.value, contractPk.value))
const schema = computed(() => (selectedPipeline.value ? schemaColumns(selectedPipeline.value) : []))
const stepContext = computed(() => ({ form, contractPk: contractPk.value, pkMismatch: pkMismatch.value }))
const summaryContext = computed(() => ({ form, pipeline: selectedPipeline.value, contractPk: contractPk.value, isEdit: isEdit.value }))

const stepperItems = TASK_FORM_STEPS.map((title, index) => ({ value: index, title }))
const curatedItems = computed(() => curatedList.value.map((dataset) => ({ label: curatedOptionLabel(dataset), value: String(dataset.id) })))
const softDeleteItems = computed(() => columnSelectItems(contractColumns.value, '— 不使用 —'))
const cursorItems = computed(() => columnSelectItems(contractColumns.value, '— 每次全量 —'))

async function loadPipelines() {
  pipelinesLoading.value = true
  pipelinesError.value = ''
  try {
    const result = await tasksApi.listSelectablePipelines()
    if (alive) pipelines.value = Array.isArray(result.items) ? result.items : []
  } catch (caught) {
    if (!alive) return
    pipelines.value = []
    pipelinesError.value = errorText(caught, '可用流水线加载失败，请稍后重试')
  } finally {
    if (alive) pipelinesLoading.value = false
  }
}

void loadPipelines()

// 选中流水线后默认锁定第一个成品数据集
watch([selectedPipeline, activeCuratedId], ([pipeline, curatedId]) => {
  const list = pipeline?.curated_datasets ?? []
  if (pipeline && list.length && !list.some((item) => item.id === curatedId)) activeCuratedId.value = list[0]!.id
}, { immediate: true })

function pickPipeline(pipeline: SelectablePipeline) {
  form.pipeline_id = pipeline.id
  activeCuratedId.value = pipeline.curated_datasets[0]?.id ?? null
  error.value = ''
}

function pickWriteMode(mode: PipelineTaskWriteMode) {
  form.write_mode = mode
}

function pickSchedule(type: PipelineTaskScheduleType) {
  form.schedule_type = type
}

function selectValue(value: string): string {
  return value || SELECT_NONE
}

function fromSelect(value: string): string {
  return value === SELECT_NONE ? '' : value
}

function next() {
  const message = validateStep(step.value, stepContext.value)
  if (message) {
    error.value = message
    return
  }
  error.value = ''
  step.value = Math.min(step.value + 1, LAST_FORM_STEP) as TaskFormStep
}

function prev() {
  step.value = Math.max(step.value - 1, 0) as TaskFormStep
  error.value = ''
}

async function submit() {
  const invalid = firstInvalidStep(stepContext.value)
  if (invalid) {
    error.value = invalid.error
    step.value = invalid.step
    return
  }
  submitting.value = true
  error.value = ''
  try {
    const payload = taskPayload(form)
    if (props.task) {
      await tasksApi.updatePipelineTask(props.task.id, payload)
    } else {
      await tasksApi.createPipelineTask(payload)
      toast.success(`任务「${form.name}」已创建`)
    }
    if (alive) emit('saved')
  } catch (caught) {
    if (alive) error.value = errorText(caught, '保存失败')
  } finally {
    if (alive) submitting.value = false
  }
}

function reloadPage() {
  window.location.reload()
}

function goPipelines() {
  void router.push('/data/pipelines')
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
    :title="isEdit ? '编辑调度任务' : '新建调度任务'"
    :ui="{ content: `${$style.dialog} divide-y-0` }"
  >
    <template #content>
      <header :class="$style.header">
        <h2 :class="$style.title">{{ isEdit ? '编辑调度任务' : '新建调度任务' }}</h2>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭弹窗" :class="$style.close" @click="emit('close')" />
      </header>

      <nav :class="$style.steps" aria-label="任务配置步骤">
        <UStepper :model-value="step" :items="stepperItems" color="success" size="xs" disabled :class="$style.stepper">
          <template #indicator="{ item }">
            <UIcon v-if="Number(item.value) < step" name="i-lucide-check" />
            <span v-else class="mono">{{ Number(item.value) + 1 }}</span>
          </template>
        </UStepper>
      </nav>

      <main :class="$style.body">
        <UAlert v-if="error" role="alert" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" :class="$style.error" />

        <!-- 第 1 步：基本信息 -->
        <section v-if="step === 0" :class="$style.shell">
          <UFormField label="任务名称" required :ui="{ label: $style.fieldLabel }">
            <UInput v-model="form.name" aria-label="任务名称" placeholder="例如：订单数据每日入湖" :autofocus="!isEdit" class="w-full" />
          </UFormField>
          <UFormField label="任务描述" required :ui="{ label: $style.fieldLabel }">
            <UTextarea v-model="form.description" aria-label="任务描述" placeholder="例如：每天同步订单数据，为经营分析提供最新资产" :rows="2" class="w-full" />
          </UFormField>
        </section>

        <!-- 第 2 步：选择流水线（已发布且已启用）+ 字段契约 + 成品集预览 -->
        <section v-else-if="step === 1" :class="[$style.shell, $style.wide]">
          <p v-if="pipelinesLoading" :class="$style.state" role="status">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />
            加载可用流水线...
          </p>
          <div v-else-if="pipelinesError" :class="$style.notice" data-tone="error">
            <UIcon name="i-lucide-circle-alert" :class="$style.noticeIcon" />
            <p>{{ pipelinesError }}</p>
            <UButton label="重新加载" color="error" variant="outline" size="xs" @click="reloadPage" />
          </div>
          <div v-else-if="!pipelines.length" :class="$style.notice">
            <UIcon name="i-lucide-database" :class="$style.noticeIcon" />
            <p>还没有「已发布且已启用」的流水线。</p>
            <p :class="$style.noticeHint">请先在编辑向导中发布流水线，再回到流水线列表打开启用开关。</p>
            <UButton label="去流水线" trailing-icon="i-lucide-arrow-right" color="success" variant="outline" size="xs" @click="goPipelines" />
          </div>
          <div v-else :class="$style.pipelineList" role="radiogroup" aria-label="选择流水线">
            <button
              v-for="pipeline in pipelines"
              :key="pipeline.id"
              type="button"
              role="radio"
              :aria-checked="form.pipeline_id === pipeline.id"
              :class="$style.pipelineCard"
              :data-active="form.pipeline_id === pipeline.id || undefined"
              @click="pickPipeline(pipeline)"
            >
              <span :class="$style.pipelineHead">
                <UIcon name="i-lucide-git-branch" :class="$style.pipelineIcon" />
                <span :class="$style.pipelineName">{{ pipeline.name }}</span>
                <span v-if="pipeline.version" :class="$style.pill">v{{ pipeline.version }}</span>
                <UIcon v-if="form.pipeline_id === pipeline.id" name="i-lucide-circle-check" :class="$style.checked" />
              </span>
              <span :class="$style.pipelineMeta">
                <span v-if="pipeline.domain" :class="$style.pill" data-outline>{{ pipeline.domain }}</span>
                <span v-if="pipelineCardMeta(pipeline).contract" :class="$style.pill" data-tone="success">
                  <UIcon name="i-lucide-key-round" />{{ pipelineCardMeta(pipeline).contract }}
                </span>
                <template v-if="pipelineCardMeta(pipeline).hasOutput">
                  <span :class="$style.metaItem"><UIcon name="i-lucide-database" />{{ pipelineCardMeta(pipeline).curated }}</span>
                  <span :class="$style.metaItem" data-tone="success">{{ pipelineCardMeta(pipeline).output }}</span>
                </template>
                <span v-else :class="$style.metaItem">{{ pipelineCardMeta(pipeline).output }}</span>
              </span>
            </button>
          </div>

          <p v-if="presetPipelineId && form.pipeline_id === presetPipelineId" :class="$style.preset">已自动选中刚发布的流水线</p>

          <div v-if="selectedPipeline && schema.length" :class="$style.schema">
            <div :class="$style.schemaHead">
              <span :class="$style.schemaTitle"><UIcon name="i-lucide-table-2" />完整字段契约</span>
              <span>{{ schema.length }} 列 · 发布版本只读</span>
            </div>
            <div :class="$style.schemaScroll">
              <table :class="$style.schemaTable">
                <thead>
                  <tr>
                    <th>中文名称</th>
                    <th>字段标识</th>
                    <th>数据类型</th>
                    <th>字段约束</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="column in schema" :key="column.name">
                    <td :class="$style.strong">{{ column.field_name || column.name }}</td>
                    <td :class="$style.code">{{ column.name }}</td>
                    <td>{{ column.type }}</td>
                    <td>
                      <span :class="$style.constraints">
                        <span v-if="column.is_primary_key" :class="$style.tag" data-tone="success"><UIcon name="i-lucide-key-round" />主键</span>
                        <span :class="$style.tag" :data-tone="column.nullable ? undefined : 'warning'">{{ column.nullable ? '可为空' : '非空' }}</span>
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div v-if="selectedPipeline && activeCurated" :class="$style.curated">
            <div :class="$style.curatedHead">
              <UIcon name="i-lucide-table-2" :class="$style.curatedIcon" />
              <span>预览成品数据集</span>
              <USelect
                v-if="curatedList.length > 1"
                :model-value="String(activeCurated.id)"
                :items="curatedItems"
                size="xs"
                aria-label="选择预览的成品数据集"
                :class="$style.curatedSelect"
                @update:model-value="(value: string) => { activeCuratedId = Number(value) }"
              />
              <span v-else :class="$style.strong">{{ activeCurated.name }}</span>
              <span :class="$style.curatedCount">共 {{ activeCurated.rowcount }} 行 · {{ activeCurated.columns.length }} 列</span>
            </div>
            <CuratedPreview
              :key="activeCurated.id"
              :dataset-id="activeCurated.id"
              :total-rows="activeCurated.rowcount"
              :contract-columns="contractColumns"
              :review-status="activeCurated.review_status"
            />
          </div>

          <p v-if="selectedPipeline && !activeCurated && contract" :class="$style.firstIngest">
            <UIcon name="i-lucide-database" />
            该流水线还没有产出过数据——创建任务后，首次执行将按上述字段契约完成首次入湖。
          </p>
        </section>

        <!-- 第 3 步：入库方式；主键只读继承流水线发布契约 -->
        <section v-else-if="step === 2" :class="$style.shell">
          <fieldset :class="$style.fieldset">
            <legend :class="$style.legend">入库方式<span :class="$style.required" aria-hidden="true">*</span></legend>
            <div :class="$style.cards" data-columns="2">
              <button
                v-for="mode in WRITE_MODES"
                :key="mode"
                type="button"
                :class="$style.modeCard"
                :data-active="form.write_mode === mode || undefined"
                :aria-pressed="form.write_mode === mode"
                :disabled="mode === 'upsert' && !contractPk"
                @click="pickWriteMode(mode)"
              >
                <span :class="$style.modeTitle">{{ WRITE_MODE_META[mode].label }}</span>
                <span :class="$style.modeDesc">{{ writeModeCardDesc(mode, mode === 'upsert' && !contractPk) }}</span>
              </button>
            </div>
          </fieldset>

          <div :class="$style.pkBox" :data-has-pk="Boolean(contractPk) || undefined">
            <p :class="$style.pkTitle">
              <UIcon name="i-lucide-key-round" :class="$style.pkTitleIcon" />
              流水线主键契约
              <span :class="$style.pill" data-tone="success">发布时封版 · 任务只读</span>
            </p>
            <div v-if="contractPk" :class="$style.pkChips">
              <span v-for="column in splitPrimaryKey(contractPk)" :key="column" :class="$style.pkChip">
                <UIcon name="i-lucide-key-round" />{{ column }}
              </span>
            </div>
            <p v-else :class="$style.pkWarning">当前流水线发布契约未声明主键，因此不能使用「主键合并」。如业务记录需要稳定身份，请返回流水线补齐主键后重新发布。</p>

            <p v-if="pkMismatch" :class="$style.callout" data-tone="error">检测到历史资产主键「{{ declaredPk }}」与流水线契约「{{ contractPk }}」不一致，已阻止创建任务，避免错误合并。</p>

            <UFormField
              v-if="form.write_mode === 'upsert' && contractPk"
              label="软删除列（可选）"
              help="产物中的逻辑删除标识列；命中的行会打上 __deleted__ 标记而非物理删除"
              :ui="{ label: $style.fieldLabel }"
            >
              <USelect
                v-if="contractColumns.length"
                :model-value="selectValue(form.soft_delete_column)"
                :items="softDeleteItems"
                class="w-full"
                @update:model-value="(value: string) => { form.soft_delete_column = fromSelect(value) }"
              />
              <UInput v-else v-model="form.soft_delete_column" placeholder="例如：is_deleted" :ui="{ base: $style.codeInput }" class="w-full" />
            </UFormField>

            <UFormField
              label="增量游标列（可选）"
              help="声明后每次运行只拉取游标之后的新数据（词法可比较列：ISO8601 时间戳/自增 ID）；平台在运行成功时自动推进水位"
              :ui="{ label: $style.fieldLabel }"
            >
              <USelect
                v-if="contractColumns.length"
                :model-value="selectValue(form.cursor_column)"
                :items="cursorItems"
                class="w-full"
                @update:model-value="(value: string) => { form.cursor_column = fromSelect(value) }"
              />
              <UInput v-else v-model="form.cursor_column" placeholder="例如：updated_at" :ui="{ base: $style.codeInput }" class="w-full" />
            </UFormField>
            <p v-if="form.cursor_column && form.write_mode === 'overwrite'" :class="$style.callout" data-tone="warning">
              注意：增量游标 + 全量覆盖意味着资产湖每次只保留当次拉取窗口的数据（滚动窗口语义）。如需累积历史，请改用「主键合并」或「去重追加」。
            </p>
            <p v-if="form.cursor_column" :class="$style.note">漏数时可在任务列表使用「全量回填」：当次运行忽略水位全量拉取，成功后水位推进到最新。</p>
          </div>

          <UCheckbox
            v-model="form.skip_empty"
            color="success"
            label="空输出保护"
            description="流水线本次输出 0 行时跳过入库，防止源端异常导致资产被清空（建议开启）"
          />
        </section>

        <!-- 第 4 步：调度 -->
        <section v-else-if="step === 3" :class="$style.shell">
          <fieldset :class="$style.fieldset">
            <legend :class="$style.legend">调度方式<span :class="$style.required" aria-hidden="true">*</span></legend>
            <div :class="$style.cards" data-columns="3">
              <button
                v-for="card in SCHEDULE_CARDS"
                :key="card.value"
                type="button"
                :class="$style.modeCard"
                :data-active="form.schedule_type === card.value || undefined"
                :aria-pressed="form.schedule_type === card.value"
                @click="pickSchedule(card.value)"
              >
                <span :class="$style.modeTitle">{{ card.title }}</span>
                <span :class="$style.modeDesc">{{ card.desc }}</span>
              </button>
            </div>
          </fieldset>

          <UFormField
            v-if="form.schedule_type === 'CRON'"
            label="Cron 表达式"
            required
            help="5 段格式：分 时 日 月 周。如 0 2 * * * 表示每天凌晨 2 点"
            :ui="{ label: $style.fieldLabel }"
          >
            <UInput v-model="form.cron_expression" placeholder="0 2 * * *" :ui="{ base: $style.codeInput }" class="w-full" />
          </UFormField>

          <UFormField v-if="form.schedule_type === 'INTERVAL'" label="间隔秒数" required help="最小 10 秒" :ui="{ label: $style.fieldLabel }">
            <UInput
              type="number"
              min="10"
              :model-value="form.interval_seconds"
              class="w-full"
              @update:model-value="(value: string | number) => { form.interval_seconds = parseIntervalInput(value) }"
            />
          </UFormField>

          <UCheckbox v-model="form.enabled" color="success" :label="isEdit ? '启用任务' : '创建后立即启用'" />
        </section>

        <!-- 第 5 步：确认配置 -->
        <section v-else :class="$style.shell">
          <dl :class="$style.summary">
            <div v-for="row in summaryRows(summaryContext)" :key="row.label" :class="$style.summaryRow">
              <dt>{{ row.label }}</dt>
              <dd :class="{ [$style.code]: row.mono }" :title="row.value || '-'">{{ row.value || '-' }}</dd>
            </div>
          </dl>

          <div :class="$style.effect">
            <p :class="$style.effectTitle"><UIcon name="i-lucide-sparkles" />预期效果</p>
            <p :class="$style.effectText">{{ buildEffectText(summaryContext) }}</p>
          </div>
        </section>
      </main>

      <footer :class="$style.footer">
        <UButton v-if="step === 0" label="取消" color="neutral" variant="ghost" @click="emit('close')" />
        <UButton v-else label="上一步" icon="i-lucide-chevron-left" color="neutral" variant="ghost" @click="prev" />

        <div :class="$style.footerActions">
          <UButton v-if="step > 0" label="取消" color="neutral" variant="ghost" @click="emit('close')" />
          <UButton v-if="step < LAST_FORM_STEP" label="下一步" trailing-icon="i-lucide-chevron-right" color="success" @click="next" />
          <UButton
            v-else
            :label="isEdit ? '保存修改' : '创建任务'"
            color="success"
            :loading="submitting"
            :disabled="submitting"
            @click="submit"
          />
        </div>
      </footer>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
