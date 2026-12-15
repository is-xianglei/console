<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import { ResourcePagination } from '@/components'
import type { AccessCommand, AccessPolicy, AccessRecord, AccessRequest, AccessSection, ReviewDecision } from '@/interfaces/access-control'
import { makeCsv } from '@/utils/csv'
import { createUuidV4 } from '@/utils/uuid'
import { accessSections, reviewLabels, statusesBySection, statusLabels, type RecordAction } from './catalog'
import { canEdit, columnLabels, filterAccessRecords, newAccessRecord, recordColumns, requestStatus, requiredReviews, statusLabel, subjectName } from './model'
import { useAccessData } from './use-access-data'
import PolicySimulator from './components/policy-simulator/index.vue'
import RecordDetails from './components/record-details/index.vue'
import RecordEditor from './components/record-editor/index.vue'
import RecordTable from './components/record-table/index.vue'
import styles from './index.module.css'
import panelStyles from './panel.module.css'

defineOptions({ name: 'AccessControlPage' })

const props = defineProps<{ section: AccessSection }>()
const toast = useToast()
const { data, now, storageKey, storageError, reload, commit } = useAccessData()
const page = computed(() => accessSections[props.section])
const records = computed<AccessRecord[]>(() => data.value[props.section])
const search = ref('')
const filter = ref('all')
const selected = ref<string[]>([])
const pageNumber = ref(1)
const pageSize = ref(10)
const filterOptions = computed(() => [
  { value: 'all', label: '所有状态' },
  ...statusesBySection[props.section].map(value => ({ value, label: statusLabels[value] })),
  ...(props.section === 'roles' ? [{ value: 'custom', label: '自定义角色' }] : []),
  ...(props.section === 'requests' ? [{ value: 'high-risk', label: '高风险待审' }] : []),
])
const metrics = computed(() => {
  const section = props.section
  const states = section === 'roles' ? ['enabled', 'custom', 'disabled'] : section === 'permissions' ? ['enabled', 'draft', 'disabled'] : ['pending', 'approved', 'high-risk']
  const icons = section === 'roles' ? ['i-lucide-circle-check', 'i-lucide-sliders-horizontal', 'i-lucide-circle-minus']
    : section === 'permissions' ? ['i-lucide-circle-check', 'i-lucide-file-pen-line', 'i-lucide-circle-minus']
      : ['i-lucide-clock', 'i-lucide-circle-check', 'i-lucide-shield-alert']
  return [
    { value: 'all', label: `${page.value.title}总数`, count: records.value.length, icon: page.value.icon },
    ...states.map((value, index) => ({
      value,
      label: filterOptions.value.find(item => item.value === value)!.label,
      count: filterAccessRecords(records.value, data.value, '', value, now.value).length,
      icon: icons[index],
    })),
  ]
})
const filtered = computed(() => filterAccessRecords(records.value, data.value, search.value, filter.value, now.value))
const shown = computed(() => filtered.value.slice((pageNumber.value - 1) * pageSize.value, pageNumber.value * pageSize.value))
const hasFilters = computed(() => !!search.value.trim() || filter.value !== 'all')

watch([search, filter], () => {
  pageNumber.value = 1
  selected.value = []
})
watch(filtered, (rows) => {
  pageNumber.value = Math.min(pageNumber.value, Math.max(1, Math.ceil(rows.length / pageSize.value)))
  const visibleIds = new Set(rows.map(row => row.id))
  selected.value = selected.value.filter(id => visibleIds.has(id))
})

type Panel =
  | { type: 'details'; id: string }
  | { type: 'editor'; record: AccessRecord; mode: 'create' | 'edit'; returnId?: string }
  | { type: 'simulator'; preset?: AccessPolicy; returnId?: string }

type ConfirmAction = {
  title: string
  description: string
  confirmLabel: string
  danger?: boolean
} & (
  | { command: Extract<AccessCommand, { type: 'review' }>; needsNote: boolean }
  | { command: Extract<AccessCommand, { type: 'set-role-status' | 'set-policy-status' | 'delete' }>; needsNote?: never }
)

