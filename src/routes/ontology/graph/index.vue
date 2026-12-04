<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import { useUnsavedGuard } from '@/hooks/useFormHelpers'
import type { DefinitionKind, ElementKind, ElementRef } from './model'
import { parseStructurePackage } from './model'
import { useGraphWorkspace } from './store'
import GraphHeader from './components/graph-header/index.vue'
import GraphToolbar from './components/graph-toolbar/index.vue'
import GraphCanvas from './components/graph-canvas/index.vue'
import DefinitionPanel from './components/definition-panel/index.vue'
import ConnectDialog from './components/connect-dialog/index.vue'
import DeleteDialog from './components/delete-dialog/index.vue'
import ElementDrawer from './components/list-drawer/index.vue'
import SearchPalette from './components/search-palette/index.vue'
import StageBar from './components/stage-bar/index.vue'
import RuntimeMenu from './components/runtime-menu/index.vue'

defineOptions({ name: 'OntologyGraphPage' })

const props = withDefaults(defineProps<{
  embedded?: boolean
  ontologyId?: number
  versionId?: number | null
  refreshKey?: number
  readOnly?: boolean
}>(), { embedded: false, refreshKey: 0, readOnly: false })
const emit = defineEmits<{
  mapping: []
  saved: []
  dirtyChange: [dirty: boolean]
}>()

const route = useRoute()
const router = useRouter()
const toast = useToast()
const workspace = useGraphWorkspace({ readOnly: () => props.readOnly })

const rootRef = ref<HTMLElement | null>(null)
const canvasRef = ref<InstanceType<typeof GraphCanvas> | null>(null)
const runtimeMenuRef = ref<InstanceType<typeof RuntimeMenu> | null>(null)
const active = ref(true)
let refreshPending = false

// 模板里频繁读状态，解构后可直接用（模板会自动脱 ref）
const { loading, loadError, saveError } = workspace

// 路由里的 ID 是字符串，接口要 number
const ontologyId = computed(() => {
  if (props.embedded) return props.ontologyId ?? Number.NaN
  const value = route.params.id
  return Number(Array.isArray(value) ? value[0] : value)
})
const versionId = computed(() => {
  if (props.embedded) return props.versionId ?? null
  const value = route.query.versionId
  return typeof value === 'string' && value !== '' ? Number(value) : null
})

// ---------- 弹层状态 ----------
const drawerKind = ref<Exclude<ElementKind, 'sentinel'> | null>(null)
const searchOpen = ref(false)
const deleteTarget = ref<ElementRef | null>(null)
const connectState = ref<{ source: string; target?: string } | null>(null)
const creatingDraft = ref(false)
const importFile = ref<HTMLInputElement | null>(null)
const importOpen = ref(false)
const importText = ref('')
const importError = ref('')

// ---------- 加载 ----------
async function load() {
  if (!Number.isFinite(ontologyId.value) || ontologyId.value <= 0) return
  refreshPending = false
  await workspace.load(ontologyId.value, versionId.value)
}

watch([ontologyId, versionId], () => void load(), { immediate: true })
watch(() => props.refreshKey, () => {
  refreshPending = true
  if (active.value && !workspace.dirty.value && !workspace.panel.value) void load()
})
watch(workspace.dirty, (dirty) => emit('dirtyChange', dirty), { immediate: true })
watch(workspace.panel, (panel) => {
  if (!panel && refreshPending && active.value && !workspace.dirty.value) void load()
})

const missingRelease = computed(() => workspace.loadError.value?.missingRelease ?? false)

// ---------- 路由 ----------
const detailTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'design' } }))
/** 确认放弃修改后置真，避免对目标路由再次拦截。 */
const leaving = ref(false)
const guardDirty = computed(() => !props.embedded && !leaving.value && workspace.dirty.value)
const guard = useUnsavedGuard(guardDirty, {
  navigate: (target) => void router.push(target as Parameters<typeof router.push>[0]),
  onConfirm: () => {
    leaving.value = true
  },
})
const { pending: leavePending, requestLeave, confirmLeave, cancelLeave } = guard

function goDetail() {
  requestLeave(detailTarget.value)
}

const versionsTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'versions' } }))

function openVersions() {
  void router.push(versionsTarget.value)
}

/** 阶段条「返回版本演进」：回详情页并打开历史版本弹窗，有未保存修改先确认。 */
function backToVersions() {
  requestLeave(versionsTarget.value)
}

function openMapping() {
  if (props.embedded) {
    emit('mapping')
    return
  }
  void router.push({
    name: 'ontology-mapping',
    params: { id: ontologyId.value },
    query: versionId.value ? { versionId: versionId.value } : {},
  })
}

// ---------- 保存 ----------
async function save() {
  // 成功由头部按钮显示「已保存到数据库」（照参考 SaveButton），不再另弹提示
  const ok = await workspace.save()
  if (ok) {
    emit('saved')
    return
  }
  if (workspace.saveStatus.value === 'error') {
    toast.add({ title: saveError.value || '保存失败', color: 'error' })
  }
}

async function reloadAfterConflict() {
  await load()
  toast.add({ title: '已重新加载服务端版本', color: 'neutral' })
}

/** 强制覆盖（照参考 Header）：先确认，再以 base_revision=null 保存。 */
const forceSaveOpen = ref(false)

async function confirmForceSave() {
  forceSaveOpen.value = false
  const ok = await workspace.save({ force: true })
  if (ok) emit('saved')
  if (!ok && workspace.saveStatus.value === 'error') {
    toast.add({ title: saveError.value || '保存失败', color: 'error' })
  }
}

// ---------- 重新加载 ----------
/** 工具栏「重新加载」（照参考 Toolbar handleReset）：放弃本地修改，从库里重新加载当前版本，先确认。 */
const reloadOpen = ref(false)

async function confirmReload() {
  reloadOpen.value = false
  await load()
}

// ---------- 草稿 ----------
async function startEditing() {
  if (props.embedded) {
    backToVersions()
    return
  }
  const current = workspace.workspace.value
  if (!current || creatingDraft.value) return
  creatingDraft.value = true
  try {
    const draftId = await workspace.createDraftFrom(current.version_id)
    await router.replace({ query: { ...route.query, versionId: String(draftId) } })
  } catch (error) {
    toast.add({ title: error instanceof Error ? error.message : '创建修改分支失败', color: 'error' })
  } finally {
    creatingDraft.value = false
  }
}

// ---------- 新建 ----------
/** 工具栏新建：打开空白创建表单，关联对象在表单里自选（照参考）。新元素入画布后由画布自动贴合视口。 */
function createElement(kind: DefinitionKind) {
  workspace.openCreate(kind)
}

function onConnect(payload: { source: string; target: string }) {
  connectState.value = payload
}

function browseInstances(objectTypeId: string) {
  runtimeMenuRef.value?.openInstances(objectTypeId)
}

// ---------- 定位 ----------
/** 头部统计按钮开关列表（照参考 Header：再点一次收起）。 */
function toggleList(kind: Exclude<ElementKind, 'sentinel'>) {
  drawerKind.value = drawerKind.value === kind ? null : kind
}

/** 定位并打开定义面板（校验问题、列表）。 */
function focusElement(ref: ElementRef) {
  workspace.openEdit(ref)
  canvasRef.value?.focusElement(ref)
}

/** 搜索选中（照参考 SearchPalette）：对象只选中并居中，关系、动作、函数打开定义面板。 */
function onSearchSelect(ref: ElementRef) {
  if (ref.kind === 'object') {
    workspace.select(ref)
    canvasRef.value?.focusElement(ref)
    return
  }
  focusElement(ref)
}

function onDrawerSelect(ref: ElementRef) {
  focusElement(ref)
  drawerKind.value = null
}

/** 列表「执行」「测试」：照参考各阶段都可点，先关列表，再打开运行时菜单的执行动作 / 函数测试面板。 */
function onDrawerRun(actionId: string) {
  drawerKind.value = null
  runtimeMenuRef.value?.openRunner(actionId)
}

function onDrawerTest(functionId: string) {
  drawerKind.value = null
  runtimeMenuRef.value?.openTester(functionId)
}

