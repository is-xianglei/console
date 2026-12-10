<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { BusinessCanvas, CanvasAttribute, CanvasElement, CanvasKind } from '@/interfaces/ontology/exploration'
import EntityReference from './entity-reference/index.vue'
import ElementFields from './fields/index.vue'
import { MODEL_INFO, modelLabel, relatedModels, resolveModel, structureGaps } from './model'

defineOptions({ name: 'ExplorationCanvasElementDetail' })
const props = defineProps<{ element: CanvasElement; kind: CanvasKind; canvas: BusinessCanvas }>()
const emit = defineEmits<{ back: []; navigate: [kind: CanvasKind, element: CanvasElement] }>()
const heading = ref<HTMLElement | null>(null)
const info = computed(() => MODEL_INFO[props.kind])
const attributes = computed(() => props.element.attributes ?? [])
const relations = computed(() => props.element.relations ?? [])
const references = computed(() => relatedModels(props.kind, props.element, props.canvas))
const gaps = computed(() => structureGaps(props.kind, props.element, props.canvas))
const headerMeta = computed(() => {
  const item = props.element
  if (props.kind === 'objects' || props.kind === 'actors') return [
    `${attributes.value.length} 属性`, `${relations.value.length} 关系`,
    item.key_attribute ? `主键 ${item.key_attribute}` : '主键待明确',
  ]
  if (props.kind === 'behaviors') return [item.actor && `主体 ${item.actor}`, item.object && `作用于 ${item.object}`, typeof item.needs_approval === 'boolean' ? item.needs_approval ? '需要审批' : '无需审批' : '审批要求待明确'].filter(Boolean)
  if (props.kind === 'events') return [item.source && `来源 ${item.source}`, `${item.consequences?.length ?? 0} 后续影响`].filter(Boolean)
  if (props.kind === 'rules') return [item.kind && `类型 ${item.kind}`, item.applies_to && `作用于 ${item.applies_to}`].filter(Boolean)
  return [`${item.steps?.length ?? 0} 步骤`, `${item.branches?.length ?? 0} 分支`, `${item.metrics?.length ?? 0} 度量`]
})
const connectedNames = computed(() => relations.value.map((relation) => {
  const hit = resolveModel(props.canvas, relation.target, 'objects')
  return hit ? modelLabel(hit.element) : relation.target
}).join('、'))
const CARDINALITY: Record<string, string> = { 'one-to-one': '1:1', 'one-to-many': '1:N', 'many-to-one': 'N:1', 'many-to-many': 'N:N' }

function constraints(attribute: CanvasAttribute) {
  const values: string[] = []
  if (attribute.name === props.element.key_attribute) values.push('业务主键')
  if (attribute.enum?.length) values.push(`枚举：${attribute.enum.join(' / ')}`)
  if (attribute.notes) values.push(attribute.notes)
  return values.join('；') || '未补充业务约束'
}

onMounted(() => heading.value?.focus({ preventScroll: true }))
</script>

