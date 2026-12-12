<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ExplorationDraft } from '@/interfaces/ontology/exploration'
import { formatDateTime } from '@/routes/ontology/datetime'

defineOptions({ name: 'ExplorationDraftReview' })

const props = defineProps<{
  open: boolean
  draft: ExplorationDraft | null
  loading: boolean
  error: string
  applying: boolean
  editable: boolean
  ontologyName: string
  versionNumber: string
}>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  retry: []
  apply: [id: number]
}>()
const confirmOpen = ref(false)
const confirmedId = ref<number | null>(null)
const canApply = computed(() => props.editable && props.draft?.status === 'pending' && !props.draft.stale)
const title = computed(() => props.draft ? `本体草稿 v${props.draft.version}` : '本体草稿审阅')
const status = computed(() => {
  const draft = props.draft
  if (draft?.status === 'applied') return { label: '已应用', color: 'success' as const }
  if (draft?.status === 'discarded') return { label: '已废弃', color: 'neutral' as const }
  if (draft?.stale) return { label: '已过期', color: 'warning' as const }
  return { label: '待审阅', color: 'primary' as const }
})
const kindLabels: Record<string, string> = {
  object: '对象类型', object_type: '对象类型', object_types: '对象类型',
  link: '链接类型', link_type: '链接类型', link_types: '链接类型',
  action: '动作', actions: '动作', function: '函数', functions: '函数',
  sentinel: '哨兵', sentinels: '哨兵', rule: '规则', rules: '规则',
}
const groups = computed(() => {
  const grouped = new Map<string, ExplorationDraft['created_items']>()
  for (const item of props.draft?.created_items ?? []) {
    const key = kindLabels[item.kind] ?? item.kind
    grouped.set(key, [...(grouped.get(key) ?? []), item])
  }
  return [...grouped.entries()].map(([label, items]) => ({ label, items }))
})

function requestApply() {
  if (!canApply.value || !props.draft) return
  confirmedId.value = props.draft.id
  confirmOpen.value = true
}

function confirmApply() {
  if (!canApply.value || props.applying || !props.draft || confirmedId.value !== props.draft.id) return
  emit('apply', props.draft.id)
}

watch(() => [props.open, props.draft?.id, props.draft?.status, props.draft?.stale, props.editable], () => {
  if (!props.open || !canApply.value || confirmedId.value !== props.draft?.id) confirmOpen.value = false
})
</script>

<template>
  <USlideover :open="open" :title="title" :description="`写入本体：${ontologyName} · ${versionNumber}`"
    :dismissible="!applying" :close="!applying" :ui="{ content: $style.content, body: $style.body, footer: $style.footer }"
    @update:open="emit('update:open', $event)">
    <template #body>
      <div v-if="loading" :class="$style.state" role="status">
        <UIcon name="i-lucide-loader-circle" :class="$style.spin" />正在加载草稿…
      </div>
      <div v-else-if="error" :class="$style.state" role="alert">
        <UIcon name="i-lucide-circle-alert" />
        <p>{{ error }}</p>
        <UButton label="重新加载" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="outline" @click="emit('retry')" />
      </div>
      <template v-else-if="draft">
        <div :class="$style.meta">
          <UBadge :color="status.color" variant="subtle" :label="status.label" />
          <time :datetime="draft.created_at ?? undefined">{{ formatDateTime(draft.created_at) }}</time>
        </div>
        <p v-if="draft.stale && draft.status === 'pending'" :class="$style.notice">
          <UIcon name="i-lucide-clock" />画布已变化，该草稿已过期。请生成新版需求文档和本体草稿。
        </p>
        <div :class="$style.summary">
          <div><strong>{{ draft.created_count }}</strong><span>新增元素</span></div>
          <div><strong>{{ draft.skipped_count }}</strong><span>跳过</span></div>
          <div><strong>{{ draft.warning_count }}</strong><span>警告</span></div>
          <div><strong>{{ draft.conflict_count }}</strong><span>冲突</span></div>
        </div>

        <section v-if="draft.warnings.length || draft.conflicts.length" :class="$style.report">
          <h3><UIcon name="i-lucide-triangle-alert" />转化报告</h3>
          <ul>
            <li v-for="(conflict, index) in draft.conflicts" :key="`conflict-${index}`">
              <strong>{{ conflict.name || conflict.id }}</strong>：{{ conflict.reason }}
            </li>
            <li v-for="(warning, index) in draft.warnings" :key="`warning-${index}`">{{ warning }}</li>
          </ul>
        </section>

        <section v-for="group in groups" :key="group.label" :class="$style.section">
          <h3><UIcon name="i-lucide-box" />{{ group.label }}<span>{{ group.items.length }}</span></h3>
          <div :class="$style.items">
            <article v-for="(item, index) in group.items" :key="`${item.target_id}-${index}`" :class="$style.item">
              <UIcon name="i-lucide-plus" :class="$style.add" />
              <div><strong>{{ item.name }}</strong><p v-if="item.reason">{{ item.reason }}</p></div>
            </article>
          </div>
        </section>
        <p v-if="!groups.length" :class="$style.hint">该草稿没有新增元素。</p>

        <section v-if="draft.skipped_items.length" :class="$style.section">
          <h3><UIcon name="i-lucide-skip-forward" />跳过的元素<span>{{ draft.skipped_items.length }}</span></h3>
          <div :class="$style.items">
            <article v-for="(item, index) in draft.skipped_items" :key="`${item.source_kind}-${item.canvas_id}-${index}`" :class="$style.item">
              <UIcon name="i-lucide-minus" />
              <div><strong>{{ item.name }}</strong><p>{{ item.reason || '同名元素已存在，跳过写入' }}</p></div>
            </article>
          </div>
        </section>
      </template>
    </template>
    <template #footer>
      <template v-if="draft && !loading && !error">
        <p v-if="draft.status === 'applied'" :class="$style.applied"><UIcon name="i-lucide-circle-check" />已写入本体 {{ versionNumber }}</p>
        <p v-else :class="$style.hint">{{ draft.status === 'discarded' ? '该草稿已废弃，请重新生成。' : draft.stale ? '该草稿已过期，请重新生成。' : !editable ? '当前版本为只读，暂不可应用草稿。' : '请核对新增元素和转化报告，确认后写入绑定的草稿版本。' }}</p>
        <UButton v-if="canApply" label="应用到草稿版本" icon="i-lucide-git-merge" size="sm"
          :loading="applying" @click="requestApply" />
      </template>
      <UButton v-else label="关闭" color="neutral" variant="outline" size="sm" @click="emit('update:open', false)" />
    </template>
  </USlideover>

  <UModal v-model:open="confirmOpen" title="确认应用草稿" :dismissible="!applying" :close="!applying"
    :description="`草稿 v${draft?.version} 将写入本体「${ontologyName}」的 ${versionNumber}，共 ${draft?.created_count ?? 0} 项。同名已有元素会跳过。`">
    <template #footer>
      <UButton label="取消" color="neutral" variant="outline" :disabled="applying" @click="confirmOpen = false" />
      <UButton label="确认应用" :loading="applying" @click="confirmApply" />
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
