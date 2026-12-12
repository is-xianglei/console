<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import * as versionsApi from '@/http/ontology/versions'
import { ApiError } from '@/http'
import type { TrialRun, VersionNode, VersionTree } from '@/interfaces/ontology/model'
import {
  VERSION_STAGE_COLOR,
  VERSION_STAGE_LABEL,
  buildVersionForest,
  promotedTargets,
  promotedTooltip,
  recoverySourceVersion,
  type VersionTreeItem,
} from '@/routes/ontology/detail/components/version-tree'
import VersionGraph from '@/routes/ontology/detail/components/version-graph/index.vue'
import VersionLegend from '@/routes/ontology/detail/components/version-graph/legend.vue'
import CreateBranchModal from './components/create-branch-modal/index.vue'
import DeleteBranchModal from './components/delete-branch-modal/index.vue'
import ReleaseReviewModal from './components/release-review-modal/index.vue'
import TrialResultModal from './components/trial-result-modal/index.vue'
import { issueMessages } from './trial-plan'

/** 历史版本弹窗（标题照参考叫「本体版本演进」）：版本树（按 parent 缩进）+ 分支流转操作 + 试跑结果 / 发布前检查等子弹窗。操作结果用顶部常驻提示条反馈（照参考 VersionsTab）。 */
defineOptions({ name: 'OntologyVersionsModal' })

const props = defineProps<{
  ontologyId: number
  /** 打开时定位到的版本（从总览的版本演化图跳过来） */
  focusVersionId?: number | null
}>()
const emit = defineEmits<{ changed: [] }>()
const open = defineModel<boolean>('open', { default: false })

const router = useRouter()
const toast = useToast()
const actionButtonUi = { leadingIcon: 'size-3.5', label: 'whitespace-nowrap' }

const tree = ref<VersionTree | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
let requestSeq = 0
/** 上次滚到底时的版本数：只在版本数变化时滚到最新一行，同样数量的刷新不打断手动滚动（照参考 VersionsTab）。 */
let scrolledCount: number | null = null

const treeScrollRef = ref<HTMLElement | null>(null)
/** 图和列表共用的选中版本：点图里的节点定位到列表行；点列表里的版本号直接打开编辑器 */
const selectedId = ref<number | null>(null)

