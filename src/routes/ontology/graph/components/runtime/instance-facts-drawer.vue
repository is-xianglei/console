<script setup lang="ts">
import { computed, nextTick, ref, useCssModule, watch, type ComponentPublicInstance } from 'vue'
import * as instancesApi from '@/http/ontology/instances'
import type { InstanceAsOf, InstanceFact } from '@/interfaces/ontology/model'
import { formatInstanceDateTime } from '@/routes/ontology/detail/tabs/data/instance-format'
import {
  causedByTitle,
  closeButton,
  datasetVersionLabel,
  datasetVersionTitle,
  derivedFromTitle,
  FACT_KIND_BADGE,
  factPropertyNames,
  factSourceMeta,
  factTimelineMark,
  factValueText,
  filterFacts,
  localMinuteNow,
  replayRows,
  resolveFactPointer,
  shortPointer,
} from './runtime-model'

defineOptions({ name: 'OntologyInstanceFactsDrawer' })

const props = defineProps<{ ontologyId: number; instanceId: string; instanceLabel: string }>()
const emit = defineEmits<{ close: [] }>()

/** 接口单次上限；参考一次取全量，这里取最近 200 条。 */
const FACT_LIMIT = 200

const styles = useCssModule()
const open = ref(true)
const facts = ref<InstanceFact[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const filterProp = ref('')
const highlightId = ref<number | null>(null)
let token = 0

const propNames = computed(() => factPropertyNames(facts.value))
const visible = computed(() => filterFacts(facts.value, filterProp.value))

async function load() {
  const current = ++token
  loading.value = true
  error.value = null
  facts.value = []
  highlightId.value = null
  try {
    const list = await instancesApi.getInstanceFacts(props.ontologyId, props.instanceId, { limit: FACT_LIMIT })
    if (current !== token) return
    facts.value = list
  } catch (cause) {
    if (current !== token) return
    error.value = cause instanceof Error ? cause.message : '加载失败'
  } finally {
    if (current === token) loading.value = false
  }
}

watch(() => props.instanceId, () => void load(), { immediate: true })

const factElements = new Map<number, Element>()
function bindFact(id: number, el: Element | ComponentPublicInstance | null) {
  if (el instanceof Element) factElements.set(id, el)
  else factElements.delete(id)
}

/** 指针指向本实例已加载的事实时，清掉属性筛选、高亮并滚过去。 */
async function jumpTo(pointer: string | number) {
  const id = resolveFactPointer(facts.value, pointer)
  if (id === null) return
  filterProp.value = ''
  highlightId.value = id
  await nextTick()
  factElements.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

const canJump = (pointer: string | number | null | undefined) => resolveFactPointer(facts.value, pointer) !== null

// ---------- 时态回放（参考 InstanceFactsDrawer.tsx:96-113,264-327）
/** datetime-local 的值，本地时间到分钟。 */
const replayAt = ref('')
const replay = ref<InstanceAsOf | null>(null)
const replayLoading = ref(false)
const replayError = ref<string | null>(null)

async function doReplay() {
  if (!replayAt.value || replayLoading.value) return
  const at = new Date(replayAt.value)
  if (Number.isNaN(at.getTime())) return
  replayLoading.value = true
  replayError.value = null
  try {
    replay.value = await instancesApi.getInstanceAsOf(props.ontologyId, props.instanceId, at.toISOString())
  } catch (cause) {
    replayError.value = cause instanceof Error ? cause.message : '回放失败'
  } finally {
    replayLoading.value = false
  }
}

watch(
  () => props.instanceId,
  () => {
    replay.value = null
    replayError.value = null
  },
)
</script>

<template>
  <USlideover
    v-model:open="open"
    title="属性溯源"
    :description="instanceLabel"
    side="right"
    :close="closeButton('关闭属性溯源')"
    :ui="{ content: 'sm:max-w-md', body: 'p-0 sm:p-0 overflow-hidden flex flex-col' }"
    @update:open="(value) => { if (!value) emit('close') }"
  >
    <template #body>
      <div v-if="propNames.length > 1" :class="styles.factFilters">
        <UButton label="全部" size="xs" :color="filterProp ? 'neutral' : 'primary'" :variant="filterProp ? 'outline' : 'soft'" @click="filterProp = ''" />
        <UButton
          v-for="name in propNames"
          :key="name"
          :label="name"
          size="xs"
          :class="styles.code"
          :color="filterProp === name ? 'primary' : 'neutral'"
          :variant="filterProp === name ? 'soft' : 'outline'"
          @click="filterProp = name"
        />
      </div>

      <div :class="styles.factScroll">
        <p v-if="loading" :class="styles.empty">正在加载</p>
        <p v-else-if="error" :class="styles.error">{{ error }}</p>
        <p v-else-if="visible.length === 0" :class="styles.empty">还没有事实记录</p>

        <ol v-else :class="styles.timeline">
          <li v-for="fact in visible" :key="fact.id" :ref="(el) => bindFact(fact.id, el)" :class="styles.fact">
            <span :class="styles.factDot" :data-tone="factTimelineMark(fact).tone" :title="factTimelineMark(fact).label" />
            <span class="sr-only">{{ factTimelineMark(fact).label }}</span>
            <div :class="styles.factCard" :data-kind="fact.kind" :data-highlight="highlightId === fact.id ? 'true' : undefined">
              <div :class="styles.factHead">
                <span :class="styles.factProp">{{ fact.property_name }}</span>
                <span :class="styles.factEq">=</span>
                <span
                  :class="styles.factValue"
                  :data-removed="fact.present === false ? 'true' : undefined"
                  :title="fact.present === false ? '该属性已从对象中删除' : factValueText(fact.value)"
                >{{ fact.present === false ? '（已删除）' : factValueText(fact.value) }}</span>
                <UBadge
                  v-if="FACT_KIND_BADGE[fact.kind]"
                  :label="FACT_KIND_BADGE[fact.kind]!.label"
                  :color="FACT_KIND_BADGE[fact.kind]!.tone"
                  :title="FACT_KIND_BADGE[fact.kind]!.title"
                  variant="subtle"
                  size="xs"
                />
              </div>
              <div :class="styles.factMeta">
                <UIcon :name="factSourceMeta(fact.source).icon" :class="[styles.icon, styles.tone]" :data-tone="factSourceMeta(fact.source).tone" />
                <span :class="[styles.truncate, styles.factSource]" :title="fact.source">{{ factSourceMeta(fact.source).label }}</span>
                <span v-if="fact.actor_id" :class="styles.factChip" :title="`操作者：${fact.actor_id}`">
                  <UIcon name="i-lucide-user" :class="styles.icon" />{{ fact.actor_id }}
                </span>
                <span v-if="fact.source_dataset_version_id" :class="styles.factChip" :title="datasetVersionTitle(fact)">
                  <UIcon name="i-lucide-database" :class="styles.icon" />{{ datasetVersionLabel(fact) }}
                </span>
                <button
                  v-if="fact.derived_from?.length"
                  type="button"
                  :class="styles.factChip"
                  :title="derivedFromTitle(fact.derived_from)"
                  @click="jumpTo(fact.derived_from[0]!)"
                >
                  <UIcon name="i-lucide-arrow-left" :class="styles.icon" />{{ fact.derived_from.length }} 条输入
                </button>
                <button
                  v-if="fact.caused_by"
                  type="button"
                  :class="styles.factChip"
                  :title="causedByTitle(fact.caused_by, canJump(fact.caused_by))"
                  @click="jumpTo(fact.caused_by)"
                >
                  因 {{ shortPointer(fact.caused_by) }}
                </button>
                <button
                  v-if="fact.supersedes_id"
                  type="button"
                  :class="styles.factChip"
                  :title="`替代旧事实 ${fact.supersedes_id}（点击跳转）`"
                  @click="jumpTo(fact.supersedes_id)"
                >
                  <UIcon name="i-lucide-corner-right-up" :class="styles.icon" />覆盖
                </button>
                <time :class="styles.factTime" :datetime="fact.recorded_at">{{ formatInstanceDateTime(fact.recorded_at) }}</time>
              </div>
            </div>
          </li>
        </ol>
      </div>

      <div :class="styles.replay">
        <div :class="styles.replayRow">
          <UIcon name="i-lucide-undo-2" :class="[styles.icon, styles.tone]" data-tone="primary" />
          <span :class="styles.replayLabel">时态回放</span>
          <UInput v-model="replayAt" type="datetime-local" size="xs" aria-label="回放时刻" :class="styles.grow" />
          <UButton label="现在" size="xs" color="neutral" variant="ghost" @click="replayAt = localMinuteNow()" />
          <UButton label="回放" size="xs" color="primary" variant="soft" :loading="replayLoading" :disabled="!replayAt" @click="doReplay" />
          <UButton v-if="replay" label="清除" size="xs" color="neutral" variant="ghost" @click="replay = null" />
        </div>
        <p v-if="replayError" :class="styles.error">{{ replayError }}</p>
        <div v-if="replay" :class="styles.replayResult">
          <div :class="styles.replayHead">
            <UIcon v-if="replay.exists" name="i-lucide-clock" :class="[styles.icon, styles.tone]" data-tone="primary" />
            <UIcon v-else name="i-lucide-trash-2" :class="[styles.icon, styles.tone]" data-tone="error" />
            <span>{{ formatInstanceDateTime(replay.as_of) }} 时刻{{ replay.exists ? '的世界' : '——实例已被删除' }}</span>
            <span :class="styles.replayCount">{{ replay.total_facts }} 条事实 ≤ T</span>
          </div>
          <div v-if="replay.exists" :class="styles.replayList">
            <div v-for="row in replayRows(replay)" :key="`${row.derived}:${row.name}`" :class="styles.replayLine">
              <span :class="[styles.replayKey, row.derived && styles.replayDerived]">{{ row.name }}</span>
              <span :class="styles.replayEq">=</span>
              <span :class="[styles.truncate, styles.replayValue]" :title="row.value">{{ row.value }}</span>
              <UBadge v-if="row.derived" label="派生" color="primary" variant="subtle" size="xs" />
            </div>
            <p v-if="replayRows(replay).length === 0" :class="styles.replayEmpty">该时刻还没有任何属性事实</p>
          </div>
        </div>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./runtime.module.css"></style>