const panel = shallowRef<Panel | null>(null)
const confirmation = shallowRef<ConfirmAction | null>(null)
const feedback = ref('')
const note = ref('')
const detailRecord = computed(() => {
  const current = panel.value
  return current?.type === 'details' ? records.value.find(record => record.id === current.id) ?? null : null
})
const focusFallback = ref<HTMLElement>()
let trigger: HTMLElement | undefined

watch([storageKey, () => props.section], () => {
  panel.value = null
  confirmation.value = null
  feedback.value = ''
  clearFilters()
  pageNumber.value = 1
  selected.value = []
})

function rememberTrigger() {
  if (!panel.value && document.activeElement instanceof HTMLElement) trigger = document.activeElement
}

function restoreFocus() {
  void nextTick(() => (trigger?.isConnected ? trigger : focusFallback.value)?.focus({ preventScroll: true }))
}

function openDetails(record: AccessRecord) {
  rememberTrigger()
  panel.value = { type: 'details', id: record.id }
}

function closePanel() {
  const current = panel.value
  feedback.value = ''
  if (current && current.type !== 'details' && current.returnId && records.value.some(record => record.id === current.returnId)) {
    panel.value = { type: 'details', id: current.returnId }
    return
  }
  panel.value = null
  restoreFocus()
}

function openEditor(record?: AccessRecord, copy = false) {
  rememberTrigger()
  feedback.value = ''
  const returnId = detailRecord.value?.id
  if (record && !copy) {
    panel.value = { type: 'editor', record, mode: 'edit', returnId }
    return
  }
  const at = new Date().toISOString()
  const id = `${{ roles: 'ROLE', permissions: 'ACL', requests: 'REQ' }[props.section]}-${createUuidV4().slice(0, 8).toUpperCase()}`
  const draft = newAccessRecord(props.section, id, at)
  if (copy && record && record.kind === draft.kind && record.kind !== 'requests') {
    draft.name = `${record.name.slice(0, 75)} 副本`
    draft.description = record.description
    if (draft.kind === 'roles' && record.kind === 'roles') {
      draft.scope = record.scope
      draft.grants = [...record.grants]
      draft.status = 'disabled'
    } else if (draft.kind === 'permissions' && record.kind === 'permissions') {
      Object.assign(draft, { effect: record.effect, roleId: record.roleId, resource: record.resource, environment: record.environment, actions: [...record.actions] })
    }
  }
  panel.value = { type: 'editor', record: draft, mode: 'create', returnId }
}

function openSimulator(preset?: AccessPolicy) {
  rememberTrigger()
  panel.value = { type: 'simulator', preset, returnId: detailRecord.value?.id }
}

function notify(title: string) {
  toast.add({ title, color: 'success', icon: 'i-lucide-circle-check' })
}

function save(record: AccessRecord) {
  const current = panel.value
  if (current?.type !== 'editor') return
  feedback.value = commit({ type: 'save', mode: current.mode, record })
  if (feedback.value) return
  if (current.mode === 'create') {
    clearFilters()
    pageNumber.value = 1
  }
  panel.value = { type: 'details', id: record.id }
  notify(record.kind === 'requests' && current.mode === 'create' ? '访问申请已提交' : '配置已保存')
}

function ask(action: ConfirmAction) {
  rememberTrigger()
  feedback.value = ''
  note.value = ''
  confirmation.value = action
}

function askStatus(record: Exclude<AccessRecord, AccessRequest>) {
  const enabling = record.status !== 'enabled'
  const label = enabling ? '启用' : '停用'
  const resource = record.kind === 'roles' ? '角色' : '策略'
  ask({
    title: `${label}${resource}`,
    description: `确认${label}「${record.name}」？`,
    confirmLabel: `确认${label}`,
    command: { type: record.kind === 'roles' ? 'set-role-status' : 'set-policy-status', id: record.id, status: enabling ? 'enabled' : 'disabled' },
  })
}

function askDelete(record: Exclude<AccessRecord, AccessRequest>) {
  ask({
    title: record.kind === 'roles' ? '删除角色' : '删除策略',
    description: `确认删除本地记录「${record.name}」？`,
    confirmLabel: '确认删除',
    danger: true,
    command: { type: 'delete', kind: record.kind, id: record.id },
  })
}

