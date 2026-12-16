<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { createApplication } from '@/http/applications'
import { list, listDomains } from '@/http/ontology/ontologies'
import type { OntologyListItem, VersionNode } from '@/interfaces/ontology/model'
import { getVersionTree } from '@/http/ontology/versions'
import { useWorkbenchAppsStore } from '@/stores/workbench-apps'
import type { CustomWorkbenchApp } from '@/interfaces/app/model'
import SidebarDialog from '../sidebar-dialog/index.vue'

defineOptions({ name: 'CreateWorkbenchAppDialog' })
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ created: [app: CustomWorkbenchApp] }>()
const apps = useWorkbenchAppsStore()
const formId = useId()
const releaseSelectId = useId()
const name = ref('')
const description = ref('')
const search = ref('')
const domain = ref('')
const page = ref(1)
const items = ref<OntologyListItem[]>([])
const total = ref(0)
const domains = ref<string[]>([])
const selected = ref<OntologyListItem | null>(null)
const releases = ref<VersionNode[]>([])
const releaseId = ref<number>()
const versionsLoading = ref(false)
const versionsError = ref(false)
const versionsRetry = ref(0)
watch([selected, versionsRetry], ([item], _, onCleanup) => {
  releases.value = []
  releaseId.value = undefined
  versionsError.value = false
  versionsLoading.value = Boolean(item)
  if (!item) return
  let current = true
  onCleanup(() => { current = false })
  void getVersionTree(item.id).then((result) => {
    if (!current) return
    releases.value = result.versions.filter((version) => version.node_kind === 'release')
    releaseId.value = releases.value.find((version) => version.id === result.current_release_id)?.id ?? releases.value[0]?.id
  }).catch(() => {
    if (current) versionsError.value = true
  }).finally(() => {
    if (current) versionsLoading.value = false
  })
}, { flush: 'sync' })
const loading = ref(false)
const loadError = ref(false)
const saveError = ref('')
const retryCount = ref(0)
const pageSize = 5
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const domainOptions = computed(() => [
  { label: '全部领域', value: '' },
  ...domains.value.map((name) => ({ label: name, value: name })),
])

watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  name.value = ''
  description.value = ''
  search.value = ''
  domain.value = ''
  page.value = 1
  total.value = 0
  domains.value = []
  selected.value = null
  saveError.value = ''
  let current = true
  onCleanup(() => { current = false })
  void listDomains().then((result) => {
    if (current) domains.value = result.map((item) => item.name)
  }).catch(() => {})
}, { flush: 'sync' })

watch([open, search, domain, page, retryCount], ([visible, keyword, selectedDomain, pageNumber], previous, onCleanup) => {
  if (!visible) return
  loading.value = true
  loadError.value = false
  items.value = []
  let current = true
  const searchChanged = previous[0] && keyword !== previous[1]
  const timeout = setTimeout(async () => {
    try {
      const result = await list({ name: keyword, domain: selectedDomain || undefined, page: pageNumber, page_size: pageSize })
      if (!current) return
      total.value = result.total
      if (pageNumber > lastPage.value) page.value = lastPage.value
      else items.value = result.items
    } catch {
      if (current) loadError.value = true
    } finally {
      if (current) loading.value = false
    }
  }, searchChanged ? 240 : 0)
  onCleanup(() => {
    current = false
    clearTimeout(timeout)
  })
})

function available(item: OntologyListItem): boolean {
  return item.status !== 'archived' && item.current_release_id != null && Boolean(item.current_release_version)
}

function choose(item: OntologyListItem) {
  if (!available(item)) return
  selected.value = item
  saveError.value = ''
}

