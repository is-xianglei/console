<script setup lang="ts">
import { computed } from 'vue'
import type {
  CanvasElement,
  CanvasKind,
  CanvasMetric,
  CanvasProcessBranch,
  CanvasProcessStep,
} from '@/interfaces/ontology/exploration'

defineOptions({ name: 'ExplorationCanvasElementFields' })

const props = defineProps<{ element: CanvasElement; kind: CanvasKind }>()
const selectedElement = computed(() => props.element)
const selectedKind = computed(() => props.kind)

const rows = computed<Array<{ label: string; value: string }>>(() => {
  const item = selectedElement.value
  if (!item) return []
  const result: Array<{ label: string; value: string }> = []
  const push = (name: string, value: unknown) => {
    if (value === null || value === undefined) return
    const text = typeof value === 'boolean' ? (value ? '是' : '否') : String(value).trim()
    if (text) result.push({ label: name, value: text })
  }
  if (selectedKind.value === 'actors') {
    push('主体类型', item.kind)
    push('业务主键', item.key_attribute)
  }
  if (selectedKind.value === 'behaviors') {
    push('执行主体', item.actor)
    push('作用对象', item.object)
    push('触发条件', item.trigger)
    push('结果', item.outcome)
    push('需要审批', item.needs_approval)
  }
  if (selectedKind.value === 'events') push('事件来源', item.source)
  if (selectedKind.value === 'rules') {
    push('规则类型', item.kind)
    push('作用对象', item.applies_to)
    push('规则陈述', item.statement)
    push('错误提示', item.error_message)
  }
  if (selectedKind.value === 'scenarios' || selectedKind.value === 'processes') {
    push('业务目标', item.goal)
    push('预期结果', item.expected_outcome)
    push('关联流程', item.process_ref)
  }
  return result
})

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
}

const stringGroups = computed<Array<{ label: string; items: string[] }>>(() => {
  const item = selectedElement.value
  if (!item) return []
  const groups: Array<{ label: string; items: string[] }> = []
  const add = (name: string, value: unknown) => {
    const items = strings(value)
    if (items.length) groups.push({ label: name, items })
  }
  if (selectedKind.value === 'actors') add('职责', item.responsibilities)
  if (selectedKind.value === 'behaviors') {
    add('输入', item.inputs)
    add('约束', item.constraints)
  }
  if (selectedKind.value === 'events') {
    add('载荷', item.payload)
    add('后果', item.consequences)
  }
  if (selectedKind.value === 'scenarios') {
    add('参与主体', item.actors)
    add('涉及对象', item.objects)
    add('相关行为', item.behaviors)
    add('步骤', item.steps)
    add('分支', item.branches)
    add('度量', item.metrics)
  }
  if (selectedKind.value === 'processes') add('涉及对象', item.objects)
  return groups
})

const processSteps = computed<CanvasProcessStep[]>(() => {
  if (selectedKind.value !== 'processes') return []
  return (selectedElement.value?.steps ?? []).filter(
    (item): item is CanvasProcessStep => typeof item === 'object' && item !== null,
  )
})

const processBranches = computed<CanvasProcessBranch[]>(() => {
  if (selectedKind.value !== 'processes') return []
  return (selectedElement.value?.branches ?? []).filter(
    (item): item is CanvasProcessBranch => typeof item === 'object' && item !== null,
  )
})

const processMetrics = computed<CanvasMetric[]>(() => {
  if (selectedKind.value !== 'processes') return []
  return (selectedElement.value?.metrics ?? []).filter(
    (item): item is CanvasMetric => typeof item === 'object' && item !== null,
  )
})
</script>

<template>
  <div :class="$style.detail">
    <dl v-if="rows.length" :class="$style.rows">
      <div v-for="row in rows" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}</dd>
      </div>
    </dl>

    <section v-for="group in stringGroups" :key="group.label" :class="$style.sub">
      <h4>{{ group.label }}</h4>
      <div :class="$style.tags">
        <span v-for="item in group.items" :key="item">{{ item }}</span>
      </div>
    </section>

    <section v-if="processSteps.length" :class="$style.sub">
      <h4>步骤 <span>{{ processSteps.length }}</span></h4>
      <div :class="$style.tableWrap">
        <table>
          <thead>
            <tr><th>序号</th><th>步骤</th><th>执行主体</th><th>行为</th></tr>
          </thead>
          <tbody>
            <tr v-for="step in processSteps" :key="step.id ?? step.name">
              <td>{{ step.seq ?? '—' }}</td>
              <td>{{ step.name }}</td>
              <td>{{ step.actor || '—' }}</td>
              <td>{{ step.behavior || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="processBranches.length" :class="$style.sub">
      <h4>分支 <span>{{ processBranches.length }}</span></h4>
      <div :class="$style.tableWrap">
        <table>
          <thead>
            <tr><th>从</th><th>到</th><th>条件</th><th>类型</th></tr>
          </thead>
          <tbody>
            <tr v-for="branch in processBranches" :key="branch.id ?? `${branch.from_step}-${branch.to_step}`">
              <td>{{ branch.from_step ?? '—' }}</td>
              <td>{{ branch.to_step ?? '—' }}</td>
              <td>{{ branch.condition || '—' }}</td>
              <td>{{ branch.kind || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="processMetrics.length" :class="$style.sub">
      <h4>度量 <span>{{ processMetrics.length }}</span></h4>
      <div :class="$style.tableWrap">
        <table>
          <thead>
            <tr><th>度量</th><th>计算口径</th><th>来源对象</th></tr>
          </thead>
          <tbody>
            <tr v-for="metric in processMetrics" :key="metric.id ?? metric.name">
              <td>{{ metric.name }}</td>
              <td>{{ metric.formula || '未定' }}</td>
              <td>{{ (metric.source_objects ?? []).join(' / ') || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style module src="./index.module.css"></style>
