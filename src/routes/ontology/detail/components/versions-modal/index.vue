<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import * as versionsApi from '@/http/ontology/versions'
import { ApiError } from '@/http'
import type { TrialRun, VersionNode, VersionTree } from '@/interfaces/ontology/model'
import {
  VERSION_TONE_COLOR,
  buildVersionForest,
  promotedTargets,
  stageTone,
  versionStageLabel,
  type VersionTreeItem,
} from '@/routes/ontology/detail/components/version-tree'
import VersionGraph from '@/routes/ontology/detail/components/version-graph/index.vue'
import CreateBranchModal from './components/create-branch-modal/index.vue'
import DeleteBranchModal from './components/delete-branch-modal/index.vue'
import ReleaseReviewModal from './components/release-review-modal/index.vue'
import TrialResultModal from './components/trial-result-modal/index.vue'
import { issueMessages } from './trial-plan'

/** 历史版本弹窗：版本树（按 parent 缩进）+ 分支流转操作 + 试跑结果 / 发布前检查等子弹窗。 */
defineOptions({ name: 'OntologyVersionsModal' })

const props = defineProps<{
  ontologyId: string
  /** 打开时定位到的版本（从总览的版本演化图跳过来） */
  focusVersionId?: string | null
}>()
const emit = defineEmits<{ changed: [] }>()
const open = defineModel<boolean>('open', { default: false })

const router = useRouter()
const toast = useToast()

const tree = ref<VersionTree | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
let requestSeq = 0

const treeScrollRef = ref<HTMLElement | null>(null)
/** 图和列表共用的选中版本：点图里的节点定位到行，点行让图聚焦到节点 */
const selectedId = ref<string | null>(null)

function rowElement(id: string): HTMLElement | null {
  return treeScrollRef.value?.querySelector<HTMLElement>(`[data-version-id="${CSS.escape(id)}"]`) ?? null
}

