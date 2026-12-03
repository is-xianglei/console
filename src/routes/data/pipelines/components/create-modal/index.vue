<script setup lang="ts">
import { computed, ref } from 'vue'
import * as pipelinesApi from '@/http/data-integration/pipelines'
import type { Pipeline, StewardN8nStatus } from '@/interfaces/data-integration/model'
import { errorText } from '../../../structured/field-contract'
import {
  bootstrapPipelineId,
  defaultCreateEngine,
  isN8nReady,
  n8nUnavailableText,
  pythonCreatePayload,
  withBootstrapWorkflowId,
  type CreateEngine,
} from '../../pipeline-model'
import { usePipelineToast } from '../../use-pipeline-toast'

/**
 * 新建数据流水线：选创建方式（n8n / Python）+ 名称 + 描述。n8n 是否可选看 GET /steward/status；
 * 默认引擎只在打开时算一次。Python 走 POST /pipelines；n8n 走 POST /steward/pipelines/bootstrap 建骨架工作流，
 * 再 GET /pipelines/{pipelineId} 取平台流水线。成功后交给列表本地插入，不跳转。
 */
defineOptions({ name: 'PipelineCreateModal' })

const props = defineProps<{
  /** 列表页挂载时读到的 n8n 状态；还没读到时为 null。 */
  n8nStatus: StewardN8nStatus | null
}>()

const emit = defineEmits<{
  close: []
  created: [pipeline: Pipeline]
}>()

const toast = usePipelineToast()
const engine = ref<CreateEngine>(defaultCreateEngine(props.n8nStatus))
const name = ref('')
const description = ref('')
const saving = ref(false)

const n8nReady = computed(() => isN8nReady(props.n8nStatus))
const unavailableText = computed(() => n8nUnavailableText(props.n8nStatus))

const ENGINE_CARDS: ReadonlyArray<{ value: CreateEngine; title: string; text: string; icon: string }> = [
  { value: 'n8n', title: 'n8n 流水线', text: '后台自动在 n8n 创建骨架工作流并加入列表；点击流水线可到数据管家用 AI 完善编排', icon: 'i-lucide-sparkles' },
  { value: 'python', title: 'Python 脚本', text: '自行编写 Python 脚本取数（HTTP 请求等），输出行数据写入资产湖', icon: 'i-lucide-file-code-2' },
]

function pick(value: CreateEngine) {
  if (value === 'n8n' && !n8nReady.value) return
  engine.value = value
}

async function submit() {
  if (saving.value || !name.value.trim()) return
  if (engine.value === 'n8n' && !n8nReady.value) {
    toast.warning('n8n 当前不可用', '请联系管理员检查部署环境的 N8N_* 启动配置并重启平台。')
    return
  }
  saving.value = true
  try {
    if (engine.value === 'n8n') {
      const result = await pipelinesApi.bootstrapN8nPipeline({ name: name.value.trim(), description: description.value })
      const pipeline = await pipelinesApi.getPipeline(bootstrapPipelineId(result?.record))
      emit('created', withBootstrapWorkflowId(pipeline, result.record))
      return
    }
    const created = await pipelinesApi.createPipeline(pythonCreatePayload(name.value, description.value))
    emit('created', created)
  } catch (caught) {
    toast.error('流水线创建失败', errorText(caught, '请稍后重试。'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :open="true"
    title="新建数据流水线"
    :ui="{ content: $style.dialog, body: $style.body, footer: $style.footer }"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <form id="pipeline-create-form" :class="$style.form" @submit.prevent="submit">
        <fieldset :class="$style.fieldset">
          <legend :class="$style.legend">创建方式<span :class="$style.required">*</span></legend>
          <div :class="$style.cards" role="radiogroup" aria-label="创建方式">
            <button
              v-for="card in ENGINE_CARDS"
              :key="card.value"
              type="button"
              role="radio"
              :aria-checked="engine === card.value"
              :disabled="card.value === 'n8n' && !n8nReady"
              :class="$style.card"
              :data-active="engine === card.value || undefined"
              @click="pick(card.value)"
            >
              <span :class="$style.cardTitle">
                <UIcon :name="card.icon" :class="$style.cardIcon" />
                {{ card.title }}
              </span>
              <span :class="$style.cardText">{{ card.text }}</span>
            </button>
          </div>
        </fieldset>

        <UAlert v-if="unavailableText" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="unavailableText" />

        <UFormField label="流水线名称" required :ui="{ label: $style.fieldLabel }">
          <UInput v-model="name" placeholder="例：供应链数据清洗" autofocus class="w-full" />
        </UFormField>
        <UFormField label="流水线描述" :ui="{ label: $style.fieldLabel }">
          <UTextarea v-model="description" :rows="3" placeholder="流水线用途说明" class="w-full" />
        </UFormField>
      </form>
    </template>

    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="emit('close')" />
      <UButton
        type="submit"
        form="pipeline-create-form"
        :label="saving ? '创建中...' : '创建'"
        color="primary"
        :loading="saving"
        :disabled="saving || !name.trim()"
      />
    </template>
  </UModal>
</template>

<style module>
.dialog {
  width: min(92vw, 500px);
  max-width: none;
}

.body {
  padding: 16px 20px;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.legend {
  margin-bottom: 6px;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.required {
  margin-left: 2px;
  color: var(--status-error);
}

.fieldLabel {
  font-weight: 600;
}

.cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-fast), background var(--dur-fast);
}

.card:hover:not(:disabled) {
  border-color: var(--border-visible);
}

.card[data-active] {
  border-color: var(--ui-primary);
  background: color-mix(in srgb, var(--ui-primary) 8%, transparent);
  box-shadow: inset 0 0 0 1px var(--ui-primary);
}

.card:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.card:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.cardTitle {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
  font-size: var(--fs-base);
  font-weight: 600;
}

.cardIcon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--ui-primary);
}

.cardText {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  line-height: 1.6;
}

.footer {
  justify-content: flex-end;
  gap: var(--space-sm);
}

@media (max-width: 480px) {
  .cards { grid-template-columns: minmax(0, 1fr); }
}
</style>