<template>
  <article :class="$style.detail" :data-kind="kind" :aria-label="`${modelLabel(element)}详情`">
    <header :class="$style.header">
      <UButton icon="i-lucide-arrow-left" color="neutral" variant="outline" aria-label="返回模型总览" title="返回模型总览" :class="$style.back" @click="emit('back')" />
      <span :class="$style.modelIcon"><UIcon :name="info.icon" /></span>
      <div :class="$style.identity">
        <div :class="$style.titleRow">
          <h3 ref="heading" tabindex="-1">{{ modelLabel(element) }}</h3>
          <span :class="$style.kindBadge">{{ info.label }}</span>
        </div>
        <code :class="$style.technicalName">{{ element.name }}</code>
        <div :class="$style.headerMeta"><span v-for="meta in headerMeta" :key="String(meta)">{{ meta }}</span></div>
      </div>
    </header>

    <div :class="$style.scrollArea" tabindex="0" aria-label="模型详情内容">
      <div :class="$style.body">
        <div :class="$style.mainCard">
          <section :class="$style.definition">
            <p :class="$style.eyebrow">业务定义</p>
            <p :class="$style.definitionText">{{ element.description || '尚未补充业务定义，可在右侧对话中继续澄清。' }}</p>
          </section>

          <section v-if="kind === 'objects'" :class="$style.logic">
            <p :class="[$style.eyebrow, $style.logicEyebrow]">核心逻辑</p>
            <h4>对象如何进入业务网络</h4>
            <p :class="$style.logicDescription">先明确如何唯一识别对象，再用属性描述业务状态，最后通过关系连接其他对象。</p>
            <div :class="$style.logicFlow">
              <div :class="$style.logicNode">
                <p><UIcon name="i-lucide-key-round" />唯一识别</p>
                <strong>{{ element.key_attribute || '业务主键待明确' }}</strong>
                <small>{{ element.key_attribute ? '通过业务主键识别对象' : '尚未指定唯一识别方式' }}</small>
              </div>
              <UIcon name="i-lucide-arrow-right" :class="$style.flowArrow" />
              <div :class="[$style.logicNode, $style.currentNode]">
                <p><UIcon name="i-lucide-box" />业务对象</p>
                <strong>{{ modelLabel(element) }}</strong>
                <small>{{ attributes.length }} 个属性描述它</small>
              </div>
              <UIcon name="i-lucide-arrow-right" :class="$style.flowArrow" />
              <div :class="$style.logicNode">
                <p><UIcon name="i-lucide-share-2" />业务连接</p>
                <strong>{{ relations.length }} 条对象关系</strong>
                <small>{{ connectedNames ? `关联${connectedNames}` : '尚未定义对象关系' }}</small>
              </div>
            </div>
          </section>

          <ElementFields v-if="kind !== 'objects'" :element="element" :kind="kind" />

          <section v-if="attributes.length || kind === 'objects'" :class="$style.section">
            <h4><UIcon name="i-lucide-rows-3" />属性结构 <span>{{ attributes.length }}</span></h4>
            <div v-if="attributes.length" :class="$style.tableWrap" tabindex="0" role="region" aria-label="属性结构表格">
              <table>
                <thead><tr><th scope="col">字段</th><th scope="col">类型</th><th scope="col">业务约束</th></tr></thead>
                <tbody>
                  <tr v-for="attribute in attributes" :key="attribute.id ?? attribute.name" :class="attribute.name === element.key_attribute && $style.keyRow">
                    <th scope="row">
                      <div :class="$style.attributeName">
                        <UIcon v-if="attribute.name === element.key_attribute" name="i-lucide-key-round" :class="$style.keyIcon" aria-hidden="true" />
                        <span v-if="attribute.display_name && attribute.display_name !== attribute.name" :class="$style.attributeLabel">
                          {{ attribute.display_name }}
                        </span>
                        <code v-else>{{ attribute.name }}</code>
                        <span v-if="attribute.required" :class="$style.required">必填</span>
                      </div>
                      <code v-if="attribute.display_name && attribute.display_name !== attribute.name" :class="$style.technicalName">
                        {{ attribute.name }}
                      </code>
                    </th>
                    <td><span :class="$style.typeBadge"><UIcon name="i-lucide-type" />{{ attribute.type_hint || '未定义' }}</span></td>
                    <td :class="$style.constraint">{{ constraints(attribute) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else :class="$style.empty">尚未定义对象属性。</p>
          </section>

          <section v-if="relations.length || kind === 'objects'" :class="$style.section">
            <h4><UIcon name="i-lucide-share-2" />关系网络 <span>{{ relations.length }}</span></h4>
            <div v-if="relations.length" :class="$style.relations">
              <div v-for="(relation, index) in relations" :key="relation.id ?? `${relation.target}-${index}`" :class="$style.relationCard">
                <div :class="$style.relationPath">
                  <span>{{ modelLabel(element) }}</span><UIcon name="i-lucide-arrow-right" />
                  <strong>{{ relation.display_name || relation.name || '未命名关系' }}</strong><UIcon name="i-lucide-arrow-right" />
                  <EntityReference :canvas="canvas" :name="relation.target" preferred="objects" @navigate="(targetKind, target) => emit('navigate', targetKind, target)" />
                  <span :class="$style.cardinality">{{ relation.cardinality ? CARDINALITY[relation.cardinality] || relation.cardinality : '基数待明确' }}</span>
                </div>
                <code v-if="relation.name" :class="$style.relationName">{{ relation.name }}</code>
              </div>
            </div>
            <p v-else :class="$style.empty">尚未定义对象关系。</p>
          </section>
        </div>

        <aside :class="$style.aside" aria-label="模型说明">
          <section :class="$style.asideCard">
            <p :class="$style.eyebrow">模型定位</p>
            <p :class="$style.purpose">{{ info.purpose }}</p>
            <p :class="$style.reading">{{ info.reading }}</p>
          </section>
          <section :class="$style.asideCard">
            <h4><UIcon :name="gaps.length ? 'i-lucide-circle-alert' : 'i-lucide-circle-check'" :class="gaps.length ? $style.warning : $style.success" />结构状态</h4>
            <template v-if="gaps.length">
              <p :class="$style.reading">当前模型还有 {{ gaps.length }} 个结构缺口，可在对话中继续补充。</p>
              <div :class="$style.gaps"><span v-for="gap in gaps" :key="gap">{{ gap }}</span></div>
            </template>
            <p v-else :class="[$style.reading, $style.success]">当前已具备关键结构，可以继续检查关联模型。</p>
          </section>
          <section :class="$style.asideCard">
            <h4><UIcon name="i-lucide-share-2" />关联模型</h4>
            <div v-if="references.length" :class="$style.referenceList">
              <EntityReference v-for="reference in references" :key="`${reference.preferred}-${reference.name}`" :canvas="canvas" :name="reference.name" :preferred="reference.preferred" @navigate="(targetKind, target) => emit('navigate', targetKind, target)" />
            </div>
            <p v-else :class="$style.reading">当前没有可下钻的直接关联。</p>
          </section>
        </aside>
      </div>
    </div>
  </article>
</template>

<style module src="./index.module.css"></style>
