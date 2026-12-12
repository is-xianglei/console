<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@nuxt/ui/composables'
import {
  applyExplorationDraft,
  generateExplorationDocument,
  generateExplorationDraft,
  getExplorationDocument,
  getExplorationDraft,
  listExplorationDocuments,
  listExplorationDrafts,
} from '@/http/ontology/exploration'
import type {
  ExplorationDocument,
  ExplorationDocumentSummary,
  ExplorationDraft,
  ExplorationDraftSummary,
  ExplorationSessionDetail,
} from '@/interfaces/ontology/exploration'
import { formatDateTime } from '@/routes/ontology/datetime'
import { renderMarkdown } from '@/utils/markdown'
import DraftReview from './draft-review/index.vue'

defineOptions({ name: 'ExplorationDocumentPanel' })

const props = defineProps<{ detail: ExplorationSessionDetail }>()
const emit = defineEmits<{ applied: [] }>()
const router = useRouter()
const toast = useToast()
const documents = ref<ExplorationDocumentSummary[]>([])
const current = ref<ExplorationDocument | null>(null)
const selectedId = ref<number | null>(null)
const loading = ref(false)
const selecting = ref(false)
const error = ref('')
const generating = ref(false)
const generatingDraft = ref(false)
const confirmForce = ref(false)
const drafts = ref<ExplorationDraftSummary[]>([])
const draftsError = ref('')
const activeDraft = ref<ExplorationDraft | null>(null)
const reviewOpen = ref(false)
const reviewId = ref<number | null>(null)
const reviewLoading = ref(false)
const reviewError = ref('')
const applying = ref(false)
const active = ref(true)
let loadRequest = 0
let documentRequest = 0
let draftRequest = 0

const scope = computed(() => `${props.detail.ontology_id}/${props.detail.session_id}/${props.detail.context.id}`)
const html = computed(() => current.value ? renderMarkdown(current.value.markdown) : '')
const relatedDraft = computed(() => drafts.value.find((draft) => draft.document_id === current.value?.id))
const messageOf = (value: unknown): string => value instanceof Error ? value.message : '需求文档操作失败'

async function select(id: number) {
  const request = ++documentRequest
  selectedId.value = id
  selecting.value = true
  current.value = null
  error.value = ''
  try {
    const document = await getExplorationDocument(props.detail.ontology_id, props.detail.session_id, id)
    if (request === documentRequest) current.value = document
  } catch (value) {
    if (request === documentRequest) error.value = messageOf(value)
  } finally {
    if (request === documentRequest) selecting.value = false
  }
}

async function openDraft(id: number) {
  const request = ++draftRequest
  reviewOpen.value = true
  reviewId.value = id
  reviewLoading.value = true
  reviewError.value = ''
  activeDraft.value = null
  try {
    const draft = await getExplorationDraft(props.detail.ontology_id, props.detail.session_id, id)
    if (request === draftRequest) activeDraft.value = draft
  } catch (value) {
    if (request === draftRequest) reviewError.value = messageOf(value)
  } finally {
    if (request === draftRequest) reviewLoading.value = false
  }
}

function updateDrafts(items: ExplorationDraftSummary[]) {
  drafts.value = [...items].sort((left, right) => right.version - left.version)
  draftsError.value = ''
  if (!activeDraft.value) return
  const summary = items.find((item) => item.id === activeDraft.value?.id)
  if (summary) activeDraft.value = { ...activeDraft.value, ...summary }
  else reviewOpen.value = false
}

async function load(preferredId?: number) {
  const request = ++loadRequest
  loading.value = true
  error.value = ''
  const results = await Promise.allSettled([
    listExplorationDocuments(props.detail.ontology_id, props.detail.session_id),
    listExplorationDrafts(props.detail.ontology_id, props.detail.session_id),
  ])
  if (request !== loadRequest) return
  const [documentResult, draftResult] = results
  if (draftResult.status === 'fulfilled') updateDrafts(draftResult.value)
  else draftsError.value = `草稿记录加载失败：${messageOf(draftResult.reason)}`
  if (documentResult.status === 'fulfilled') {
    documents.value = [...documentResult.value].sort((left, right) => right.version - left.version)
    const preferred = preferredId ?? selectedId.value
    const target = documents.value.find((item) => item.id === preferred) ?? documents.value[0]
    if (target) await select(target.id)
    else {
      ++documentRequest
      selectedId.value = null
      current.value = null
      selecting.value = false
    }
  } else error.value = messageOf(documentResult.reason)
  if (request === loadRequest) loading.value = false
}