function rowElement(id: number): HTMLElement | null {
  return treeScrollRef.value?.querySelector<HTMLElement>(`[data-version-id="${id}"]`) ?? null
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
    const countChanged = scrolledCount !== value.versions.length
    scrolledCount = value.versions.length
    const focus = props.focusVersionId
    // 深链定位只在打开时用一次，之后的刷新不再把选中拉回去
    if (focus && countChanged && value.versions.some((node) => node.id === focus)) {
      selectedId.value = focus
      return
    }
    if (selectedId.value && !value.versions.some((node) => node.id === selectedId.value)) selectedId.value = null
    if (!countChanged) return
    // 最新版本在树的最下面
    await nextTick()
    treeScrollRef.value?.lastElementChild?.scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (seq !== requestSeq) return
    loadError.value = error instanceof Error && error.message ? error.message : '操作失败'
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

/** 写操作之后：树刷新 + 通知外壳更新版本徽章与待审批数。 */
async function reload() {
  await load()
  emit('changed')
}

const currentReleaseId = computed(() => tree.value?.current_release_id ?? null)
const currentNode = computed(() => tree.value?.versions.find((node) => node.id === currentReleaseId.value) ?? null)

interface Row {
  item: VersionTreeItem
  depth: number
  /** 同一父版本下是不是最后一个，决定缩进线画成 └ 还是 ├ */
  isLast: boolean
  isLeaf: boolean
  /** 从历史发布恢复的草稿：来源发布版号 */
  recoveryFrom: string | null
}

const rows = computed<Row[]>(() => {
  const versions = tree.value?.versions ?? []
  const byId = new Map(versions.map((node) => [node.id, node]))
  const forest = buildVersionForest(versions, currentReleaseId.value)
  const flat: Row[] = []
  const walk = (items: VersionTreeItem[], depth: number) => {
    items.forEach((item, index) => {
      flat.push({
        item,
        depth,
        isLast: index === items.length - 1,
        isLeaf: item.children.length === 0,
        recoveryFrom: recoverySourceVersion(item.node, byId),
      })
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
  return VERSION_STAGE_LABEL[row.item.stage]
}

function stageColor(row: Row): string {
  return VERSION_STAGE_COLOR[row.item.stage]
}

/** 已发布的分支晋升成的发布版号：放进悬停提示和读屏文字，状态字仍叫「已发布的分支」。 */
function promotedTo(row: Row): string | null {
  return row.item.stage === 'merged' ? promoted.value.get(row.item.node.id) ?? null : null
}

// ===== 操作反馈：顶部常驻提示条，下一次操作的结果替换上一次 =====
interface Notice {
  tone: 'success' | 'error'
  text: string
}
const notice = ref<Notice | null>(null)

// ===== 分支操作 =====
const busyId = ref<number | null>(null)

const creatingSource = ref<VersionNode | null>(null)
const trialRun = ref<TrialRun | null>(null)
/** 最近一次转为试跑的版本：「打开试跑图谱」找不到版本时兜底用 */
const trialNode = ref<VersionNode | null>(null)
/** 试跑门禁（409）没过的问题，常驻在弹窗顶部，直到该版本试跑通过、被删除或弹窗关闭 */
const gateIssues = ref<Array<{ message: string; code?: string }>>([])
const gateVersionId = ref<number | null>(null)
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

/** 草稿行的在线配置：绑定这个编辑中草稿进入业务澄清工作台（D7 合并入口）。 */
function openExplore(node: VersionNode) {
  void router.push({
    name: 'ontology-explore',
    query: { ontologyId: String(props.ontologyId), versionId: String(node.id) },
  })
}

function requestTrial(node: VersionNode) {
  void runTrial(node)
}

async function runTrial(node: VersionNode) {
  if (busyId.value) return
  busyId.value = node.id
  trialNode.value = node
  try {
    const run = await versionsApi.runTrial(props.ontologyId, node.id)
    gateIssues.value = []
    gateVersionId.value = null
    trialRun.value = run
    notice.value = run.status === 'passed'
      ? { tone: 'success', text: '草稿已进入试跑态：快照冻结，真实数据仅写入隔离空间。' }
      : { tone: 'error', text: '试跑未通过，请根据错误修正结构或映射。' }
    await reload()
  } catch (error) {
    const issues = error instanceof ApiError ? issueMessages(error.details.errors) : []
    gateIssues.value = issues
    gateVersionId.value = node.id
    notice.value = {
      tone: 'error',
      text: issues.length
        ? `暂时不能进入试跑态：仍有 ${issues.length} 项试跑门禁条件未满足。`
        : error instanceof Error ? error.message : '操作失败',
    }
  } finally {
    busyId.value = null
  }
}

function closeTrial() {
  trialRun.value = null
  trialNode.value = null
}

/** 门禁红框里的「完善映射」：去没过门禁的那个草稿的映射工作台。 */
function openGateMapping() {
  const node = tree.value?.versions.find((item) => item.id === gateVersionId.value)
  if (node) openMapping(node)
}

async function onCreated(node: VersionNode) {
  const recovery = creatingSource.value ? isRecovery(creatingSource.value) : false
  notice.value = {
    tone: 'success',
    text: recovery
      ? `${node.version_number} 已创建为恢复草稿；正式环境未改变，请先完成隔离试跑。`
      : `${node.version_number} 已从完整快照创建，可直接点击节点进入编辑。`,
  }
  await reload()
}

function openTrialGraph() {
  const node = tree.value?.versions.find((item) => item.id === trialRun.value?.version_id) ?? trialNode.value
  if (node) openEditor(node)
}

function requestReview(node: VersionNode) {
  reviewingNode.value = node
}

async function onPromoted(release: VersionNode) {
  reviewingNode.value = null
  notice.value = { tone: 'success', text: `${release.version_number} 已发布并成为唯一运行版本。` }
  await reload()
}

function onPromoteFailed(text: string) {
  notice.value = { tone: 'error', text }
}

async function onRepair(draft: VersionNode) {
  reviewingNode.value = null
  toast.add({ title: `${draft.version_number} 已创建，补齐问题后重新试跑`, color: 'success', icon: 'i-lucide-git-branch' })
  await reload()
  openMapping(draft)
}

async function onDeleted(node: VersionNode) {
  if (gateVersionId.value === node.id) {
    gateIssues.value = []
    gateVersionId.value = null
  }
  notice.value = { tone: 'success', text: `${node.version_number} 已删除。版本编号不会被复用。` }
  await reload()
}

// 放在弹窗状态声明之后：immediate 回调会立即访问这些 ref
watch(open, (value) => {
  if (!value) {
    selectedId.value = null
    notice.value = null
    gateIssues.value = []
    gateVersionId.value = null
    scrolledCount = null
    return
  }
  void load()
}, { immediate: true })

interface MenuItem {
  label: string
  icon: string
  disabled?: boolean
  /** 悬停提示（置灰原因） */
  tip?: string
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
      label: row.isLeaf ? '删除此分支' : '删除此分支（非叶子）',
      icon: 'i-lucide-trash-2',
      disabled: !row.isLeaf,
      tip: row.isLeaf ? undefined : '该版本下仍有分支，只有叶子节点可以删除',
      onSelect: () => { deletingNode.value = node },
    })
  }
  return items
}

</script>

<template>
  <UModal
    v-model:open="open"
    title="本体版本演进"
    :ui="{
      content: 'sm:max-w-[64rem] h-[86dvh]',
      body: 'flex min-h-0 flex-1 flex-col gap-3 overflow-hidden',
      header: 'gap-3',
      wrapper: 'flex min-w-0 flex-1',
      title: 'flex min-w-0 flex-1 items-center',
    }"
  >
    <!-- 标题槽位里带上当前发布与三段流转，关掉内置标题后仍保留右上角的关闭按钮 -->
    <template #title>
      <div :class="$style.header">
        <span :class="$style.title">本体版本演进</span>
        <div :class="$style.headerMeta">
          <span :class="$style.currentRelease">
            <UIcon name="i-lucide-shield-check" :class="$style.currentReleaseIcon" aria-hidden="true" />
            当前正式运行：<b>{{ currentNode?.version_number ?? '未发布' }}</b>
          </span>
          <span :class="$style.flow" aria-label="版本状态递进关系：草稿态、试跑态、发布态">
            <span :class="$style.flowStep" data-tone="draft">草稿态</span>
            <UIcon name="i-lucide-arrow-right" :class="$style.flowArrow" />
            <span :class="$style.flowStep" data-tone="trial">试跑态</span>
            <UIcon name="i-lucide-arrow-right" :class="$style.flowArrow" />
            <span :class="$style.flowStep" data-tone="release">发布态</span>
          </span>
        </div>
      </div>
    </template>

    <template #body>
      <UAlert
        v-if="notice"
        :title="notice.text"
        :color="notice.tone"
        variant="subtle"
        :icon="notice.tone === 'success' ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
        role="status"
        aria-live="polite"
        :class="$style.pinned"
      />

      <UAlert
        v-if="gateIssues.length"
        title="草稿尚未满足转为试跑态的硬性条件"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        orientation="horizontal"
        role="alert"
        :actions="[{ label: '完善映射', icon: 'i-lucide-database', color: 'error', variant: 'outline', size: 'sm', onClick: openGateMapping }]"
        :class="$style.pinned"
      >
        <template #description>
          <ul :class="$style.gateList">
            <li v-for="(item, index) in gateIssues" :key="`${item.code ?? ''}-${index}`">• {{ item.message }}</li>
          </ul>
        </template>
      </UAlert>

      <div :class="$style.scroller">
        <div v-if="loading && !tree" :class="$style.loading" aria-busy="true">
          <USkeleton v-for="index in 4" :key="index" :class="$style.skeleton" />
        </div>

        <div v-else-if="loadError && !tree" :class="$style.state">
          <span>版本树加载失败：{{ loadError }}</span>
          <UButton label="重新加载" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="sm" @click="load" />
        </div>

        <p v-else-if="!rows.length" :class="$style.state">暂无版本节点</p>

        <template v-else>
          <div :class="$style.treeHead">
            <span :class="$style.treeTitle">版本树 · 共 {{ tree!.versions.length }} 个版本</span>
            <span v-if="currentNode" :class="$style.treeCurrent">当前 {{ currentNode.version_number }}</span>
          </div>
          <VersionLegend scheme="versions" />
          <VersionGraph
            v-model:selected="selectedId"
            :versions="tree!.versions"
            :current-release-id="currentReleaseId"
            scheme="versions"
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
              <!-- 同参考项目：点版本即打开编辑器，草稿可直接编辑，其余版本只读 -->
              <button
                type="button"
                :class="$style.identity"
                :aria-label="`打开 ${row.item.node.version_number} ${stageText(row)}`"
                @click="openEditor(row.item.node)"
              >
                <i :class="[$style.dot, row.item.stage === 'current' ? $style.dotCurrent : null]" :style="{ background: stageColor(row) }" aria-hidden="true"></i>
                <span :class="$style.number">{{ row.item.node.version_number }}</span>
                <UTooltip v-if="promotedTo(row)" :text="promotedTooltip(row.item.stage, promotedTo(row)) ?? ''">
                  <span :class="$style.stage" :style="{ color: stageColor(row) }">
                    {{ stageText(row) }}<span class="sr-only">（已发布为 {{ promotedTo(row) }}）</span>
                  </span>
                </UTooltip>
                <span v-else :class="$style.stage" :style="{ color: stageColor(row) }">{{ stageText(row) }}</span>
                <span v-if="row.item.node.version_label" :class="$style.tag" :title="`自定义分支标签：${row.item.node.version_label}`">
                  <UIcon name="i-lucide-bookmark" :class="$style.tagIcon" aria-hidden="true" />
                  <span :class="$style.tagText">{{ row.item.node.version_label }}</span>
                </span>
                <UTooltip v-if="row.recoveryFrom" :text="`从历史发布 ${row.recoveryFrom} 创建的恢复草稿，验证与试跑均以当前发布为基线`">
                  <span :class="$style.recovery">
                    <UIcon name="i-lucide-history" aria-hidden="true" />
                    <span class="sr-only">恢复自 {{ row.recoveryFrom }}</span>
                  </span>
                </UTooltip>
                <span v-if="row.item.node.description" :class="$style.description" :title="row.item.node.description">{{ row.item.node.description }}</span>
              </button>

              <span :class="$style.actions">
                <template v-if="row.item.stage === 'draft'">
                  <UButton
                    label="在线配置"
                    icon="i-lucide-sliders-horizontal"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    :class="[$style.actionButton, $style.secondaryAction]"
                    :ui="actionButtonUi"
                    @click="openExplore(row.item.node)"
                  />
                  <UButton
                    label="开始试跑"
                    icon="i-lucide-play"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    :class="[$style.actionButton, $style.secondaryAction]"
                    :ui="actionButtonUi"
                    :loading="busyId === row.item.node.id"
                    :disabled="busyId !== null"
                    @click="requestTrial(row.item.node)"
                  />
                </template>
                <template v-else-if="row.item.stage === 'trial'">
                  <UButton
                    label="发布版本"
                    icon="i-lucide-upload"
                    color="primary"
                    variant="soft"
                    size="xs"
                    :class="$style.actionButton"
                    :ui="actionButtonUi"
                    :disabled="busyId !== null"
                    @click="requestReview(row.item.node)"
                  />
                </template>
                <template v-if="row.item.stage !== 'draft'">
                  <UButton
                    label="打开编辑器"
                    icon="i-lucide-box"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    :class="[$style.actionButton, $style.secondaryAction]"
                    :ui="actionButtonUi"
                    @click="openEditor(row.item.node)"
                  />
                  <UButton
                    label="数据映射"
                    icon="i-lucide-git-compare-arrows"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    :class="[$style.actionButton, $style.secondaryAction]"
                    :ui="actionButtonUi"
                    @click="openMapping(row.item.node)"
                  />
                </template>
                <UDropdownMenu :items="menuItems(row)" :content="{ align: 'end' }" size="sm">
                  <template #item-label="{ item }">
                    <span :title="item.tip">{{ item.label }}</span>
                  </template>
                  <UButton
                    icon="i-lucide-ellipsis"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    square
                    :class="[$style.actionButton, $style.moreAction]"
                    :ui="actionButtonUi"
                    :aria-label="`${row.item.node.version_number} 更多操作`"
                  />
                </UDropdownMenu>
              </span>
            </li>
          </ol>
        </template>
      </div>
    </template>
  </UModal>

  <CreateBranchModal
    v-model:source="creatingSource"
    :ontology-id="ontologyId"
    :recovery="creatingSource ? isRecovery(creatingSource) : false"
    :current-release-id="currentReleaseId"
    @created="onCreated"
  />
  <TrialResultModal
    :run="trialRun"
    @update:run="closeTrial"
    @graph="openTrialGraph"
  />
  <ReleaseReviewModal
    :ontology-id="ontologyId"
    :node="reviewingNode"
    @promoted="onPromoted"
    @failed="onPromoteFailed"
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
