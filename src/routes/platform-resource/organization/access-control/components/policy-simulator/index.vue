<script setup lang="ts">
import { computed, reactive, shallowRef, useId, watch } from 'vue'
import type { AccessData, AccessPolicy, SimulationInput } from '@/interfaces/access-control'
import { actions, effects, environments, resources, selectItems } from '../../catalog'
import { simulateAccess } from '../../model'
import styles from '../../panel.module.css'

defineOptions({ name: 'AccessPolicySimulator' })

const props = defineProps<{ data: AccessData; preset?: AccessPolicy }>()
const emit = defineEmits<{ close: [] }>()
const formId = useId()
const roleItems = computed(() => props.data.roles.filter(role => role.status === 'enabled').map(role => ({ label: role.name, value: role.id })))
const input = reactive<SimulationInput>({
  roleId: roleItems.value.find(item => item.value === props.preset?.roleId)?.value ?? roleItems.value[0]?.value ?? '',
  resource: props.preset?.resource ?? 'apps',
  action: props.preset?.actions[0] ?? 'read',
  environment: props.preset && props.preset.environment !== 'any' ? props.preset.environment : 'development',
})
const result = shallowRef<ReturnType<typeof simulateAccess>>()
const resourceItems = selectItems(resources)
const actionItems = selectItems(actions)
const environmentItems = selectItems(environments)
watch([input, () => props.data], () => { result.value = undefined })

function run() {
  if (input.roleId) result.value = simulateAccess(props.data, input)
}
</script>

<template>
  <USlideover
    :open="true"
    title="权限决策模拟器"
    description="根据已启用的角色权限和策略计算决策。"
    :ui="{ content: styles.drawer, header: styles.header, body: styles.body, footer: styles.footer }"
    @update:open="!$event && emit('close')"
  >
    <template #body>
      <form :id="formId" :class="styles.formGrid" @submit.prevent="run">
        <UFormField label="角色" required>
          <USelect v-model="input.roleId" :items="roleItems" class="w-full" placeholder="选择角色" />
        </UFormField>
        <UFormField label="资源" required>
          <USelect v-model="input.resource" :items="resourceItems" class="w-full" />
        </UFormField>
        <UFormField label="操作" required>
          <USelect v-model="input.action" :items="actionItems" class="w-full" />
        </UFormField>
        <UFormField label="环境" required>
          <USelect v-model="input.environment" :items="environmentItems" class="w-full" />
        </UFormField>
      </form>
      <div v-if="result" :class="styles.section" aria-live="polite">
        <UAlert
          :title="result.allowed ? '允许访问' : '拒绝访问'"
          :color="result.allowed ? 'success' : 'error'"
          :icon="result.allowed ? 'i-lucide-circle-check' : 'i-lucide-shield-x'"
          :description="result.reason"
          variant="soft"
        />
        <template v-if="result.matched.length">
          <h3 :class="styles.sectionTitle">命中的策略</h3>
          <ul :class="styles.timeline">
            <li v-for="policy in result.matched" :key="policy.id">
              <div :class="styles.eventTitle"><strong>{{ policy.name }}</strong><UBadge :color="policy.effect === 'deny' ? 'error' : 'success'" variant="subtle">{{ effects[policy.effect] }}</UBadge></div>
            </li>
          </ul>
        </template>
      </div>
    </template>
    <template #footer>
      <UButton label="关闭" color="neutral" variant="outline" @click="emit('close')" />
      <UButton label="运行模拟" icon="i-lucide-play" type="submit" :form="formId" :disabled="!input.roleId" />
    </template>
  </USlideover>
</template>
