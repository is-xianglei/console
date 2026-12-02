<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { getSessionList } from '@/http/console'
import * as workspaceApi from '@/http/ontology/workspace'
import type { BusinessModelSnapshot } from '@/interfaces/ontology/model'
import {
  BUSINESS_MODEL_SECTIONS,
  businessCatalog,
  businessDetailRows,
  businessElementName,
  type BusinessModelKey,
} from '../../business-model'

defineOptions({ name: 'OntologyStructureBusinessModelModal' })

const props = defineProps<{ ontologyId: number }>()

const open = defineModel<boolean>('open', { default: false })

const loading = ref(false)
const loaded = ref(false)
const loadError = ref<string | null>(null)
const snapshot = shallowRef<BusinessModelSnapshot | null>(null)
const selected = ref<{ key: BusinessModelKey; id: string } | null>(null)
/** 沉淀这份画布的业务澄清会话标题；会话列表里找不到时不显示来源（照参考）。 */
const sourceTitle = ref<string | null>(null)

const catalog = computed(() => businessCatalog(snapshot.value?.canvas))
const totalModels = computed(() => catalog.value.reduce((sum, group) => sum + group.elements.length, 0))

const detail = computed(() => {
  const value = selected.value
  const canvas = snapshot.value?.canvas
  if (!value || !canvas) return null
  const group = catalog.value.find((item) => item.section.key === value.key)
  const element = group?.elements.find((item) => item.id === value.id)
  if (!group || !element) return null
  return {
    section: group.section,
    name: businessElementName(element),
    description: element.description,
    rows: businessDetailRows(canvas, value.key, value.id),
  }
})

let requestId = 0

/**
 * 每次打开都重新取数（照参考）：已有数据时后台刷新、不换成骨架；
 * 原选中项还在就保留，否则选第一个。
 */
async function load() {
  const token = ++requestId
  const silent = loaded.value && loadError.value === null
  if (!silent) loading.value = true
  loadError.value = null
  try {
    const next = await workspaceApi.getBusinessModel(props.ontologyId)
    if (token !== requestId) return
    snapshot.value = next
    loaded.value = true
    const current = selected.value
    const stillValid = current && catalog.value.some((group) =>
      group.section.key === current.key && group.elements.some((element) => element.id === current.id))
    if (!stillValid) {
      const first = catalog.value[0]
      selected.value = first ? { key: first.section.key, id: first.elements[0].id } : null
    }
    void loadSource(token, next?.session_id ?? null)
  } catch (error) {
    if (token !== requestId) return
    loadError.value = error instanceof Error ? error.message : ''
  } finally {
    if (token === requestId) loading.value = false
  }
}

/** 来源会话标题只是展示，取不到不影响弹窗。 */
async function loadSource(token: number, sessionId: number | null) {
  if (sessionId == null) {
    sourceTitle.value = null
    return
  }
  try {
    const sessions = await getSessionList()
    if (token !== requestId) return
    const session = sessions.find((item) => item.id === sessionId)
    sourceTitle.value = session ? session.title || '未命名会话' : null
  } catch {
    if (token === requestId) sourceTitle.value = null
  }
}

watch(open, (isOpen) => {
  if (isOpen) void load()
}, { immediate: true })

const sectionIcon = (key: BusinessModelKey) => BUSINESS_MODEL_SECTIONS.find((item) => item.key === key)?.icon
</script>

<template>
  <UModal v-model:open="open" title="业务模型" :ui="{ content: $style.content }">
    <template #content>
      <div :class="$style.shell">
        <aside :class="$style.aside">
          <div :class="$style.asideHead">
            <span>业务模型</span>
            <span v-if="totalModels" :class="$style.asideCount">共 {{ totalModels }} 个</span>
          </div>
          <nav :class="$style.catalog" aria-label="业务模型目录">
            <div v-for="group in catalog" :key="group.section.key" :class="$style.group">
              <div :class="$style.groupTitle">
                <UIcon :name="group.section.icon" :class="$style.groupIcon" />
                <span>{{ group.section.label }}</span>
                <span :class="$style.count">{{ group.elements.length }}</span>
              </div>
              <button
                v-for="element in group.elements"
                :key="element.id"
                type="button"
                :class="[$style.item, { [$style.itemActive]: selected?.key === group.section.key && selected.id === element.id }]"
                :aria-current="selected?.key === group.section.key && selected.id === element.id ? 'true' : undefined"
                :title="businessElementName(element)"
                @click="selected = { key: group.section.key, id: element.id }"
              >
                {{ businessElementName(element) }}
              </button>
            </div>
            <p v-if="!loading && !catalog.length" :class="$style.catalogHint">暂无可展示的业务模型。</p>
          </nav>
        </aside>

        <div :class="$style.main">
          <header :class="$style.mainHead">
            <span :class="$style.source">{{ sourceTitle !== null ? `来源：业务澄清会话「${sourceTitle}」` : '业务模型' }}</span>
            <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭业务模型" @click="open = false" />
          </header>

          <div v-if="loading" :class="$style.state" aria-busy="true">
            <span class="sr-only">正在读取业务澄清沉淀的模型…</span>
            <USkeleton v-for="n in 6" :key="n" :class="$style.skeletonLine" />
          </div>

          <UEmpty
            v-else-if="loadError !== null"
            :class="$style.empty"
            variant="naked"
            icon="i-lucide-circle-alert"
            title="业务模型读取失败"
            :description="loadError || undefined"
          >
            <template #actions>
              <UButton icon="i-lucide-refresh-cw" label="重新加载" color="neutral" variant="outline" @click="load" />
            </template>
          </UEmpty>

          <UEmpty v-else-if="!catalog.length" :class="$style.empty" variant="naked" icon="i-lucide-circle-help" title="当前本体没有关联的业务模型" />

          <article v-else-if="detail" :class="$style.detail" :aria-label="`${detail.section.label}详情`">
            <header :class="$style.detailHead">
              <span :class="$style.detailIcon">
                <UIcon :name="sectionIcon(detail.section.key) ?? 'i-lucide-box'" />
              </span>
              <div :class="$style.detailText">
                <h3 :class="$style.detailTitle" :title="detail.name">{{ detail.name }}</h3>
                <p :class="$style.detailMeta">{{ detail.section.label }}</p>
              </div>
            </header>
            <p v-if="detail.description" :class="$style.description">{{ detail.description }}</p>
            <dl v-if="detail.rows.length" :class="$style.rows">
              <div v-for="row in detail.rows" :key="row.label" :class="$style.row">
                <dt>{{ row.label }}</dt>
                <dd>{{ row.value }}</dd>
              </div>
            </dl>
            <p v-else :class="$style.noFields">该模型暂未沉淀结构化字段</p>
          </article>
        </div>
      </div>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