// ---------- 导入导出 ----------
function exportJson() {
  const file = workspace.exportJson()
  if (!file) return
  const blob = new Blob([file.content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.fileName
  link.click()
  URL.revokeObjectURL(url)
}

/** 导入（照参考 Toolbar）：弹窗里粘贴 JSON，点「导入」覆盖当前结构；另可从文件读入文本框。 */
function openImport() {
  importError.value = ''
  importOpen.value = true
}

function pickImportFile() {
  importFile.value?.click()
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  importText.value = await file.text()
  importError.value = ''
}

function confirmImport() {
  if (!importText.value.trim()) return
  const result = parseStructurePackage(importText.value)
  if (!result.ok) {
    importError.value = result.error
    return
  }
  workspace.applyImport(result)
  importText.value = ''
  importError.value = ''
  importOpen.value = false
  toast.add({ title: '已导入，保存后生效', color: 'success' })
}

// ---------- 快捷键 ----------
function onKeydown(event: KeyboardEvent) {
  if (!active.value || event.isComposing || event.keyCode === 229) return
  const target = event.target
  // 嵌入在线配置后，快捷键只作用于当前画布，不能接管旁边的对话输入。
  if (props.embedded && (!(target instanceof Node) || !rootRef.value?.contains(target))) return
  const inEditable = target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
  const mod = event.metaKey || event.ctrlKey
  const key = event.key.toLowerCase()

  if (mod && key === 'k') {
    event.preventDefault()
    searchOpen.value = !searchOpen.value
    return
  }
  if (mod && key === 's') {
    event.preventDefault()
    // 照参考：草稿态总会触发保存，不看有没有改动
    if (workspace.editable.value) void save()
    return
  }
  if (event.key === 'Escape') {
    if (deleteTarget.value) {
      deleteTarget.value = null
      return
    }
    // 输入框、下拉列表里的 Esc 交给控件自己，不关面板（照参考：编辑中按 Esc 不丢草稿）
    if (inEditable || (target instanceof HTMLElement && target.closest('[role="listbox"], [role="menu"]'))) return
    if (workspace.panel.value) workspace.closePanel()
    else if (workspace.selection.value) workspace.select(null)
    return
  }
  if (inEditable) return

  if (mod && !event.shiftKey && key === 'z' && workspace.editable.value) {
    event.preventDefault()
    workspace.undo()
    return
  }
  if (workspace.editable.value && ((mod && event.shiftKey && key === 'z') || (mod && key === 'y'))) {
    event.preventDefault()
    workspace.redo()
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && workspace.editable.value) {
    const selected = workspace.selection.value
    if (!selected || selected.kind === 'sentinel') return
    event.preventDefault()
    deleteTarget.value = selected
  }
}

function focusWorkspace(event: PointerEvent) {
  if (!props.embedded || !(event.target instanceof Element)) return
  if (event.target.closest('input, textarea, select, button, a, [contenteditable="true"], [role="combobox"]')) return
  rootRef.value?.focus({ preventScroll: true })
}

function activate() {
  active.value = true
  window.addEventListener('keydown', onKeydown)
  if (refreshPending && !workspace.dirty.value && !workspace.panel.value) void load()
}

onMounted(activate)
onActivated(activate)
onDeactivated(() => {
  active.value = false
  window.removeEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div ref="rootRef" :class="[$style.page, { [$style.embedded]: embedded }]" :tabindex="embedded ? 0 : undefined" @pointerdown="focusWorkspace">
    <GraphHeader
      v-if="!loading && !loadError"
      :workspace="workspace"
      :active-list="drawerKind"
      :compact="embedded"
      @mapping="openMapping"
      @focus="focusElement"
      @save="save"
      @reload="reloadAfterConflict"
      @force-save="forceSaveOpen = true"
      @open-list="toggleList"
    />

    <div v-if="loading" :class="$style.center">
      <div :class="$style.loading">
        <USkeleton v-for="index in 5" :key="index" :class="$style.skeletonRow" />
      </div>
    </div>

    <div v-else-if="loadError" :class="$style.center">
      <div :class="$style.card">
        <h2 :class="$style.cardTitle">{{ missingRelease ? '该本体还没有发布版本' : loadError.notFound ? '本体或版本不存在' : '图谱加载失败' }}</h2>
        <p v-if="!missingRelease" :class="$style.cardText">{{ loadError.message }}</p>
        <div :class="$style.cardActions">
          <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load" />
          <UButton v-if="missingRelease" label="打开历史版本" @click="openVersions" />
          <UButton label="返回本体" color="neutral" variant="ghost" @click="goDetail" />
        </div>
      </div>
    </div>

    <div v-else :class="$style.main">
      <div :class="$style.canvasSlot">
        <GraphCanvas
          ref="canvasRef"
          :workspace="workspace"
          @connect="onConnect"
          @start-link="(source) => (connectState = { source })"
          @browse-instances="browseInstances"
          @request-delete="(ref) => (deleteTarget = ref)"
        />
        <GraphToolbar
          :workspace="workspace"
          :embedded="embedded"
          @create="createElement"
          @search="searchOpen = true"
          @export-json="exportJson"
          @import-json="openImport"
          @reload="reloadOpen = true"
          @back="goDetail"
        />
        <StageBar :workspace="workspace" :creating-draft="creatingDraft" :embedded="embedded" @start-edit="startEditing" @back-to-versions="backToVersions" />
        <RuntimeMenu ref="runtimeMenuRef" :workspace="workspace" />
      </div>

      <DefinitionPanel :workspace="workspace" @request-delete="(ref) => (deleteTarget = ref)" />
    </div>

    <ConnectDialog
      v-if="connectState"
      :workspace="workspace"
      :source-id="connectState.source"
      :target-id="connectState.target"
      @close="connectState = null"
    />

    <DeleteDialog v-if="deleteTarget" :workspace="workspace" :target="deleteTarget" @close="deleteTarget = null" />

    <ElementDrawer
      :workspace="workspace"
      :kind="drawerKind"
      @close="drawerKind = null"
      @select="onDrawerSelect"
      @request-delete="(ref) => (deleteTarget = ref)"
      @run="onDrawerRun"
      @test="onDrawerTest"
    />

    <SearchPalette v-if="searchOpen" :workspace="workspace" @close="searchOpen = false" @select="(ref) => { onSearchSelect(ref); searchOpen = false }" />

    <input ref="importFile" type="file" accept="application/json,.json" hidden @change="onImportFile" />

    <UModal v-model:open="importOpen" title="导入本体">
      <template #body>
        <UTextarea
          v-model="importText"
          :class="$style.importText"
          :rows="12"
          :color="importError ? 'error' : undefined"
          :highlight="Boolean(importError)"
          placeholder="粘贴 JSON 数据..."
          aria-label="本体结构 JSON"
          @update:model-value="importError = ''"
        />
        <p v-if="importError" :class="$style.importError" role="alert">{{ importError }}</p>
      </template>
      <template #footer>
        <UButton icon="i-lucide-file-up" label="从文件读取" color="neutral" variant="ghost" @click="pickImportFile" />
        <span :class="$style.spacer" />
        <UButton label="取消" color="neutral" variant="outline" @click="importOpen = false" />
        <UButton label="导入" :disabled="!importText.trim()" @click="confirmImport" />
      </template>
    </UModal>

    <UModal v-model:open="forceSaveOpen" title="强制覆盖将丢弃其他会话保存的内容，用你当前的画布状态覆盖数据库。确定继续？">
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="forceSaveOpen = false" />
        <UButton label="强制覆盖" color="error" @click="confirmForceSave" />
      </template>
    </UModal>

    <UModal v-model:open="reloadOpen" :title="workspace.dirty.value ? '放弃当前未保存的改动，并从数据库重新加载？' : '从数据库重新加载本体？'">
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="reloadOpen = false" />
        <UButton label="重新加载" :color="workspace.dirty.value ? 'error' : 'primary'" @click="confirmReload" />
      </template>
    </UModal>

    <UModal :open="leavePending" title="有未保存的改动，离开将丢失。确定返回？">
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="cancelLeave" />
        <UButton label="确定" color="error" @click="confirmLeave" />
      </template>
    </UModal>
  </div>
</template>

<style module src="./index.module.css"></style>
