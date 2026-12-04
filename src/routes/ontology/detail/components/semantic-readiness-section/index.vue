<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import type { SemanticOverview } from '@/interfaces/ontology/model'
import {
  canvasCountRows,
  consistencyView,
  documentStateView,
  normalizeSemanticOverview,
  structureCountRows,
} from '../versions-modal/semantic-readiness'

/** 发布前检查里的业务语义区块：需求文档状态、画布/结构计数、三面一致性。 */
defineOptions({ name: 'OntologySemanticReadinessSection' })

const props = defineProps<{
  overview: SemanticOverview
  /** 用于「去业务澄清补齐」跳转 */
  ontologyId: number
  versionId: number
}>()

const router = useRouter()

const normalized = computed(() => normalizeSemanticOverview(props.overview))
const consistency = computed(() => (normalized.value ? consistencyView(normalized.value) : null))
const document = computed(() => (normalized.value ? documentStateView(normalized.value) : null))
const canvasRows = computed(() => (normalized.value ? canvasCountRows(normalized.value) : []))
const structureRows = computed(() => (normalized.value ? structureCountRows(normalized.value) : []))

const needsClarification = computed(
  () =>
    consistency.value?.tone === 'diverged' ||
    document.value?.tone !== 'ok' ||
    (normalized.value?.structure_counts.object_types ?? 0) === 0,
)

/** 语义门禁「去业务澄清补齐」：带 ontologyId + versionId 打开绑定会话（E4）。 */
function goClarify() {
  void router.push({
    name: 'ontology-explore',
    query: {
      ontologyId: String(props.ontologyId),
      versionId: String(props.versionId),
    },
  })
}
</script>

<template>
  <section v-if="normalized && consistency && document" :class="$style.section" aria-label="业务语义">
    <div :class="$style.head">
      <h3 :class="$style.title">业务语义</h3>
      <span :class="$style.badge" :data-tone="consistency.tone">
        <UIcon :name="consistency.tone === 'consistent' ? 'i-lucide-check' : 'i-lucide-triangle-alert'" />
        {{ consistency.text }}
      </span>
      <UButton
        v-if="needsClarification"
        label="去业务澄清补齐"
        icon="i-lucide-messages-square"
        size="xs"
        color="neutral"
        variant="outline"
        :class="$style.fix"
        @click="goClarify"
      />
    </div>
    <div :class="$style.body">
      <p :class="$style.doc" :data-tone="document.tone">
        <UIcon name="i-lucide-file-text" :class="$style.docIcon" />
        <span>需求文档</span>
        <span>{{ document.text }}</span>
        <span v-if="!normalized.has_semantic_layer" :class="$style.docNote">该版本尚未沉淀业务语义层</span>
      </p>
      <div :class="$style.row">
        <span :class="$style.rowLabel">画布模型</span>
        <span v-for="row in canvasRows" :key="row.key" :class="$style.count">{{ row.label }} <b>{{ row.count }}</b></span>
      </div>
      <div :class="$style.row">
        <span :class="$style.rowLabel">本体结构</span>
        <span v-for="row in structureRows" :key="row.key" :class="$style.count">{{ row.label }} <b>{{ row.count }}</b></span>
      </div>
      <div v-if="consistency.details.length" :class="$style.details">
        <code v-for="item in consistency.details" :key="item.code" :class="$style.detail">{{ item.label }} ×{{ item.count }}</code>
      </div>
    </div>
  </section>
</template>

<style module src="./index.module.css"></style>
