<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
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

const props = defineProps<{ ontologyId: string }>()

const open = defineModel<boolean>('open', { default: false })

const loading = ref(false)
const loaded = ref(false)
const loadError = ref<string | null>(null)
const snapshot = shallowRef<BusinessModelSnapshot | null>(null)
const selected = ref<{ key: BusinessModelKey; id: string } | null>(null)

const catalog = computed(() => businessCatalog(snapshot.value?.canvas))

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
    technicalName: element.name,
    description: element.description,
    rows: businessDetailRows(canvas, value.key, value.id),
  }
})

async function load() {
  loading.value = true
  loadError.value = null
  try {
    snapshot.value = await workspaceApi.getBusinessModel(props.ontologyId)
    loaded.value = true
    const first = catalog.value[0]
    selected.value = first ? { key: first.section.key, id: first.elements[0].id } : null
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '业务模型加载失败'
  } finally {
    loading.value = false
  }
}

watch(open, (isOpen) => {
  if (isOpen && !loaded.value && !loading.value) void load()
}, { immediate: true })

const sectionIcon = (key: BusinessModelKey) => BUSINESS_MODEL_SECTIONS.find((item) => item.key === key)?.icon
</script>

<template>
  <UModal v-model:open="open" title="业务模型" :ui="{ content: $style.content, body: $style.body }">
    <template #body>
      <div v-if="loading" :class="$style.state" aria-busy="true">
        <USkeleton v-for="n in 6" :key="n" :class="$style.skeletonLine" />
      </div>

      <UEmpty v-else-if="loadError" :class="$style.empty" variant="naked" icon="i-lucide-cloud-off" title="业务模型加载失败" :description="loadError">
        <template #actions>
          <UButton icon="i-lucide-refresh-cw" label="重试" color="neutral" variant="outline" @click="load" />
        </template>
      </UEmpty>

      <UEmpty v-else-if="!catalog.length" :class="$style.empty" variant="naked" icon="i-lucide-shapes" title="当前本体没有关联的业务模型" />

      <div v-else :class="$style.layout">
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
        </nav>

        <article v-if="detail" :class="$style.detail" :aria-label="`${detail.section.label}详情`">
          <header :class="$style.detailHead">
            <span :class="$style.detailIcon">
              <UIcon :name="sectionIcon(detail.section.key) ?? 'i-lucide-box'" />
            </span>
            <div :class="$style.detailText">
              <h3 :class="$style.detailTitle">{{ detail.name }}</h3>
              <p :class="$style.detailMeta">{{ detail.section.label }} · <span :class="$style.mono">{{ detail.technicalName }}</span></p>
            </div>
          </header>
          <p v-if="detail.description" :class="$style.description">{{ detail.description }}</p>
          <dl v-if="detail.rows.length" :class="$style.rows">
            <div v-for="row in detail.rows" :key="row.label" :class="$style.row">
              <dt>{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            </div>
          </dl>
        </article>
      </div>
    </template>
  </UModal>
</template>

<style module src="./index.module.css"></style>
