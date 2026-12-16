<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { RESOURCE_PAGES, getDefaultResource } from '@/constants/platform-catalog'
import type { PlatformModuleKey } from '@/interfaces/platform/model'
import AgentResource from './agents/list/index.vue'
import BuildResourceManager from './components/build-resource-manager/index.vue'
import McpResource from './mcp/list/index.vue'
import { isAccessSection } from './organization/access-control/catalog'
import DepartmentResourceList from './organization/departments/list/index.vue'
import GroupResourceList from './organization/groups/list/index.vue'
import PeopleResourceList from './organization/people/list/index.vue'
import TeamResource from './teams/list/index.vue'
import WorkflowResource from './workflows/list/index.vue'

defineOptions({ name: 'PlatformResourcePage' })

const AccessControlPage = defineAsyncComponent(() => import('./organization/access-control/Page.vue'))
const route = useRoute()
const router = useRouter()
const moduleKey = computed<PlatformModuleKey>(() => route.params.module === 'organization' ? 'organization' : 'build')
const resource = computed(() => String(route.params.resource ?? ''))
const accessSection = computed(() => moduleKey.value === 'organization' && isAccessSection(resource.value) ? resource.value : null)
const page = computed(() => {
  const matched = RESOURCE_PAGES[resource.value]
  return matched?.module === moduleKey.value ? matched : RESOURCE_PAGES[getDefaultResource(moduleKey.value)]!
})

watch([moduleKey, resource], () => {
  if (accessSection.value || RESOURCE_PAGES[resource.value]?.module === moduleKey.value) return
  void router.replace(`/platform/${moduleKey.value}/${getDefaultResource(moduleKey.value)}`)
}, { immediate: true })
</script>

<template>
  <AccessControlPage v-if="accessSection" :key="accessSection" :section="accessSection" />
  <AgentResource v-else-if="moduleKey === 'build' && page.key === 'agents'" />
  <WorkflowResource v-else-if="moduleKey === 'build' && page.key === 'workflows'" />
  <TeamResource v-else-if="moduleKey === 'build' && page.key === 'teams'" />
  <McpResource v-else-if="moduleKey === 'build' && page.key === 'mcp'" />
  <BuildResourceManager v-else-if="moduleKey === 'build'" :page="page" />
  <GroupResourceList v-else-if="page.key === 'groups'" />
  <PeopleResourceList v-else-if="page.key === 'people'" />
  <DepartmentResourceList v-else />
</template>

<style module src="./index.module.css"></style>
