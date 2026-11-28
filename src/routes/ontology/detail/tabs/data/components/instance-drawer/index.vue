<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as instancesApi from '@/http/ontology/instances'
import type { CatalogObjectType, InstanceFact, ObjectRow } from '@/interfaces/ontology/model'
import InstanceValue from '../instance-value/index.vue'
import { cellValue, hasMorePages, typeLabel, type DataColumn } from '../../instance-browser'
import {
  columnDisplayLabel,
  factValueText,
  formatInstanceDateTime,
  instanceFactBodyText,
  instanceFactKindLabel,
  instanceFactSourceLabel,
  instanceLabel,
  instanceSourceLabel,
} from '../../instance-format'

/** 实例详情：完整属性值 + 属性级事实历史（时间倒序，按页加载）。只读。 */
defineOptions({ name: 'InstanceDrawer' })

const props = defineProps<{
  ontologyId: string
  objectType: CatalogObjectType | null
  columns: DataColumn[]
  row: ObjectRow | null
}>()

const open = defineModel<boolean>('open', { required: true })

const FACTS_PAGE_SIZE = 20

const facts = ref<InstanceFact[]>([])
const factsLoading = ref(false)
const factsError = ref<string | null>(null)
const hasMore = ref(false)
let factsToken = 0

const title = computed(() => (props.row ? instanceLabel(props.row, props.objectType) : ''))
const description = computed(() => (props.objectType ? typeLabel(props.objectType) : '对象实例'))

async function loadFacts(reset: boolean) {
  const row = props.row
  if (!row) return
  const token = ++factsToken
  const offset = reset ? 0 : facts.value.length
  if (reset) {
    facts.value = []
    hasMore.value = false
  }
  factsLoading.value = true
  factsError.value = null
  try {
    const page = await instancesApi.getInstanceFacts(props.ontologyId, row.id, { limit: FACTS_PAGE_SIZE, offset })
    if (token !== factsToken) return
    facts.value = reset ? page : [...facts.value, ...page]
    hasMore.value = hasMorePages(page.length, FACTS_PAGE_SIZE)
  } catch (error) {
    if (token !== factsToken) return
    factsError.value = error instanceof Error ? error.message : '事实历史加载失败'
  } finally {
    if (token === factsToken) factsLoading.value = false
  }
}

// 换了实例就作废还在路上的请求，免得上一条实例的事实混进来
watch(() => (open.value ? props.row?.id : null), (id) => {
  if (id) void loadFacts(true)
  else factsToken += 1
}, { immediate: true })
</script>

<template>
  <USlideover v-model:open="open" :title="title" :description="description" :ui="{ content: 'max-w-lg', body: 'flex flex-col gap-6' }">
    <template #body>
      <template v-if="row">
        <section :class="$style.group">
          <h3 :class="$style.groupTitle">基本信息</h3>
          <dl :class="$style.rows">
            <div :class="$style.row">
              <dt>实例 ID</dt>
              <dd :class="$style.code">{{ row.id }}</dd>
            </div>
            <div :class="$style.row">
              <dt>外部 ID</dt>
              <dd :class="$style.code">{{ row.externalId || '—' }}</dd>
            </div>
            <div :class="$style.row">
              <dt>来源</dt>
              <dd>{{ instanceSourceLabel(row.source) }}</dd>
            </div>
            <div :class="$style.row">
              <dt>创建时间</dt>
              <dd :class="$style.time">{{ formatInstanceDateTime(row.createdAt) }}</dd>
            </div>
            <div :class="$style.row">
              <dt>更新时间</dt>
              <dd :class="$style.time">{{ formatInstanceDateTime(row.updatedAt) }}</dd>
            </div>
          </dl>
        </section>

        <section :class="$style.group">
          <h3 :class="$style.groupTitle">属性值</h3>
          <dl v-if="columns.length" :class="$style.rows">
            <div v-for="column in columns" :key="column.name" :class="[$style.row, $style.propertyRow]">
              <dt>
                {{ column.label }}
                <UTooltip v-if="column.computed" text="派生属性">
                  <UIcon name="i-lucide-sigma" :class="$style.marker" />
                </UTooltip>
                <span v-if="column.computed" class="sr-only">派生属性</span>
              </dt>
              <dd><InstanceValue :value="cellValue(row, column)" :type="column.type" wrap /></dd>
            </div>
          </dl>
          <p v-else :class="$style.hint">该类型没有属性</p>
        </section>

        <section :class="$style.group">
          <h3 :class="$style.groupTitle">事实历史</h3>
          <div v-if="factsLoading && !facts.length" :class="$style.skeletons">
            <USkeleton v-for="index in 3" :key="index" :class="$style.skeleton" />
          </div>
          <UAlert
            v-else-if="factsError && !facts.length"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            title="事实历史加载失败"
            :description="factsError"
            :actions="[{ label: '重试', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: () => loadFacts(true) }]"
          />
          <p v-else-if="!facts.length" :class="$style.hint">暂无事实记录</p>
          <template v-else>
            <ol :class="$style.facts">
              <li v-for="fact in facts" :key="fact.id" :class="$style.fact">
                <div :class="$style.factHead">
                  <span :class="$style.factKind">{{ instanceFactKindLabel(fact.kind) }}</span>
                  <time :class="$style.time" :datetime="fact.recordedAt">{{ formatInstanceDateTime(fact.recordedAt) }}</time>
                </div>
                <p :class="$style.factBody">
                  <template v-if="instanceFactBodyText(fact)">{{ instanceFactBodyText(fact) }}</template>
                  <template v-else>
                    <span :class="$style.factProperty" :title="fact.propertyName">{{ columnDisplayLabel(fact.propertyName, columns) }}</span>
                    →
                    {{ fact.present === false ? '已移除' : factValueText(fact.value) }}
                  </template>
                </p>
                <p :class="$style.factSource" :title="fact.source">{{ instanceFactSourceLabel(fact.source) }}</p>
              </li>
            </ol>
            <p v-if="factsError" :class="$style.inlineError" role="alert">{{ factsError }}</p>
            <UButton
              v-if="hasMore || factsError"
              :label="factsError ? '重试' : '加载更多'"
              :loading="factsLoading"
              color="neutral"
              variant="outline"
              block
              @click="loadFacts(false)"
            />
          </template>
        </section>
      </template>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