async function save() {
  const item = selected.value
  const appName = name.value.trim()
  const release = releases.value.find((version) => version.id === releaseId.value)
  if (!appName || !item || !available(item) || !release) return
  loading.value = true
  saveError.value = ''
  try {
    const created = await createApplication({
      name: appName,
      description: description.value.trim(),
      ontology_release_id: release.id,
    })
    const app = apps.registerRemoteApp(created, {
      id: release.id,
      version: release.id === item.current_release_id
        ? item.current_release_version ?? release.version_number
        : release.version_number,
    })
    open.value = false
    emit('created', app)
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : '创建应用失败，请稍后重试。'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <SidebarDialog v-model:open="open" title="创建应用" description="应用会在服务端创建，并进入应用构建队列。">
    <form :id="formId" :class="$style.form" @submit.prevent="save">
      <UFormField name="name" label="应用名称" required>
        <UInput v-model="name" autofocus required :maxlength="80" placeholder="输入应用名称" class="w-full" />
      </UFormField>
      <UFormField name="description" label="应用描述">
        <UTextarea v-model="description" :rows="2" :maxlength="500" placeholder="描述这个应用要解决的问题（可选）" class="w-full" />
      </UFormField>
      <fieldset :class="$style.ontology">
        <legend>绑定本体 <span :class="$style.required">*</span></legend>
        <div :class="$style.filters">
          <UInput
            :model-value="search"
            icon="i-lucide-search"
            aria-label="按本体名称搜索"
            placeholder="搜索本体名称"
            :class="$style.search"
            @update:model-value="(value) => { search = String(value ?? ''); page = 1 }"
          />
          <select v-model="domain" aria-label="按领域筛选" :class="$style.domain" @change="page = 1">
            <option v-for="option in domainOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>
        <div v-if="selected" :class="$style.selection" role="status">
          <UIcon name="i-lucide-check" />
          <span>已选 {{ selected.name }}</span>
          <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="xs" square aria-label="清除已选本体" @click="selected = null" />
        </div>
        <div v-if="selected" :class="$style.releaseField">
          <label :for="releaseSelectId">本体发布版本 <span :class="$style.required">*</span></label>
          <p v-if="versionsLoading" role="status">正在加载版本…</p>
          <p v-else-if="versionsError" role="status">本体版本加载失败 <UButton type="button" color="neutral" variant="link" label="重试" size="xs" @click="versionsRetry++" /></p>
          <select v-else :id="releaseSelectId" v-model="releaseId" :class="$style.release" required>
            <option v-if="!releases.length" disabled :value="undefined">暂无可选发布版本</option>
            <option v-for="release in releases" :key="release.id" :value="release.id">{{ release.version_number }}</option>
          </select>
        </div>
        <div :class="$style.results" :aria-busy="loading">
          <p v-if="loading" :class="$style.empty" role="status">正在加载本体…</p>
          <div v-else-if="loadError" :class="$style.empty" role="status">
            本体加载失败 <UButton color="neutral" variant="link" label="重试" size="xs" @click="retryCount++" />
          </div>
          <p v-else-if="!items.length" :class="$style.empty" role="status">没有找到本体</p>
          <ul v-else :class="$style.list">
            <li v-for="item in items" :key="item.id">
              <button
                type="button"
                :class="[$style.option, { [$style.selected]: selected?.id === item.id }]"
                :disabled="!available(item)"
                :aria-pressed="selected?.id === item.id"
                @click="choose(item)"
              >
                <UIcon name="i-lucide-network" :class="$style.optionIcon" />
                <span :class="$style.copy">
                  <strong>{{ item.name }}</strong>
                  <small :title="item.description">{{ [item.domain, item.description].filter(Boolean).join(' · ') }}</small>
                </span>
                <span :class="$style.version">{{ item.status === 'archived' ? '已归档' : item.current_release_version || '暂无发布版本' }}</span>
              </button>
            </li>
          </ul>
        </div>
        <div v-if="lastPage > 1 && !loadError" :class="$style.pagination">
          <span>共 {{ total }} 个本体</span>
          <UButton icon="i-lucide-chevron-left" aria-label="上一页" size="xs" color="neutral" variant="ghost" square :disabled="loading || page <= 1" @click="page--" />
          <span>{{ page }} / {{ lastPage }}</span>
          <UButton icon="i-lucide-chevron-right" aria-label="下一页" size="xs" color="neutral" variant="ghost" square :disabled="loading || page >= lastPage" @click="page++" />
        </div>
      </fieldset>
      <p v-if="saveError" :class="$style.error" role="alert">{{ saveError }}</p>
    </form>
    <template #actions>
      <UButton label="取消" color="neutral" variant="outline" @click="open = false" />
      <UButton label="创建应用" type="submit" :form="formId" :loading="loading" :disabled="loading || !name.trim() || !selected || releaseId == null" />
    </template>
  </SidebarDialog>
</template>

<style module src="./index.module.css"></style>