async function generate(force = false) {
  if (!props.detail.editable || generating.value) return
  if (!props.detail.readiness.ready && !force) {
    confirmForce.value = true
    return
  }
  const origin = scope.value
  generating.value = true
  try {
    const document = await generateExplorationDocument(props.detail.ontology_id, props.detail.session_id, { force })
    if (origin !== scope.value) return
    confirmForce.value = false
    await load(document.id)
    toast.add({ title: `已生成需求文档 v${document.version}`, color: 'success' })
  } catch (value) {
    if (origin === scope.value) toast.add({ title: messageOf(value), color: 'error' })
  } finally {
    if (origin === scope.value) generating.value = false
  }
}

async function generateDraft() {
  if (!props.detail.editable || generatingDraft.value || !current.value || current.value.stale) return
  const origin = scope.value
  generatingDraft.value = true
  try {
    const draft = await generateExplorationDraft(props.detail.ontology_id, props.detail.session_id, current.value.id)
    if (origin !== scope.value) return
    drafts.value = [draft, ...drafts.value.filter((item) => item.id !== draft.id)]
    draftsError.value = ''
    ++draftRequest
    activeDraft.value = draft
    reviewId.value = draft.id
    reviewError.value = ''
    reviewLoading.value = false
    reviewOpen.value = active.value
    toast.add({ title: `本体草稿 v${draft.version} 已生成，请审阅后应用`, color: 'success' })
  } catch (value) {
    if (origin === scope.value) toast.add({ title: messageOf(value), color: 'error' })
  } finally {
    if (origin === scope.value) generatingDraft.value = false
  }
}

async function applyDraft(id: number) {
  const draft = activeDraft.value
  if (!draft || draft.id !== id || draft.status !== 'pending' || draft.stale || applying.value || !props.detail.editable) return
  const origin = scope.value
  applying.value = true
  try {
    const applied = await applyExplorationDraft(props.detail.ontology_id, props.detail.session_id, draft.id)
    if (origin !== scope.value) return
    activeDraft.value = applied
    drafts.value = drafts.value.map((item) => item.id === applied.id ? applied : item)
    emit('applied')
    toast.add({
      title: `草稿 v${draft.version} 已应用到 ${props.detail.version_number}`,
      description: `写入了 ${applied.created_count} 项新元素`,
      color: 'success',
      actions: [{
        label: '打开图谱编辑器',
        onClick: () => void router.push({
          name: 'ontology-graph',
          params: { id: String(props.detail.ontology_id) },
          query: { versionId: String(applied.target_version_id) },
        }),
      }],
    })
  } catch (value) {
    if (origin === scope.value) toast.add({ title: messageOf(value), color: 'error' })
  } finally {
    if (origin === scope.value) applying.value = false
  }
}

