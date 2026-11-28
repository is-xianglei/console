<script setup lang="ts">
import { computed } from 'vue'
import { detailFields, stringifyValue } from '../../network-view'
import { nodeKindName } from '../../network-graph-option'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkNodeInspector' })

const explorer = useNetworkExplorer()
const { selectedNode: node, selectedDetail } = explorer
const { detail, loading, error } = selectedDetail

const ontologyColor = computed(() => (node.value && explorer.colors.value.get(node.value.ontologyId)) || explorer.otherColor.value)
const kindText = computed(() => {
  const value = node.value
  if (!value) return ''
  if (value.kind === 'instance' && value.objectTypeLabel) return value.objectTypeLabel
  return nodeKindName(value)
})

const typeRows = computed(() => {
  const value = node.value
  if (!value || value.kind !== 'object_type') return []
  return [
    { label: '实例数', value: String(value.count ?? 0) },
    { label: '技术名', value: value.technicalName ?? '—' },
    { label: '说明', value: value.description || '—' },
  ]
})

const propertyRows = computed(() => {
  const value = node.value
  if (!value || value.kind !== 'property') return []
  return [{ label: '值', value: stringifyValue(value.secondaryLabel) }]
})

const fields = computed(() => (detail.value ? detailFields(detail.value) : []))
const isInstance = computed(() => node.value?.kind === 'instance')

function close() {
  explorer.selectedNodeId.value = undefined
}
</script>

<template>
  <aside v-if="node" :class="$style.inspector" aria-label="节点详情">
    <header :class="$style.head">
      <div :class="$style.headMain">
        <strong :class="$style.name">{{ node.label }}</strong>
        <span :class="$style.meta">
          <span :class="$style.dot" :style="{ background: ontologyColor }" aria-hidden="true"></span>
          <span :class="$style.metaText">{{ node.ontologyName }} · {{ kindText }}</span>
        </span>
      </div>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" square aria-label="关闭节点详情" @click="close" />
    </header>

    <div :class="$style.actions">
      <template v-if="isInstance">
        <UButton color="neutral" variant="outline" icon="i-lucide-circle-dot" label="设为起点" block @click="explorer.startPathFrom(node.id, 'source')" />
        <UButton color="neutral" variant="outline" icon="i-lucide-flag" label="设为终点" block @click="explorer.startPathFrom(node.id, 'target')" />
        <UButton color="neutral" variant="outline" icon="i-lucide-activity" label="模拟影响" block @click="explorer.startImpactFrom(node.id)" />
      </template>
      <UButton color="neutral" variant="ghost" icon="i-lucide-locate-fixed" label="聚焦" block @click="explorer.focusNode(node.id)" />
    </div>

    <div :class="$style.body">
      <dl v-if="typeRows.length || propertyRows.length" :class="$style.fields">
        <div v-for="row in [...typeRows, ...propertyRows]" :key="row.label" :class="$style.field">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </div>
      </dl>

      <template v-else-if="isInstance">
        <div v-if="loading" :class="$style.skeletons" aria-busy="true">
          <USkeleton v-for="n in 5" :key="n" :class="$style.skeleton" />
        </div>
        <div v-else-if="error" :class="$style.error" role="alert">
          <span>{{ error }}</span>
          <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="重试" @click="selectedDetail.reload" />
        </div>
        <dl v-else-if="fields.length" :class="$style.fields">
          <div v-for="field in fields" :key="field.name" :class="$style.field">
            <dt :title="field.name">{{ field.label }}</dt>
            <dd :title="field.value">{{ field.value }}</dd>
          </div>
        </dl>
        <p v-else :class="$style.empty">没有字段</p>
      </template>
    </div>
  </aside>
</template>

<style module src="./index.module.css"></style>
