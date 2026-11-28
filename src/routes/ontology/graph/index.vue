<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import { useUnsavedGuard } from '@/hooks/useFormHelpers'
import type { ElementKind, ElementRef, ImportResult } from './model'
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
import LintModal from './components/lint-modal/index.vue'
import StageBar from './components/stage-bar/index.vue'
import RuntimeMenu from './components/runtime-menu/index.vue'

defineOptions({ name: 'OntologyGraphPage' })

const route = useRoute()
const router = useRouter()
const toast = useToast()
const workspace = useGraphWorkspace()

const canvasRef = ref<InstanceType<typeof GraphCanvas> | null>(null)
const runtimeMenuRef = ref<InstanceType<typeof RuntimeMenu> | null>(null)

// 模板里频繁读状态，解构后可直接用（模板会自动脱 ref）
const { loading, loadError, structure, editable, selection, saveStatus, conflictRevision, saveError } = workspace

const ontologyId = computed(() => {
  const value = route.params.id
  return String(Array.isArray(value) ? value[0] : value ?? '')
})
const versionId = computed(() => {
  const value = route.query.versionId
  return typeof value === 'string' && value !== '' ? value : null
})

// ---------- 弹层状态 ----------
const drawerKind = ref<Exclude<ElementKind, 'sentinel'> | null>(null)
const searchOpen = ref(false)
const lintOpen = ref(false)
const deleteTarget = ref<ElementRef | null>(null)
const connectState = ref<{ source: string; target?: string } | null>(null)
const creatingDraft = ref(false)
const importFile = ref<HTMLInputElement | null>(null)
const importCandidate = ref<{ fileName: string; result: Extract<ImportResult, { ok: true }> } | null>(null)
const importOpen = ref(false)

// ---------- 加载 ----------
async function load() {
  if (!ontologyId.value) return
  await workspace.load(ontologyId.value, versionId.value)
}

watch([ontologyId, versionId], () => void load(), { immediate: true })

const missingRelease = computed(() => workspace.loadError.value?.missingRelease ?? false)

// ---------- 路由 ----------
const detailTarget = computed(() => ({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'design' } }))
const guard = useUnsavedGuard(workspace.dirty, {
  navigate: (target) => void router.push(target as Parameters<typeof router.push>[0]),
})
const { pending: leavePending, requestLeave, confirmLeave, cancelLeave } = guard

function goDetail() {
  requestLeave(detailTarget.value)
}

function openVersions() {
  void router.push({ name: 'ontology-detail', params: { id: ontologyId.value }, query: { tab: 'versions' } })
}

function openMapping() {
  void router.push({
    name: 'ontology-mapping',
    params: { id: ontologyId.value },
    query: versionId.value ? { versionId: versionId.value } : {},
  })
}

// ---------- 保存 ----------
async function save() {
  const ok = await workspace.save()
  if (ok) {
    toast.add({ title: '已保存', color: 'success' })
    return
  }
  if (workspace.saveStatus.value === 'error') {
    toast.add({ title: saveError.value || '保存失败', color: 'error' })
  }
}

async function reloadAfterConflict() {
  workspace.dismissConflict()
  await load()
  toast.add({ title: '已重新加载服务端版本', color: 'neutral' })
}

// ---------- 草稿 ----------
async function startEditing() {
  const current = workspace.workspace.value
  if (!current || creatingDraft.value) return
  creatingDraft.value = true
  try {
    const draftId = await workspace.createDraftFrom(current.versionId)
    await router.replace({ query: { ...route.query, versionId: draftId } })
  } catch (error) {
    toast.add({ title: error instanceof Error ? error.message : '创建草稿失败', color: 'error' })
  } finally {
    creatingDraft.value = false
  }
}

// ---------- 新建 ----------
function createElement(kind: 'object' | 'link' | 'action' | 'function') {
  if (!editable.value) return
  if (kind === 'object') {
    const created = workspace.addObject()
    // 新卡片落在现有布局右侧，可能不在视口里：创建后直接移到中心
    void nextTick(() => canvasRef.value?.focusElement({ kind: 'object', id: created }))
    return
  }
  const selected = selection.value
  const objectId = selected?.kind === 'object' ? selected.id : structure.value.objectTypes[0]?.id
  if (!objectId) {
    toast.add({ title: '先新建一个对象', color: 'warning' })
    return
  }
  if (kind === 'link') {
    connectState.value = { source: objectId }
    return
  }
  if (kind === 'action') workspace.addAction(objectId)
  else workspace.addFunction(objectId)
}

function onConnect(payload: { source: string; target: string }) {
  connectState.value = payload
}

function browseInstances(objectTypeId: string) {
  runtimeMenuRef.value?.openInstances(objectTypeId)
}

