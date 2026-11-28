<script setup lang="ts">
import { computed, ref, useCssModule, useId, watch } from 'vue'
import type { FormError } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables'
import { ResourceFormModal } from '@/components'
import { ApiError } from '@/http'
import * as ontologyApi from '@/http/ontology/ontologies'
import { useSnapshotDirty } from '@/hooks/useFormHelpers'
import type { OntologyDomain, OntologyListItem } from '@/interfaces/ontology/model'
import {
  DEFAULT_ONTOLOGY_ICON,
  ONTOLOGY_DESCRIPTION_MAX,
  ONTOLOGY_ICON_OPTIONS,
  ONTOLOGY_NAME_MAX,
  errorText,
  ontologyIcon,
  type OntologyIconOption,
} from '../../helpers'

/** 本体新建 / 编辑弹窗：ontology 为 null 时新建。保存成功后关闭并 emit saved，由列表原地刷新。 */
defineOptions({ name: 'OntologyFormModal' })

const props = defineProps<{
  open: boolean
  ontology: OntologyListItem | null
  domains: OntologyDomain[]
  /** 新建时预选的领域：列表正按某个领域筛选时沿用它。 */
  defaultDomain?: string
}>()
const emit = defineEmits<{
  'update:open': [open: boolean]
  saved: [ontology: OntologyListItem]
}>()

interface OntologyDraft {
  name: string
  domain: string
  description: string
  icon: string
}

const styles = useCssModule()
const toast = useToast()
const formId = `ontology-form-${useId()}`
const draft = ref<OntologyDraft>({ name: '', domain: '', description: '', icon: DEFAULT_ONTOLOGY_ICON })
const saving = ref(false)
const nameConflict = ref('')
const submitError = ref('')
const { dirty, reset: resetDirty } = useSnapshotDirty(() => draft.value)

const editing = computed(() => props.ontology !== null)

const domainItems = computed(() => {
  const names = props.domains.map((domain) => domain.name)
  // 领域可能已从领域列表删除，编辑旧本体时仍要能显示并保留原值
  const current = props.ontology?.domain
  if (current && !names.includes(current)) names.unshift(current)
  return names.map((name) => ({ value: name, label: name }))
})

const iconItems = computed<OntologyIconOption[]>(() => {
  const current = props.ontology ? ontologyIcon(props.ontology.icon) : ''
  if (!current || ONTOLOGY_ICON_OPTIONS.some((option) => option.value === current)) return ONTOLOGY_ICON_OPTIONS
  // 导入的本体可能带候选之外的图标，放在最前面保持选中
  return [{ value: current, label: '当前图标' }, ...ONTOLOGY_ICON_OPTIONS]
})

function initialDraft(): OntologyDraft {
  const item = props.ontology
  if (item) {
    return { name: item.name, domain: item.domain, description: item.description ?? '', icon: ontologyIcon(item.icon) }
  }
  const names = props.domains.map((domain) => domain.name)
  const domain = props.defaultDomain && names.includes(props.defaultDomain) ? props.defaultDomain : (names[0] ?? '')
  return { name: '', domain, description: '', icon: DEFAULT_ONTOLOGY_ICON }
}

watch(() => props.open, (open) => {
  if (!open) return
  draft.value = initialDraft()
  nameConflict.value = ''
  submitError.value = ''
  resetDirty()
}, { immediate: true })

// 冲突提示针对的是提交时的名称，改名后就不再成立
watch(() => draft.value.name, () => { nameConflict.value = '' })

function validate(state: Partial<OntologyDraft>): FormError[] {
  const errors: FormError[] = []
  if (!state.name?.trim()) errors.push({ name: 'name', message: '请输入本体名称' })
  if (!state.domain) errors.push({ name: 'domain', message: '请选择领域' })
  return errors
}

async function submit() {
  if (saving.value) return
  saving.value = true
  nameConflict.value = ''
  submitError.value = ''
  const payload = {
    name: draft.value.name.trim(),
    domain: draft.value.domain,
    description: draft.value.description.trim(),
    icon: draft.value.icon,
  }
  try {
    const target = props.ontology
    const saved = target ? await ontologyApi.update(target.id, payload) : await ontologyApi.create(payload)
    resetDirty()
    toast.add({ title: target ? '已保存修改' : '本体已创建', color: 'success', icon: 'i-lucide-check' })
    emit('update:open', false)
    emit('saved', saved)
  } catch (error) {
    if (error instanceof ApiError && error.code === 'ontology_name_conflict') nameConflict.value = error.message
    else submitError.value = errorText(error, editing.value ? '保存失败，请稍后重试' : '创建失败，请稍后重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ResourceFormModal
    :open="props.open"
    :title="editing ? '编辑本体' : '新建本体'"
    :form-id="formId"
    :submit-label="editing ? '保存修改' : '创建本体'"
    :dirty="dirty"
    :saving="saving"
    @update:open="(open) => emit('update:open', open)"
  >
    <UAlert v-if="submitError" class="mb-4" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="submitError" role="alert" />
    <UForm :id="formId" :state="draft" :validate="validate" :class="styles.form" @submit="submit">
      <div :class="styles.grid">
        <UFormField label="名称" name="name" required :error="nameConflict || undefined">
          <UInput v-model="draft.name" :class="styles.field" :maxlength="ONTOLOGY_NAME_MAX" autofocus autocomplete="off" placeholder="例如：设备运维本体" />
        </UFormField>
        <UFormField label="领域" name="domain" required>
          <USelect
            v-model="draft.domain"
            :class="styles.field"
            :items="domainItems"
            :disabled="!domainItems.length"
            :placeholder="domainItems.length ? '选择领域' : '暂无可用领域'"
          />
        </UFormField>
      </div>
      <UFormField label="描述" name="description">
        <template #hint><span :class="['mono', styles.counter]">{{ draft.description.length }}/{{ ONTOLOGY_DESCRIPTION_MAX }}</span></template>
        <UTextarea
          v-model="draft.description"
          :class="styles.field"
          :maxlength="ONTOLOGY_DESCRIPTION_MAX"
          :rows="3"
          autoresize
          :maxrows="6"
          placeholder="本体覆盖的业务范围和用途"
        />
      </UFormField>
      <UFormField label="图标" name="icon">
        <URadioGroup
          v-model="draft.icon"
          :items="iconItems"
          variant="card"
          indicator="hidden"
          orientation="horizontal"
          aria-label="图标"
          :ui="{ fieldset: styles.iconGrid, item: styles.iconItem, wrapper: styles.iconWrapper, label: styles.iconLabel }"
        >
          <template #label="{ item }">
            <UTooltip :text="item.label">
              <span :class="styles.iconGlyph"><UIcon :name="String(item.value)" /></span>
            </UTooltip>
            <span class="sr-only">{{ item.label }}</span>
          </template>
        </URadioGroup>
      </UFormField>
    </UForm>
  </ResourceFormModal>
</template>

<style module src="./index.module.css"></style>
