<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { useRoute, useRouter } from 'vue-router'
import { DEFAULT_GOVERNANCE_RESOURCE, GOVERNANCE_PAGES, isGovernanceResource } from '@/constants/governance'
import { filterOptions, filterRecords, metricsFor, pages, recordColumns, recordStatus } from './catalog'
import PolicySimulator from './components/policy-simulator/index.vue'
import RecordDetail from './components/record-detail/index.vue'
import RecordEditor from './components/record-editor/index.vue'
import RecordTable from './components/record-table/index.vue'
import { makeCsv } from '@/utils/csv'
import { formatNumber, riskActions, type RiskAction } from './model'
import { useGovernanceData } from './use-governance-data'
import type { EditableRecord, EvaluationRun, GovernanceRecord, Policy, TraceView } from './types'
import styles from './index.module.css'
import detailStyles from './detail.module.css'

defineOptions({ name: 'GovernancePage' })

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { data, storageKey, error, reload, save, togglePolicy, respondToRisk, recordRun, saveTraceView } = useGovernanceData()
const resource = computed(() => isGovernanceResource(route.params.resource) ? route.params.resource : DEFAULT_GOVERNANCE_RESOURCE)
const nav = computed(() => GOVERNANCE_PAGES[resource.value])
const page = computed(() => pages[resource.value])
const list = ref<HTMLElement | null>(null)
const title = ref<HTMLElement | null>(null)
const scrollArea = ref<HTMLElement | null>(null)
const search = ref('')
const filter = ref('all')
const selected = shallowRef(new Set<string>())
const editor = shallowRef<{ resource: EditableRecord['kind']; initial: EditableRecord | null; duplicate: boolean } | null>(null)
const simulator = shallowRef<{ policy: Policy | null } | null>(null)
const policyChange = shallowRef<Policy | null>(null)
const savedViewForm = ref(false)
const viewName = ref('')
const feedback = ref('')
let detailTrigger: HTMLElement | null = null

const metrics = computed(() => metricsFor(data.value, resource.value))
const filters = computed(() => filterOptions(resource.value))
const records = computed(() => data.value[resource.value])
const visibleRecords = computed(() => filterRecords(records.value, search.value, filter.value))
const selectionCount = computed(() => visibleRecords.value.filter((record) => selected.value.has(record.id)).length)
const hasFilters = computed(() => !!search.value.trim() || filter.value !== 'all')
const recordId = computed(() => typeof route.query.record === 'string' ? route.query.record : '')
const activeRecord = computed(() => records.value.find((record) => record.id === recordId.value) ?? null)
const detailVisible = computed(() => activeRecord.value && !editor.value && !simulator.value && !policyChange.value)
const policyChangeLabel = computed(() => {
  if (policyChange.value?.status === 'active') return '停用策略'
  return policyChange.value?.status === 'paused' ? '恢复策略' : '启用策略'
})
const viewMenu = computed(() => data.value.traceViews.map((item) => ({
  label: item.name,
  icon: 'i-lucide-bookmark',
  onSelect: () => applyView(item),
})))

watch([search, filter], () => { selected.value = new Set() })
watch(resource, () => {
  resetView()
  detailTrigger = null
  scrollArea.value?.scrollTo(0, 0)
})
watch(storageKey, () => {
  resetView()
  detailTrigger = null
  if (recordId.value) void closeRecord(false)
})

function resetView() {
  clearFilters()
  selected.value = new Set()
  editor.value = null
  simulator.value = null
  policyChange.value = null
  savedViewForm.value = false
  feedback.value = ''
}

function clearFilters() {
  search.value = ''
  filter.value = 'all'
}

function applyMetric(value: string) {
  search.value = ''
  filter.value = filter.value === value ? 'all' : value
  if (scrollArea.value && list.value && list.value.getBoundingClientRect().top > scrollArea.value.getBoundingClientRect().bottom - 70) {
    list.value.scrollIntoView({ block: 'start' })
  }
}

function selectRecord(id: string, checked: boolean) {
  const next = new Set(selected.value)
  if (checked) next.add(id)
  else next.delete(id)
  selected.value = next
}