function askReview(record: AccessRequest, decision: ReviewDecision) {
  const label = decision === 'approve' && requiredReviews(record) > 1 ? (record.approvals ? '复审批准' : '初审通过') : reviewLabels[decision]
  ask({
    title: label,
    description: `${subjectName(record.requesterId)} · ${record.name}`,
    confirmLabel: decision === 'approve' ? `确认${label}` : `确认${reviewLabels[decision]}`,
    needsNote: decision !== 'approve',
    danger: decision !== 'approve',
    command: { type: 'review', id: record.id, decision, note: '' },
  })
}

function closeConfirmation() {
  confirmation.value = null
  feedback.value = ''
  if (!panel.value) restoreFocus()
}

function confirm() {
  const action = confirmation.value
  if (!action) return
  const command = action.command.type === 'review' ? { ...action.command, note: note.value } : action.command
  feedback.value = commit(command)
  if (feedback.value) return
  if (command.type === 'delete' && panel.value?.type === 'details' && panel.value.id === command.id) closePanel()
  closeConfirmation()
  notify(command.type === 'delete' ? '记录已删除' : '状态已更新')
}

function operations(record: AccessRecord): RecordAction[] {
  const result: RecordAction[] = []
  if (record.kind === 'requests') {
    const status = requestStatus(record, now.value)
    if (status === 'pending') {
      if (canEdit(record)) result.push({ key: 'edit', label: '编辑申请', icon: 'i-lucide-pencil', run: () => openEditor(record) })
      result.push(
        { key: 'reject', label: '驳回', icon: 'i-lucide-x', color: 'error', run: () => askReview(record, 'reject') },
        { key: 'approve', label: requiredReviews(record) === 1 ? '批准' : record.approvals ? '复审批准' : '初审通过', icon: 'i-lucide-check', run: () => askReview(record, 'approve') },
      )
    } else if (status === 'approved') {
      result.push({ key: 'revoke', label: '撤销授权', icon: 'i-lucide-shield-off', color: 'error', run: () => askReview(record, 'revoke') })
    }
    return result
  }
  result.push({ key: 'copy', label: '复制配置', icon: 'i-lucide-copy', run: () => openEditor(record, true) })
  if (record.kind === 'permissions') result.push({ key: 'simulate', label: '模拟此策略', icon: 'i-lucide-flask-conical', run: () => openSimulator(record) })
  if (canEdit(record)) {
    result.push(
      { key: 'status', label: record.status === 'enabled' ? '停用' : '启用', icon: record.status === 'enabled' ? 'i-lucide-circle-minus' : 'i-lucide-circle-check', run: () => askStatus(record) },
      { key: 'delete', label: '删除', icon: 'i-lucide-trash-2', color: 'error', run: () => askDelete(record) },
      { key: 'edit', label: '编辑', icon: 'i-lucide-pencil', run: () => openEditor(record) },
    )
  }
  return result
}

function clearFilters() {
  search.value = ''
  filter.value = 'all'
}

function refresh() {
  if (reload()) notify('已重新读取本地记录')
}