function download() {
  if (!current.value) return
  const url = URL.createObjectURL(new Blob([current.value.markdown], { type: 'text/markdown;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${current.value.title.replace(/[/\\:*?"<>|]/g, '_') || '需求文档'}.md`
  anchor.click()
  URL.revokeObjectURL(url)
}

watch(() => props.detail, (next, previous) => {
  if (previous && (next.ontology_id !== previous.ontology_id || next.session_id !== previous.session_id || next.context.id !== previous.context.id)) {
    ++documentRequest
    ++draftRequest
    documents.value = []
    drafts.value = []
    current.value = null
    selectedId.value = null
    activeDraft.value = null
    reviewOpen.value = false
    confirmForce.value = false
    generating.value = false
    generatingDraft.value = false
    applying.value = false
  }
  void load()
}, { immediate: true })

onActivated(() => { active.value = true })
onDeactivated(() => {
  active.value = false
  reviewOpen.value = false
  confirmForce.value = false
})
</script>

<template>
  <section :class="$style.panel" aria-label="需求文档">
    <div :class="$style.layout">
      <aside :class="$style.history">
        <header :class="$style.historyHead">
          <h2>需求文档</h2>
          <p>历史版本 · 共 {{ documents.length }} 个</p>
        </header>
        <nav :class="$style.versions" aria-label="文档历史版本" :aria-busy="loading">
          <p v-if="loading && !documents.length" :class="$style.historyHint">加载中…</p>
          <p v-else-if="!documents.length" :class="$style.historyHint">还没有需求文档。点击「生成需求文档」开始创建。</p>
          <button
            v-for="document in documents" :key="document.id" type="button"
            :class="[$style.version, { [$style.versionOn]: selectedId === document.id }]"
            :aria-current="selectedId === document.id ? 'true' : undefined"
            @click="select(document.id)"
          >
            <span :class="$style.versionTitle">
              <UIcon name="i-lucide-file-text" />
              <span>v{{ document.version }}</span>
              <span v-if="document.stale" :class="$style.staleTag">已过期</span>
              <UIcon v-else-if="document.forced" name="i-lucide-triangle-alert" :class="$style.warn" aria-label="含兜底内容" />
            </span>
            <time :datetime="document.created_at ?? undefined">{{ formatDateTime(document.created_at) }}</time>
          </button>
        </nav>
      </aside>

      <div :class="$style.main">
        <header :class="$style.head">
          <h3 :title="current?.title">{{ current?.title || '选择一个版本预览' }}</h3>
          <div :class="$style.headActions">
            <UButton label="生成需求文档" icon="i-lucide-sparkles" size="xs" variant="soft"
              :loading="generating" :disabled="!detail.editable || generatingDraft" @click="generate(false)" />
            <UButton v-if="current" label=".md" icon="i-lucide-download" size="xs" color="neutral" variant="outline"
              aria-label="下载 Markdown 文档" @click="download" />
          </div>
        </header>

        <article :class="$style.preview" :aria-busy="loading || selecting">
          <div v-if="loading || selecting" :class="$style.state" role="status">
            <UIcon name="i-lucide-loader-circle" :class="$style.spin" />正在加载文档…
          </div>
          <div v-else-if="error" :class="$style.state" role="alert">
            <UIcon name="i-lucide-circle-alert" />
            <p>{{ error }}</p>
            <UButton label="重新加载" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="outline" @click="load()" />
          </div>
          <div v-else-if="current" class="md" v-html="html" />
          <UEmpty v-else variant="naked" title="还没有需求文档"
            :description="detail.readiness.ready ? '质量门已全部通过，可以生成需求文档。' : '通过对话完善业务场景，质量门通过后即可生成。'"
            :class="$style.empty">
            <template #leading><span :class="$style.emptyMark"><UIcon name="i-lucide-file-text" /></span></template>
          </UEmpty>
        </article>

        <footer v-if="current && !selecting && !error" :class="$style.footer">
          <p v-if="current.stale" :class="$style.notice">
            <UIcon name="i-lucide-clock" />当前文档已过期。画布内容已变化，请先生成新版需求文档。
          </p>
          <p v-else-if="current.forced" :class="$style.notice">
            <UIcon name="i-lucide-triangle-alert" />生成时质量门未全部通过，内容含兜底项，请重点审阅。
          </p>
          <div v-if="draftsError" :class="$style.draftError" role="alert">
            <span>{{ draftsError }}</span>
            <UButton label="重试" size="xs" color="neutral" variant="link" @click="load()" />
          </div>
          <div :class="$style.footerRow">
            <div :class="$style.binding">
              <span :class="$style.bindingName" :title="detail.ontology_name">写入本体：{{ detail.ontology_name }}</span>
              <UBadge color="primary" variant="subtle" size="sm" :label="`${detail.version_number} · 草稿版本`" />
            </div>
            <UButton label="生成本体模型" icon="i-lucide-wand-sparkles" size="xs"
              :loading="generatingDraft" :disabled="!detail.editable || current.stale || generating || loading" @click="generateDraft" />
          </div>
          <div :class="$style.footerNote">
            <p>基于当前文档的业务快照生成本体草稿，审阅并确认应用后写入绑定版本，试跑后发布生效。</p>
            <UButton v-if="relatedDraft" :label="`审阅草稿 v${relatedDraft.version}`" icon="i-lucide-git-pull-request"
              size="xs" color="neutral" variant="link" @click="openDraft(relatedDraft.id)" />
          </div>
        </footer>
      </div>
    </div>

    <DraftReview v-model:open="reviewOpen" :draft="activeDraft" :loading="reviewLoading" :error="reviewError"
      :applying="applying" :editable="detail.editable" :ontology-name="detail.ontology_name" :version-number="detail.version_number"
      @retry="reviewId !== null && openDraft(reviewId)" @apply="applyDraft" />

    <UModal v-model:open="confirmForce" title="质量门未通过" :dismissible="!generating" :close="!generating"
      :description="`还有 ${detail.readiness.blocking_count} 项阻塞，生成的文档会标记为兜底内容。`">
      <template #footer>
        <UButton label="取消" color="neutral" variant="outline" :disabled="generating" @click="confirmForce = false" />
        <UButton label="仍要生成" color="warning" :loading="generating" @click="generate(true)" />
      </template>
    </UModal>
  </section>
</template>

<style module src="./index.module.css"></style>