function selectAll(checked: boolean) {
  selected.value = new Set(checked ? visibleRecords.value.map((record) => record.id) : [])
}

function openRecord(id: string) {
  if (document.activeElement instanceof HTMLElement) detailTrigger = document.activeElement
  feedback.value = ''
  void router.push({ query: { ...route.query, record: id }, hash: route.hash })
}

async function closeRecord(restoreFocus = true) {
  const trigger = detailTrigger
  detailTrigger = null
  const query = { ...route.query }
  delete query.record
  await router.replace({ query, hash: route.hash })
  if (restoreFocus) {
    await nextTick()
    if (trigger?.isConnected && list.value?.contains(trigger)) trigger.focus({ preventScroll: true })
    else title.value?.focus({ preventScroll: true })
  }
}

function notify(title: string) {
  toast.add({ title, color: 'success', icon: 'i-lucide-circle-check' })
}

function refresh() {
  feedback.value = ''
  if (reload()) notify('已重新读取本地记录')
}

function exportRecords(checked = false) {
  const rows = checked ? visibleRecords.value.filter((record) => selected.value.has(record.id)) : visibleRecords.value
  if (!rows.length) return
  const content = makeCsv(['ID', '名称', ...page.value.columns, page.value.statusLabel, '说明'], rows.map((record) => [record.id, record.name, ...recordColumns(record), recordStatus(record).label, record.description]))
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `governance-${resource.value}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
  notify(`已导出 ${rows.length} 条记录`)
}

function openPrimary() {
  feedback.value = ''
  switch (resource.value) {
    case 'audits':
      exportRecords()
      break
    case 'traces':
      viewName.value = ''
      savedViewForm.value = true
      break
    default:
      editor.value = { resource: resource.value, initial: null, duplicate: false }
  }
}

function editRecord(record: EditableRecord) {
  feedback.value = ''
  editor.value = { resource: record.kind, initial: record, duplicate: false }
}

function duplicateRecord(record: GovernanceRecord) {
  if (record.kind === 'policies') {
    feedback.value = ''
    editor.value = { resource: record.kind, initial: record, duplicate: true }
  }
}

function saveRecord(record: EditableRecord) {
  if (!save(record)) {
    feedback.value = error.value || '这条记录的状态已变化，请刷新列表后重试。'
    return
  }
  editor.value = null
  clearFilters()
  openRecord(record.id)
  notify(record.kind === 'policies' ? '策略草稿已保存' : '已保存到本地预览')
}

function openSimulator(policy: Policy | null) {
  simulator.value = { policy }
}

function askPolicyChange(policy: Policy) {
  feedback.value = ''
  policyChange.value = policy
}

function applyPolicyChange() {
  const entry = policyChange.value
  if (!entry) return
  if (!togglePolicy(entry.id, entry.status)) {
    feedback.value = error.value || '策略状态已变化，请刷新列表后重试。'
    return
  }
  notify(`${policyChangeLabel.value}成功（本地预览）`)
  policyChange.value = null
}

function compareEvaluation(run: EvaluationRun) {
  if (!activeRecord.value || activeRecord.value.kind !== 'evaluations') return
  if (recordRun(activeRecord.value.id, run)) {
    feedback.value = ''
    notify('版本对比结果已保存')
  } else {
    feedback.value = error.value || '评测集已变化，请刷新列表后重试。'
  }
}

function handleRiskAction(action: RiskAction, note: string) {
  if (!activeRecord.value || activeRecord.value.kind !== 'risks') return
  if (respondToRisk(activeRecord.value.id, action, note)) {
    feedback.value = ''
    notify(`${riskActions[action].label}成功（本地预览）`)
  } else {
    feedback.value = error.value || '事件状态已变化，请刷新列表后重试。'
  }
}

function saveView() {
  const name = viewName.value.trim()
  if (!name) return
  if (!saveTraceView({ name, status: filter.value, search: search.value.trim() })) {
    feedback.value = error.value || '保存视图失败。'
    return
  }
  savedViewForm.value = false
  notify(`已保存视图「${name}」`)
}

function applyView(view: TraceView) {
  search.value = view.search
  filter.value = view.status
}
</script>

<template>
  <main ref="scrollArea" :class="styles.page">
    <div :class="styles.content">
      <header :class="styles.header">
        <div :class="styles.context"><UIcon name="i-lucide-shield" /><span>治理控制台</span><UIcon name="i-lucide-chevron-right" /><span>{{ page.section }}</span></div>
        <div :class="styles.headingRow">
          <div :class="styles.heading">
            <div :class="styles.titleLine">
              <h1 ref="title" tabindex="-1">{{ nav.label }}</h1>
              <span :class="styles.previewLabel"><UIcon name="i-lucide-flask-conical" aria-hidden="true" />本地预览</span>
            </div>
            <p>{{ page.description }}</p>
          </div>
          <div :class="styles.headerActions">
            <UButton v-if="resource === 'policies'" label="策略模拟器" icon="i-lucide-flask-conical" color="neutral" variant="outline" @click="openSimulator(null)" />
            <UButton :label="page.action" :icon="resource === 'audits' ? 'i-lucide-download' : resource === 'traces' ? 'i-lucide-bookmark-plus' : 'i-lucide-plus'" :disabled="resource === 'audits' && !visibleRecords.length" @click="openPrimary" />
          </div>
        </div>
      </header>

      <section :class="styles.metrics" aria-label="示例数据统计">
        <component
          :is="metric.filter ? 'button' : 'div'"
          v-for="metric in metrics"
          :key="metric.label"
          :type="metric.filter ? 'button' : undefined"
          :class="[styles.metric, metric.filter && styles.metricAction, metric.color && styles[metric.color]]"
          :aria-pressed="metric.filter && metric.filter !== 'all' ? filter === metric.filter : undefined"
          @click="metric.filter && applyMetric(metric.filter)"
        >
          <span :class="styles.metricLabel">{{ metric.label }}</span>
          <span :class="styles.metricIcon"><UIcon :name="`i-lucide-${metric.icon}`" aria-hidden="true" /></span>
          <strong>{{ typeof metric.value === 'number' ? formatNumber(metric.value) : metric.value }}</strong>
          <UIcon v-if="metric.filter" name="i-lucide-arrow-up-right" :class="styles.metricArrow" aria-hidden="true" />
        </component>
      </section>

      <UAlert v-if="error" :title="error" icon="i-lucide-circle-alert" color="error" variant="subtle" />
      <UAlert v-if="recordId && !activeRecord" title="当前预览里没有这条记录" :description="recordId" icon="i-lucide-search-x" color="warning" variant="subtle" :close="true" @update:open="!$event && closeRecord()" />

      <section ref="list" :class="styles.register" aria-labelledby="governance-list-title">
        <header :class="styles.registerHead">
          <div :class="styles.listTitle">
            <h2 id="governance-list-title">{{ page.listTitle }}</h2>
            <span aria-live="polite">{{ visibleRecords.length }}{{ hasFilters ? ` / ${records.length}` : '' }} 条</span>
          </div>
          <div :class="styles.listActions">
            <UDropdownMenu v-if="resource === 'traces' && viewMenu.length" :items="viewMenu" :content="{ align: 'end' }">
              <UButton label="已保存视图" icon="i-lucide-bookmark" trailing-icon="i-lucide-chevron-down" variant="outline" color="neutral" />
            </UDropdownMenu>
            <UTooltip text="重新读取本地记录"><UButton icon="i-lucide-refresh-cw" aria-label="刷新列表" color="neutral" variant="ghost" square @click="refresh" /></UTooltip>
            <UTooltip v-if="resource !== 'audits'" text="导出筛选结果"><UButton icon="i-lucide-download" aria-label="导出当前列表" :disabled="!visibleRecords.length" color="neutral" variant="ghost" square @click="exportRecords()" /></UTooltip>
          </div>
        </header>
        <div :class="styles.toolbar">
          <UInput v-model="search" icon="i-lucide-search" :placeholder="`搜索${nav.label}或 ID`" aria-label="搜索治理记录" :class="styles.search">
            <template v-if="search" #trailing><UButton icon="i-lucide-x" aria-label="清空搜索" color="neutral" variant="ghost" size="xs" square @click="search = ''" /></template>
          </UInput>
          <USelect v-model="filter" :items="filters" :aria-label="page.statusLabel + '筛选'" :class="styles.filter" />
          <UButton v-if="hasFilters" label="清除筛选" color="neutral" variant="ghost" @click="clearFilters" />
        </div>
        <div v-if="selectionCount" :class="styles.selection">
          <span role="status">已选择 {{ selectionCount }} 条记录</span>
          <div :class="styles.listActions">
            <UButton label="导出所选" icon="i-lucide-download" variant="soft" @click="exportRecords(true)" />
            <UButton label="取消选择" color="neutral" variant="ghost" @click="selectAll(false)" />
          </div>
        </div>
        <RecordTable :resource="resource" :records="visibleRecords" :selected="selected" :filtered="hasFilters" @open="openRecord" @select="selectRecord" @select-all="selectAll" @clear-filters="clearFilters" @duplicate="duplicateRecord" />
      </section>
      <footer :class="styles.previewNotice"><UIcon name="i-lucide-info" aria-hidden="true" />当前使用示例数据，操作保存在浏览器预览中。</footer>
    </div>

    <RecordDetail v-if="detailVisible && activeRecord" :key="activeRecord.id" :record="activeRecord" :error="feedback" @close="closeRecord()" @edit="editRecord" @duplicate="duplicateRecord" @simulate="openSimulator" @toggle="askPolicyChange" @compare="compareEvaluation" @respond="handleRiskAction" />
    <RecordEditor v-if="editor" :resource="editor.resource" :initial="editor.initial" :duplicate="editor.duplicate" :policy-ids="data.policies.map((item) => item.id)" :trace-ids="data.traces.map((item) => item.id)" :error="feedback" @close="editor = null; feedback = ''" @save="saveRecord" />
    <PolicySimulator v-if="simulator" :policies="data.policies" :initial="simulator.policy" @close="simulator = null" @follow="simulator = null" />

    <UModal v-if="policyChange" :open="true" :title="policyChangeLabel" :description="policyChange.name" :ui="{ content: detailStyles.formDialog, footer: 'justify-end' }" @update:open="!$event && (policyChange = null)">
      <template #body>
        <p>{{ policyChange.status === 'active' ? '停用后，该规则会从本地模拟的匹配列表中移除。' : '启用后，该规则会参与本地模拟匹配。' }}</p>
        <UAlert v-if="feedback" :title="feedback" icon="i-lucide-circle-alert" color="error" variant="soft" class="mt-3" />
      </template>
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="policyChange = null; feedback = ''" />
        <UButton :label="`确认${policyChangeLabel}`" @click="applyPolicyChange" />
      </template>
    </UModal>

    <UModal v-if="savedViewForm" :open="true" title="保存追踪视图" description="保存当前的关键词和结果筛选，同名视图会更新。" :ui="{ content: detailStyles.formDialog, footer: 'justify-end' }" @update:open="!$event && (savedViewForm = false)">
      <template #body>
        <form id="governance-trace-view" :class="detailStyles.form" @submit.prevent="saveView">
          <UAlert v-if="feedback" :title="feedback" icon="i-lucide-circle-alert" color="error" variant="soft" />
          <UFormField label="视图名称" name="viewName" required><UInput v-model="viewName" maxlength="60" autofocus class="w-full" /></UFormField>
          <dl :class="detailStyles.facts">
            <div><dt>关键词</dt><dd>{{ search.trim() || '全部关键词' }}</dd></div>
            <div><dt>结果筛选</dt><dd>{{ filters.find((item) => item.value === filter)?.label }}</dd></div>
          </dl>
        </form>
      </template>
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="savedViewForm = false" />
        <UButton label="保存视图" type="submit" form="governance-trace-view" :disabled="!viewName.trim()" />
      </template>
    </UModal>
  </main>
</template>
