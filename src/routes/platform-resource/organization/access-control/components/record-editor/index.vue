<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { previewSubjects } from '@/http/access-control'
import type { AccessRecord, AccessRole } from '@/interfaces/access-control'
import { accessSections, actions, effects, environments, resources, scopes, selectItems } from '../../catalog'
import { requiredReviews } from '../../model'
import PermissionMatrix from '../permission-matrix/index.vue'
import styles from '../../panel.module.css'

defineOptions({ name: 'AccessRecordEditor' })

const props = defineProps<{ record: AccessRecord; roles: AccessRole[]; mode: 'create' | 'edit'; error: string }>()
const emit = defineEmits<{ close: []; save: [record: AccessRecord] }>()
const formId = useId()
const draft = ref(structuredClone(props.record))
const formTitle = computed(() => props.mode === 'edit' ? `编辑${draft.value.kind === 'requests' ? '申请' : accessSections[draft.value.kind].title}` : accessSections[draft.value.kind].action)
const submitLabel = computed(() => props.mode === 'edit' ? '保存更改' : draft.value.kind === 'requests' ? '提交申请' : draft.value.kind === 'permissions' ? '保存策略草稿' : '创建角色')
const roleItems = computed(() => props.roles.filter(role => role.status === 'enabled').map(role => ({ label: role.name, value: role.id })))
const policyRoleItems = computed(() => [{ label: '所有角色', value: '*' }, ...props.roles.map(role => ({ label: role.status === 'disabled' ? `${role.name}（已停用）` : role.name, value: role.id }))])
const environmentItems = selectItems(environments)
const policyEnvironmentItems = [{ value: 'any' as const, label: '所有环境' }, ...environmentItems]
const resourceItems = selectItems(resources)
const actionItems = selectItems(actions)
const scopeItems = selectItems(scopes)
const effectItems = selectItems(effects)
const subjectItems = previewSubjects.map(subject => ({ label: subject.name, value: subject.id as string, description: `${subject.kind} · ${subject.context}` }))
const requesterItems = subjectItems.filter(subject => previewSubjects.some(item => item.id === subject.value && item.kind === '人员'))
</script>

<template>
  <USlideover
    :open="true"
    :title="formTitle"
    :description="props.mode === 'edit' ? props.record.id : undefined"
    :ui="{ content: styles.drawer, header: styles.header, body: styles.body, footer: styles.footer }"
    @update:open="!$event && emit('close')"
  >
    <template #body>
      <form :id="formId" :class="styles.form" @submit.prevent="emit('save', draft)">
        <UAlert v-if="error" color="error" variant="soft" icon="i-lucide-circle-alert" :title="error" role="alert" />
        <UFormField :label="draft.kind === 'requests' ? '申请标题' : '名称'" required>
          <UInput v-model="draft.name" class="w-full" required maxlength="80" placeholder="输入名称" />
        </UFormField>

        <template v-if="draft.kind === 'roles'">
          <UFormField label="作用域" required>
            <USelect v-model="draft.scope" :items="scopeItems" class="w-full" />
          </UFormField>
          <section :class="styles.section" aria-label="权限矩阵">
            <h3 :class="styles.sectionTitle">权限矩阵</h3>
            <PermissionMatrix v-model:grants="draft.grants" editable />
          </section>
          <UFormField label="绑定人员或群组">
            <UCheckboxGroup v-model="draft.subjectIds" :items="subjectItems" :ui="{ fieldset: styles.subjectList }" aria-label="绑定人员或群组" />
          </UFormField>
        </template>

        <template v-else-if="draft.kind === 'permissions'">
          <div :class="styles.formGrid">
            <UFormField label="规则效果" required>
              <USelect v-model="draft.effect" :items="effectItems" class="w-full" />
            </UFormField>
            <UFormField label="适用角色" required>
              <USelect :model-value="draft.roleId || '*'" :items="policyRoleItems" class="w-full" @update:model-value="draft.roleId = $event === '*' ? '' : $event" />
            </UFormField>
            <UFormField label="资源类型" required>
              <USelect v-model="draft.resource" :items="resourceItems" class="w-full" />
            </UFormField>
            <UFormField label="适用环境" required>
              <USelect v-model="draft.environment" :items="policyEnvironmentItems" class="w-full" />
            </UFormField>
          </div>
          <UFormField label="适用操作" required>
            <UCheckboxGroup v-model="draft.actions" :items="actionItems" orientation="horizontal" aria-label="适用操作" />
          </UFormField>
          <p v-if="draft.status === 'enabled'" :class="styles.help">保存后，已启用策略的模拟结果将更新。</p>
        </template>

        <template v-else>
          <div :class="styles.formGrid">
            <UFormField label="申请人" required>
              <USelect v-model="draft.requesterId" :items="requesterItems" placeholder="选择申请人" class="w-full" />
            </UFormField>
            <UFormField label="申请角色" required>
              <USelect v-model="draft.roleId" :items="roleItems" placeholder="选择角色" class="w-full" />
            </UFormField>
            <UFormField label="资源类型" required>
              <USelect v-model="draft.resource" :items="resourceItems" class="w-full" />
            </UFormField>
            <UFormField label="资源名称" required>
              <UInput v-model="draft.target" required maxlength="100" class="w-full" placeholder="例如 质量工作区" />
            </UFormField>
            <UFormField label="申请操作" required>
              <USelect v-model="draft.action" :items="actionItems" class="w-full" />
            </UFormField>
            <UFormField label="环境" required>
              <USelect v-model="draft.environment" :items="environmentItems" class="w-full" />
            </UFormField>
            <UFormField label="有效期（小时）" hint="1–720 小时" required>
              <UInputNumber v-model="draft.durationHours" :min="1" :max="720" :step="1" required class="w-full" />
            </UFormField>
          </div>
          <p v-if="requiredReviews(draft) === 2" :class="styles.help">生产环境的非读取操作需要初审和复审。</p>
        </template>

        <UFormField :label="draft.kind === 'requests' ? '申请理由' : '说明'" :required="draft.kind === 'requests'">
          <UTextarea v-model="draft.description" :required="draft.kind === 'requests'" :rows="3" maxlength="500" class="w-full" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" @click="emit('close')" />
      <UButton :label="submitLabel" type="submit" :form="formId" />
    </template>
  </USlideover>
</template>
