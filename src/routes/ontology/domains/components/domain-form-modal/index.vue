<script setup lang="ts">
import { computed, nextTick, ref, useCssModule, useId, watch } from 'vue'
import type { FormError } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables'
import { ResourceFormModal } from '@/components'
import { ApiError } from '@/http'
import * as ontologyApi from '@/http/ontology/ontologies'
import type { OntologyDomain } from '@/interfaces/ontology/model'
import { DOMAIN_DESCRIPTION_MAX, DOMAIN_NAME_MAX, domainNameIssue, errorText, successNotice } from '../../helpers'

/** 领域新增 / 编辑弹窗：domain 为 null 时新增。保存成功后关闭并 emit saved，由列表重新拉取。 */
defineOptions({ name: 'OntologyDomainFormModal' })

const props = defineProps<{
  open: boolean
  domain: OntologyDomain | null
}>()
const emit = defineEmits<{
  'update:open': [open: boolean]
  saved: [domain: OntologyDomain]
}>()

interface DomainDraft {
  name: string
  description: string
}

const styles = useCssModule()
const toast = useToast()
const formId = `ontology-domain-form-${useId()}`
const draft = ref<DomainDraft>({ name: '', description: '' })
const saving = ref(false)
const nameConflict = ref('')
const nameInput = ref<{ inputRef?: HTMLInputElement | null } | null>(null)

const editing = computed(() => props.domain !== null)

watch(() => props.open, (open) => {
  if (!open) return
  draft.value = { name: props.domain?.name ?? '', description: props.domain?.description ?? '' }
  nameConflict.value = ''
}, { immediate: true })

// 重名提示针对的是提交时的名称，改名后就不再成立
watch(() => draft.value.name, () => { nameConflict.value = '' })

function validate(state: Partial<DomainDraft>): FormError[] {
  const issue = domainNameIssue(state.name ?? '')
  return issue ? [{ name: 'name', message: issue }] : []
}

/** 行内报错时把焦点拉回名称框。 */
function focusName() {
  void nextTick(() => nameInput.value?.inputRef?.focus())
}

async function submit() {
  if (saving.value) return
  const target = props.domain
  const payload = { name: draft.value.name.trim(), description: draft.value.description.trim() }
  saving.value = true
  nameConflict.value = ''
  try {
    const saved = target ? await ontologyApi.updateDomain(target.id, payload) : await ontologyApi.createDomain(payload)
    toast.add({ ...successNotice(target ? 'update' : 'create', payload.name), color: 'success', icon: 'i-lucide-check' })
    emit('update:open', false)
    emit('saved', saved)
  } catch (error) {
    if (error instanceof ApiError && error.code === 'domain_name_conflict') {
      nameConflict.value = '该名称已存在'
      focusName()
    } else {
      toast.add({
        title: '操作失败',
        description: errorText(error, target ? '更新失败' : '创建失败'),
        color: 'error',
        icon: 'i-lucide-circle-alert',
      })
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ResourceFormModal
    :open="props.open"
    :title="editing ? '编辑领域' : '新增领域'"
    :form-id="formId"
    submit-label="保存"
    :saving="saving"
    @update:open="(open) => emit('update:open', open)"
  >
    <UForm :id="formId" :state="draft" :validate="validate" :class="styles.form" @submit="submit" @error="focusName">
      <UFormField label="名称" name="name" required :error="nameConflict || undefined">
        <UInput
          ref="nameInput"
          v-model="draft.name"
          :class="styles.field"
          :maxlength="DOMAIN_NAME_MAX"
          autofocus
          autocomplete="off"
          placeholder="输入领域名称"
        />
      </UFormField>
      <UFormField label="描述" name="description">
        <UTextarea
          v-model="draft.description"
          :class="styles.field"
          :maxlength="DOMAIN_DESCRIPTION_MAX"
          :rows="3"
          placeholder="输入领域描述（可选）"
        />
      </UFormField>
    </UForm>
  </ResourceFormModal>
</template>

<style module src="./index.module.css"></style>