watch(selectedId, (id) => {
  if (!id) return
  void nextTick(() => rowElement(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
})

async function load() {
  const id = props.ontologyId
  const seq = ++requestSeq
  loading.value = true
  loadError.value = null
  try {
    const value = await versionsApi.getVersionTree(id)
    if (seq !== requestSeq) return
    tree.value = value
    const focus = props.focusVersionId
    if (focus && value.versions.some((node) => node.id === focus)) {
      selectedId.value = focus
      return
    }
    if (selectedId.value && !value.versions.some((node) => node.id === selectedId.value)) selectedId.value = null
    // 最新版本在树的最下面，打开时先让最后一行进入视野
    await nextTick()
    treeScrollRef.value?.lastElementChild?.scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (seq !== requestSeq) return
    loadError.value = error instanceof Error ? error.message : '版本树加载失败'
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

/** 写操作之后：树刷新 + 通知外壳更新版本徽章与待审批数。 */
async function reload() {
  await load()
  emit('changed')
}

watch(open, (value) => {
  if (!value) {
    selectedId.value = null
    return
  }
  void load()
}, { immediate: true })

const currentReleaseId = computed(() => tree.value?.current_release_id ?? null)
const currentNode = computed(() => tree.value?.versions.find((node) => node.id === currentReleaseId.value) ?? null)

interface Row {
  item: VersionTreeItem
  depth: number
  /** 同一父版本下是不是最后一个，决定缩进线画成 └ 还是 ├ */
  isLast: boolean
  isLeaf: boolean
}

const rows = computed<Row[]>(() => {
  const forest = buildVersionForest(tree.value?.versions ?? [], currentReleaseId.value)
  const flat: Row[] = []
  const walk = (items: VersionTreeItem[], depth: number) => {
    items.forEach((item, index) => {
      flat.push({ item, depth, isLast: index === items.length - 1, isLeaf: item.children.length === 0 })
      walk(item.children, depth + 1)
    })
  }
  walk(forest, 0)
  return flat
})

/** 缩进竖线的横向位置：每个祖先层级一根，最后一根是当前行自己的分支线。 */
function guideLeft(level: number): string {
  return `calc(var(--space-sm) + ${level - 1} * var(--indent) + 10px)`
}

const promoted = computed(() => promotedTargets(tree.value?.versions ?? []))

function stageText(row: Row): string {
  return versionStageLabel(row.item.stage, promoted.value.get(row.item.node.id))
}

function toneColor(row: Row): string {
  return VERSION_TONE_COLOR[stageTone(row.item.stage)]
}

// ===== 分支操作 =====
const busyId = ref<string | null>(null)

const creatingSource = ref<VersionNode | null>(null)
const trialRun = ref<TrialRun | null>(null)
const trialLabel = ref('')
const gateIssues = ref<Array<{ message: string; code?: string }>>([])
const reviewingNode = ref<VersionNode | null>(null)
const deletingNode = ref<VersionNode | null>(null)

function isRecovery(node: VersionNode): boolean {
  return node.node_kind === 'release' && node.id !== currentReleaseId.value
}

// 跳转会让外壳整页卸载，弹窗随之消失，不必先关（先关会在同一帧改两次路由）
function openEditor(node: VersionNode) {
  const current = node.id === currentReleaseId.value
  void router.push({
    name: 'ontology-graph',
    params: { id: props.ontologyId },
    query: current ? {} : { versionId: node.id },
  })
}

function openMapping(node: VersionNode) {
  void router.push({
    name: 'ontology-mapping',
    params: { id: props.ontologyId },
    query: { versionId: node.id },
  })
}

function requestTrial(node: VersionNode) {
  void runTrial(node)
}

async function runTrial(node: VersionNode) {
  if (busyId.value) return
  busyId.value = node.id
  gateIssues.value = []
  trialLabel.value = node.version_number
  try {
    const run = await versionsApi.runTrial(props.ontologyId, node.id)
    trialRun.value = run
    toast.add({
      title: run.status === 'passed' ? `${node.version_number} 已进入试跑态` : `${node.version_number} 试跑未通过`,
      description: run.status === 'passed' ? undefined : '根据问题修正结构或映射后重新试跑',
      color: run.status === 'passed' ? 'success' : 'error',
      icon: run.status === 'passed' ? 'i-lucide-circle-check' : 'i-lucide-circle-x',
    })
    await reload()
  } catch (error) {
    const issues = error instanceof ApiError ? issueMessages(error.details.errors) : []
    gateIssues.value = issues
    if (!issues.length) {
      toast.add({ title: '试跑失败', description: error instanceof Error ? error.message : undefined, color: 'error', icon: 'i-lucide-circle-alert' })
    }
  } finally {
    busyId.value = null
  }
}

function closeTrial() {
  trialRun.value = null
  gateIssues.value = []
  trialLabel.value = ''
}

function requestReview(node: VersionNode) {
  reviewingNode.value = node
}

async function onPromoted(release: VersionNode) {
  reviewingNode.value = null
  toast.add({ title: `${release.version_number} 已发布并成为唯一运行版本`, color: 'success', icon: 'i-lucide-rocket' })
  await reload()
}

async function onRepair(draft: VersionNode) {
  reviewingNode.value = null
  toast.add({ title: `${draft.version_number} 已创建，补齐问题后重新试跑`, color: 'success', icon: 'i-lucide-git-branch' })
  await reload()
  openMapping(draft)
}

async function onDeleted(node: VersionNode) {
  toast.add({ title: `${node.version_number} 已删除，编号不会复用`, color: 'success', icon: 'i-lucide-trash-2' })
  await reload()
}

interface MenuItem {
  label: string
  icon: string
  disabled?: boolean
  onSelect?: () => void
}

function menuItems(row: Row): MenuItem[] {
  const node = row.item.node
  const items: MenuItem[] = [{
    label: isRecovery(node) ? '创建恢复草稿' : '创建新版本',
    icon: isRecovery(node) ? 'i-lucide-wrench' : 'i-lucide-plus',
    onSelect: () => { creatingSource.value = node },
  }]
  if (row.item.stage === 'draft' || row.item.stage === 'trial') {
    items.push({
      label: '删除此分支',
      icon: 'i-lucide-trash-2',
      disabled: !row.isLeaf,
      onSelect: () => { deletingNode.value = node },
    })
  }
  return items
}

</script>

<template>
  <UModal
    v-model:open="open"
    title="历史版本"
    :ui="{
      content: 'sm:max-w-[64rem] h-[86dvh]',
      body: 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto',
      header: 'gap-3',
      wrapper: 'flex min-w-0 flex-1',
      title: 'flex min-w-0 flex-1 items-center',
    }"
  >
    <!-- 标题槽位里带上当前发布与三段流转，关掉内置标题后仍保留右上角的关闭按钮 -->
    <template #title>
      <div :class="$style.header">
        <span :class="$style.title">历史版本</span>
        <div :class="$style.headerMeta">
          <span :class="$style.currentRelease">
            当前正式运行
            <b>{{ currentNode?.version_number ?? '未发布' }}</b>
          </span>
          <span :class="$style.flow" aria-label="版本流转：草稿、试跑、发布">
            <span :class="$style.flowStep" data-tone="draft">草稿</span>
            <UIcon name="i-lucide-arrow-right" :class="$style.flowArrow" />
            <span :class="$style.flowStep" data-tone="trial">试跑</span>
            <UIcon name="i-lucide-arrow-right" :class="$style.flowArrow" />
            <span :class="$style.flowStep" data-tone="release">发布</span>
          </span>
        </div>
      </div>
    </template>

    <template #body>
      <div v-if="loading && !tree" :class="$style.loading" aria-busy="true">
        <USkeleton v-for="index in 4" :key="index" :class="$style.skeleton" />
      </div>

      <div v-else-if="loadError && !tree" :class="$style.state">
        <span>{{ loadError }}</span>
        <UButton label="重试" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="load" />
      </div>

      <p v-else-if="!rows.length" :class="$style.state">暂无版本节点</p>

      <template v-else>
        <VersionGraph
          v-model:selected="selectedId"
          :versions="tree!.versions"
          :current-release-id="currentReleaseId"
          :min-height="200"
          :class="$style.graph"
        />

        <ol ref="treeScrollRef" :class="$style.tree" aria-label="版本树">
          <li
            v-for="row in rows"
            :key="row.item.node.id"
            :data-version-id="row.item.node.id"
            :class="[$style.row, row.item.stage === 'current' ? $style.rowCurrent : null, selectedId === row.item.node.id ? $style.rowSelected : null]"
            :style="{ '--depth': row.depth }"
          >
            <template v-if="row.depth > 0">
              <span
                v-for="level in row.depth - 1"
                :key="level"
                :class="$style.guide"
                :style="{ left: guideLeft(level) }"
                aria-hidden="true"
              ></span>
              <span
                :class="[$style.guide, row.isLast ? $style.guideLast : null]"
                :style="{ left: guideLeft(row.depth) }"
                aria-hidden="true"
              ></span>
              <span :class="$style.elbow" :style="{ left: guideLeft(row.depth) }" aria-hidden="true"></span>
            </template>
            <span :class="$style.identity" @click="selectedId = row.item.node.id">
              <i :class="[$style.dot, row.item.stage === 'current' ? $style.dotCurrent : null]" :style="{ background: toneColor(row) }" aria-hidden="true"></i>
              <span :class="$style.number">{{ row.item.node.version_number }}</span>
              <span :class="$style.stage">{{ stageText(row) }}</span>
              <span v-if="row.item.node.version_label" :class="$style.tag">{{ row.item.node.version_label }}</span>
              <span v-if="row.item.node.description" :class="$style.description" :title="row.item.node.description">{{ row.item.node.description }}</span>
            </span>

            <span :class="$style.actions">
              <template v-if="row.item.stage === 'draft'">
                <UButton
                  label="转为试跑"
                  color="primary"
                  variant="outline"
                  size="xs"
                  :loading="busyId === row.item.node.id"
                  :disabled="busyId !== null"
                  @click="requestTrial(row.item.node)"
                />
              </template>
              <template v-else-if="row.item.stage === 'trial'">
                <UButton label="转为发布" color="primary" variant="outline" size="xs" :disabled="busyId !== null" @click="requestReview(row.item.node)" />
                <UButton label="打开编辑器" color="neutral" variant="ghost" size="xs" @click="openEditor(row.item.node)" />
              </template>
              <template v-else>
                <UButton label="打开编辑器" color="neutral" variant="ghost" size="xs" @click="openEditor(row.item.node)" />
                <UButton label="数据映射" color="neutral" variant="ghost" size="xs" @click="openMapping(row.item.node)" />
              </template>
              <UDropdownMenu :items="menuItems(row)" :content="{ align: 'end' }" size="sm">
                <UButton
                  icon="i-lucide-ellipsis"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  square
                  :aria-label="`${row.item.node.version_number} 更多操作`"
                />
              </UDropdownMenu>
            </span>
          </li>
        </ol>
      </template>
    </template>
  </UModal>

  <CreateBranchModal
    v-model:source="creatingSource"
    :ontology-id="ontologyId"
    :recovery="creatingSource ? isRecovery(creatingSource) : false"
    @created="reload"
  />
  <TrialResultModal
    :run="trialRun"
    :gate-issues="gateIssues"
    :version-label="trialLabel"
    @update:run="closeTrial"
  />
  <ReleaseReviewModal
    :ontology-id="ontologyId"
    :node="reviewingNode"
    :current-version="currentNode?.version_number ?? null"
    @promoted="onPromoted"
    @repair="onRepair"
    @clear="reviewingNode = null"
  />
  <DeleteBranchModal
    v-model:node="deletingNode"
    :ontology-id="ontologyId"
    @deleted="onDeleted"
  />
</template>

<style module src="./index.module.css"></style>
