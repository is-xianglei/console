<script setup lang="ts">
import { computed } from 'vue'
import { detailFields, stringifyValue } from '../../network-view'
import { nodeKindName } from '../../network-graph-option'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkNodeInspector' })

const explorer = useNetworkExplorer()
const { selectedNode: node, selectedDetail } = explorer
// 详情加载失败的提示和重试在操作区顶部（同参考），这里不再重复。
const { detail, loading } = selectedDetail

/** 同参考：对象类型写「对象类型 · 本体」，其余只写本体名。 */
const subtitle = computed(() => {
  const value = node.value
  if (!value) return ''
  return value.kind === 'object_type' ? `${nodeKindName(value)} · ${value.ontology_name}` : value.ontology_name
})

const propertyValue = computed(() => (node.value?.kind === 'property' ? stringifyValue(node.value.secondary_label) : null))

const fields = computed(() => (detail.value ? detailFields(detail.value) : []))
const isInstance = computed(() => node.value?.kind === 'instance')

function close() {
  explorer.selectedNodeId.value = undefined
}
</script>

<template>
  <aside v-if="node" :class="$style.inspector" aria-labelledby="network-inspector-title">
    <header :class="$style.head">
      <span :class="$style.badge" aria-hidden="true">
        <UIcon :name="node.kind === 'object_type' ? 'i-lucide-layers-3' : 'i-lucide-circle-dot-dashed'" />
      </span>
      <div :class="$style.headMain">
        <strong id="network-inspector-title" :class="$style.name" :title="node.label">{{ node.label }}</strong>
        <span :class="$style.meta" :title="subtitle">{{ subtitle }}</span>
      </div>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" size="sm" square aria-label="关闭节点详情" @click="close" />
    </header>

    <div :class="$style.body">
      <template v-if="node.kind === 'object_type'">
        <div :class="$style.summary">
          <p :class="$style.summaryTitle">{{ node.count ?? 0 }} 个实例</p>
          <p :class="$style.summaryText">{{ node.description || '该对象类型暂无说明' }}</p>
        </div>
        <p v-if="node.technical_name" :class="$style.technical">{{ node.technical_name }}</p>
      </template>

      <dl v-else-if="propertyValue !== null" :class="$style.fields">
        <div :class="$style.field">
          <dt>值</dt>
          <dd>{{ propertyValue }}</dd>
        </div>
      </dl>

      <template v-else-if="isInstance">
        <p v-if="loading" :class="$style.loading" role="status">
          <UIcon name="i-lucide-loader-circle" :class="[$style.spinner, 'animate-spin']" />
          加载实例详情…
        </p>
        <template v-else-if="detail">
          <!-- 同参考：只有实例有操作按钮，并且要等详情加载完。 -->
          <div :class="$style.actions">
            <UButton color="neutral" variant="outline" icon="i-lucide-route" label="设为起点" block @click="explorer.startPathFrom(node.id, 'source')" />
            <UButton color="neutral" variant="outline" icon="i-lucide-focus" label="设为终点" block @click="explorer.startPathFrom(node.id, 'target')" />
            <UButton color="neutral" variant="outline" icon="i-lucide-sliders-horizontal" label="模拟影响（只读推演）" block :class="$style.wide" @click="explorer.startImpact" />
            <UButton color="neutral" variant="ghost" icon="i-lucide-locate-fixed" label="聚焦当前节点" block :class="$style.wide" @click="explorer.focusNode(node.id)" />
          </div>

          <section :class="$style.section" aria-labelledby="network-inspector-fields">
            <header :class="$style.sectionHead">
              <h3 id="network-inspector-fields" :class="$style.sectionTitle">实例字段</h3>
              <span :class="$style.sectionCount">{{ fields.length }} 项</span>
            </header>
            <ul :class="$style.fieldButtons">
              <li v-for="field in fields" :key="field.name">
                <button type="button" :class="$style.fieldButton" @click="explorer.startImpactWithField(field.name)">
                  <span :class="$style.fieldNames">
                    <span :class="$style.fieldLabel" :title="field.label">{{ field.label }}</span>
                    <span :class="$style.fieldTechnical" :title="field.name">{{ field.name }}</span>
                  </span>
                  <span :class="$style.fieldValue" :title="field.value">{{ field.value }}</span>
                </button>
              </li>
            </ul>
          </section>
        </template>
      </template>
    </div>
  </aside>
</template>

<style module src="./index.module.css"></style>