// ---------- 定位 ----------
function focusElement(ref: ElementRef) {
  workspace.select(ref)
  canvasRef.value?.focusElement(ref)
}

function onDrawerSelect(ref: ElementRef) {
  focusElement(ref)
  drawerKind.value = null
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

function pickImport() {
  importFile.value?.click()
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const text = await file.text()
  const result = parseStructurePackage(text)
  if (!result.ok) {
    toast.add({ title: result.error, color: 'error' })
    return
  }
  importCandidate.value = { fileName: file.name, result }
  importOpen.value = true
}

function confirmImport() {
  const candidate = importCandidate.value
  if (!candidate) return
  workspace.applyImport(candidate.result)
  void nextTick(() => canvasRef.value?.fitAll())
  importOpen.value = false
  importCandidate.value = null
  toast.add({ title: '已导入，保存后生效', color: 'success' })
}

// ---------- 快捷键 ----------
function onKeydown(event: KeyboardEvent) {
  const target = event.target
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
    if (workspace.editable.value && workspace.dirty.value) void save()
    return
  }
  if (event.key === 'Escape') {
    if (deleteTarget.value) deleteTarget.value = null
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

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div :class="$style.page">
    <GraphHeader
      v-if="!loading && !loadError"
      :workspace="workspace"
      @back="goDetail"
      @mapping="openMapping"
      @validate="lintOpen = true"
      @save="save"
      @open-list="(kind) => (drawerKind = kind)"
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
        />
        <GraphToolbar
          :workspace="workspace"
          @create="createElement"
          @search="searchOpen = true"
          @export-json="exportJson"
          @import-json="pickImport"
          @back="goDetail"
        />
        <StageBar :workspace="workspace" :creating-draft="creatingDraft" @start-edit="startEditing" />
        <RuntimeMenu ref="runtimeMenuRef" :workspace="workspace" />
      </div>

      <DefinitionPanel :workspace="workspace" @close="workspace.select(null)" @request-delete="(ref) => (deleteTarget = ref)" />
    </div>

    <ConnectDialog
      v-if="connectState"
      :workspace="workspace"
      :source-id="connectState.source"
      :target-id="connectState.target"
      @close="connectState = null"
    />

    <DeleteDialog v-if="deleteTarget" :workspace="workspace" :target="deleteTarget" @close="deleteTarget = null" />

    <ElementDrawer :workspace="workspace" :kind="drawerKind" @close="drawerKind = null" @select="onDrawerSelect" />

    <SearchPalette v-if="searchOpen" :workspace="workspace" @close="searchOpen = false" @select="(ref) => { focusElement(ref); searchOpen = false }" />
    <LintModal v-if="lintOpen" :workspace="workspace" @close="lintOpen = false" @focus="(ref) => { focusElement(ref); lintOpen = false }" />

    <input ref="importFile" type="file" accept="application/json,.json" hidden @change="onImportFile" />

    <UModal v-model:open="importOpen" title="导入结构">
      <template #body>
        <p :class="$style.cardText">
          导入会覆盖当前草稿的全部对象、关系、动作与函数（哨兵和映射中失效的引用会被清理），保存后生效。
        </p>
        <p v-if="importCandidate" :class="$style.cardText">
          {{ importCandidate.fileName }} · 对象 {{ importCandidate.result.structure.objectTypes.length }} · 关系
          {{ importCandidate.result.structure.linkTypes.length }} · 动作 {{ importCandidate.result.structure.actions.length }} · 函数
          {{ importCandidate.result.structure.functions.length }}
        </p>
      </template>
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="importOpen = false" />
        <UButton label="覆盖导入" color="warning" @click="confirmImport" />
      </template>
    </UModal>

    <UModal :open="saveStatus === 'conflict'" title="草稿已被其他会话修改">
      <template #body>
        <p :class="$style.cardText">
          服务端修订已变化{{ conflictRevision ? `（当前 ${conflictRevision}）` : '' }}，为避免覆盖他人的修改，请重新加载后再编辑。
        </p>
      </template>
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" @click="workspace.dismissConflict()" />
        <UButton label="重新加载" @click="reloadAfterConflict" />
      </template>
    </UModal>

    <UModal :open="leavePending" title="放弃未保存的修改？">
      <template #body>
        <p :class="$style.cardText">当前结构的修改尚未保存，离开后将丢失。</p>
      </template>
      <template #footer>
        <UButton label="继续编辑" color="neutral" variant="outline" @click="cancelLeave" />
        <UButton label="放弃修改" color="error" @click="confirmLeave" />
      </template>
    </UModal>
  </div>
</template>

<style module src="./index.module.css"></style>