function exportView() {
  const ids = new Set(selected.value)
  const rows = ids.size ? filtered.value.filter(record => ids.has(record.id)) : filtered.value
  if (!rows.length) return
  const applicantColumn = props.section === 'requests' ? ['申请人'] : []
  const values = rows.map((record) => [
    record.id, record.name, ...(record.kind === 'requests' ? [subjectName(record.requesterId)] : []),
    ...recordColumns(record, data.value), statusLabel(record, now.value), record.description,
  ])
  const csv = makeCsv(['编号', '名称', ...applicantColumn, ...columnLabels[props.section], '状态', '说明'], values)
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `access-control-${props.section}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
</script>

<template>
  <main :class="styles.page">
    <header :class="styles.pageHeader">
      <div :class="styles.pageIdentity">
        <span :class="styles.pageIcon"><UIcon :name="page.icon" /></span>
        <div :class="styles.heading">
          <p :class="styles.eyebrow">组织与权限 / 访问控制</p>
          <div :class="styles.headingLine">
            <h1 ref="focusFallback" tabindex="-1">{{ page.title }}</h1>
            <UBadge color="neutral" variant="outline" size="sm" title="示例数据和操作保存在当前浏览器的工作区预览中">本地预览</UBadge>
          </div>
          <p :class="styles.subtitle">{{ page.description }}</p>
        </div>
      </div>
      <div :class="styles.headerActions">
        <UButton v-if="section === 'permissions'" label="决策模拟器" icon="i-lucide-flask-conical" color="neutral" variant="outline" @click="openSimulator()" />
        <UButton :label="page.action" icon="i-lucide-plus" @click="openEditor()" />
      </div>
    </header>

    <UAlert v-if="storageError" :title="storageError" color="error" variant="soft" icon="i-lucide-circle-alert" role="alert" />
    <section :class="styles.metrics" :aria-label="`${page.title}统计`">
      <button v-for="metric in metrics" :key="metric.value" type="button" :class="styles.metric" :aria-pressed="filter === metric.value" @click="filter = metric.value">
        <span :class="styles.metricIcon"><UIcon :name="metric.icon" /></span>
        <span :class="styles.metricBody"><span :class="styles.metricLabel">{{ metric.label }}</span><strong>{{ metric.count }}</strong></span>
      </button>
    </section>

    <section :class="styles.register" aria-labelledby="access-register-title">
      <header :class="styles.registerHead">
        <h2 id="access-register-title">{{ page.title }}列表</h2>
        <div :class="styles.tools">
          <UTooltip text="刷新列表"><UButton aria-label="刷新列表" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" square @click="refresh" /></UTooltip>
          <UButton :label="selected.length ? '导出所选' : '导出当前视图'" icon="i-lucide-download" color="neutral" variant="outline" :disabled="!filtered.length" @click="exportView" />
        </div>
      </header>
      <div :class="styles.filters">
        <UInput v-model="search" :placeholder="page.search" :aria-label="page.search" icon="i-lucide-search" :class="styles.search" />
        <USelect v-model="filter" :items="filterOptions" aria-label="筛选状态" :class="styles.statusFilter" />
        <UButton v-if="hasFilters" label="清除筛选" color="neutral" variant="ghost" @click="clearFilters" />
        <div v-if="selected.length" :class="styles.selection">
          <span role="status">已选 {{ selected.length }} 项</span>
          <UButton label="取消选择" color="neutral" variant="ghost" size="sm" @click="selected = []" />
        </div>
      </div>
      <div :class="styles.tableBody">
        <RecordTable v-model:selected="selected" :section="section" :rows="shown" :active-id="detailRecord?.id ?? null" :data="data" :now="now" :has-filters="hasFilters" :operations="operations" @open="openDetails" @clear="clearFilters" />
      </div>
      <ResourcePagination v-model:page="pageNumber" v-model:items-per-page="pageSize" :shown="shown.length" :total="filtered.length" :page-sizes="[10, 20, 50]" />
    </section>

    <RecordDetails v-if="detailRecord" :key="detailRecord.id" :record="detailRecord" :data="data" :now="now" :operations="operations(detailRecord)" @close="closePanel" />
    <RecordEditor v-else-if="panel?.type === 'editor'" :key="panel.record.id" :record="panel.record" :roles="data.roles" :mode="panel.mode" :error="feedback" @save="save" @close="closePanel" />
    <PolicySimulator v-else-if="panel?.type === 'simulator'" :data="data" :preset="panel.preset" @close="closePanel" />

    <UModal v-if="confirmation" :open="true" :title="confirmation.title" :description="confirmation.description" :ui="{ content: panelStyles.dialog, footer: panelStyles.footer }" @update:open="!$event && closeConfirmation()">
      <template v-if="confirmation.command.type === 'review' || feedback" #body>
        <div :class="panelStyles.reviewBody">
          <UAlert v-if="feedback" :title="feedback" color="error" variant="soft" role="alert" />
          <UFormField v-if="confirmation.command.type === 'review'" :label="confirmation.needsNote ? '处理理由' : '审批备注'" :required="confirmation.needsNote">
            <UTextarea v-model="note" :rows="3" maxlength="500" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="closeConfirmation" />
        <UButton :label="confirmation.confirmLabel" :color="confirmation.danger ? 'error' : 'primary'" :disabled="confirmation.needsNote && !note.trim()" @click="confirm" />
      </template>
    </UModal>
  </main>
</template>
