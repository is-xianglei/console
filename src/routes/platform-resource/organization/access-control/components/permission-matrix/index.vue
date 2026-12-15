<script setup lang="ts">
import type { AccessAction, Grant, ResourceKind } from '@/interfaces/access-control'
import { actions, resources, selectItems } from '../../catalog'

defineOptions({ name: 'AccessPermissionMatrix' })

const props = defineProps<{ grants: Grant[]; editable?: boolean }>()
const emit = defineEmits<{ 'update:grants': [grants: Grant[]] }>()
const resourceItems = selectItems(resources)
const actionItems = selectItems(actions)

function toggle(resource: ResourceKind, action: AccessAction, enabled: boolean) {
  const grant: Grant = `${resource}:${action}`
  const next = new Set(props.grants)
  if (enabled) next.add(grant)
  else next.delete(grant)
  emit('update:grants', [...next])
}
</script>

<template>
  <div :class="$style.wrap">
    <table :class="$style.matrix" aria-label="权限矩阵">
      <thead>
        <tr>
          <th scope="col">资源</th>
          <th v-for="action in actionItems" :key="action.value" scope="col">{{ action.label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="resource in resourceItems" :key="resource.value">
          <th scope="row">{{ resource.label }}</th>
          <td v-for="action in actionItems" :key="action.value">
            <UCheckbox
              v-if="editable"
              :model-value="grants.includes(`${resource.value}:${action.value}`)"
              :aria-label="`${resource.label} · ${action.label}`"
              :ui="{ root: 'inline-flex' }"
              @update:model-value="toggle(resource.value, action.value, $event === true)"
            />
            <template v-else>
              <UIcon v-if="grants.includes(`${resource.value}:${action.value}`)" name="i-lucide-check" :class="$style.granted" role="img" aria-label="已授权" />
              <span v-else :class="$style.empty" aria-label="未授权">—</span>
            </template>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style module src="./index.module.css"></style>
