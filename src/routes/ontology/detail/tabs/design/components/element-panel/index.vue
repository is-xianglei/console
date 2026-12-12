<script setup lang="ts">
import { computed } from 'vue'
import type { ActionRuleType, ObjectType, OntologyProperty } from '@/interfaces/ontology/model'
import {
  objectDisplayName,
  objectFunctions,
  objectSentinels,
  type DetailSelection,
  type StructureWorkspace,
} from '../../structure-graph'
import { sentinelState } from '../../sentinel-detail'

defineOptions({ name: 'OntologyStructureElementPanel' })

const props = defineProps<{
  workspace: StructureWorkspace
  selection: DetailSelection
}>()

const emit = defineEmits<{
  close: []
  select: [selection: DetailSelection]
  chooseFunction: [id: string]
  chooseSentinel: [id: string]
}>()

const RULE_TYPE: Record<ActionRuleType, string> = {
  create_object: '创建对象',
  update_property: '更新属性',
  create_link: '创建关系',
  delete_link: '删除关系',
  validation: '校验',
  webhook: 'Webhook',
  notification: '通知',
  function: '调用函数',
}

const KIND_ICON: Record<DetailSelection['kind'], string> = {
  object: 'icon icon-box',
  relation: 'icon icon-git-branch',
  property: 'icon icon-braces',
  action: 'icon icon-zap',
}

const objectName = (id: string) => objectDisplayName(props.workspace, id)
const functionName = (id?: string) => {
  if (!id) return ''
  const fn = props.workspace.functions.find((item) => item.id === id)
  return fn ? fn.display_name || fn.name : id
}
const isPrimary = (object: ObjectType, property: OntologyProperty) =>
  property.name === object.primary_key || property.id === object.primary_key

const object = computed(() => {
  const selection = props.selection
  const id = selection.kind === 'object' ? selection.id : selection.kind === 'property' ? selection.parentObjectId : undefined
  return id ? props.workspace.objectTypes.find((item) => item.id === id) ?? null : null
})

const objectDetail = computed(() => {
  const value = object.value
  if (props.selection.kind !== 'object' || !value) return null
  const primary = value.properties.find((property) => isPrimary(value, property))
  return {
    item: value,
    primary,
    links: props.workspace.linkTypes
      .filter((link) => link.source_object_type_id === value.id || link.target_object_type_id === value.id)
      .map((link) => ({
        link,
        // 自环两端都是自己，按出边显示
        outgoing: link.source_object_type_id === value.id,
        other: link.source_object_type_id === value.id ? link.target_object_type_id : link.source_object_type_id,
      })),
    actions: props.workspace.actions.filter((action) => action.object_type_id === value.id),
    functions: objectFunctions(props.workspace, value.id),
    sentinels: objectSentinels(props.workspace, value.id).map((sentinel) => ({ sentinel, state: sentinelState(sentinel) })),
  }
})

const relation = computed(() =>
  props.selection.kind === 'relation' ? props.workspace.linkTypes.find((item) => item.id === props.selection.id) ?? null : null)

const property = computed(() => {
  if (props.selection.kind !== 'property' || !object.value) return null
  return object.value.properties.find((item) => (item.id || item.name) === props.selection.id) ?? null
})

const action = computed(() =>
  props.selection.kind === 'action' ? props.workspace.actions.find((item) => item.id === props.selection.id) ?? null : null)

const header = computed(() => {
  const item = objectDetail.value?.item ?? relation.value ?? property.value ?? action.value
  if (!item) return null
  return { title: item.display_name || item.name, technicalName: item.name }
})

function dataBindingText(value: OntologyProperty): string {
  const binding = value.data_binding
  if (!binding?.dataset_name && !binding?.source_column) return ''
  return [binding.dataset_name, binding.source_column].filter(Boolean).join('.')
}
</script>

<template>
  <aside v-if="header" :class="$style.panel" :aria-label="`${header.title}详情`">
    <header :class="$style.head">
      <span :class="[$style.headIcon, KIND_ICON[selection.kind]]" aria-hidden="true"></span>
      <div :class="$style.headText">
        <h3 :class="$style.title" :title="header.title">{{ header.title }}</h3>
        <p :class="$style.technical">{{ header.technicalName }}</p>
      </div>
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭详情" @click="emit('close')" />
    </header>

    <div :class="$style.scroll">
      <!-- 对象 -->
      <template v-if="objectDetail">
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>类型</dt>
            <dd>对象实体</dd>
          </div>
          <div :class="$style.row">
            <dt>描述</dt>
            <dd>{{ objectDetail.item.description || '—' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>主键</dt>
            <dd>
              {{ objectDetail.primary?.display_name ?? objectDetail.item.primary_key }}
              <span
                v-if="objectDetail.primary && objectDetail.primary.name !== objectDetail.primary.display_name"
                :class="$style.mono"
              >{{ objectDetail.primary.name }}</span>
            </dd>
          </div>
        </dl>

        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">属性 <span>· {{ objectDetail.item.properties.length }}</span></h4>
          <table :class="$style.table">
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">类型</th>
                <th scope="col">必填</th>
                <th scope="col">来源</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in objectDetail.item.properties"
                :key="item.id || item.name"
                :class="$style.clickableRow"
                tabindex="0"
                @click="emit('select', { kind: 'property', id: item.id || item.name, parentObjectId: objectDetail.item.id })"
                @keydown.enter="emit('select', { kind: 'property', id: item.id || item.name, parentObjectId: objectDetail.item.id })"
              >
                <td>
                  <div :class="$style.nameCell">
                    <span :class="$style.ellipsis" :title="item.name">{{ item.display_name || item.name }}</span>
                    <UTooltip v-if="isPrimary(objectDetail.item, item)" text="主键">
                      <i class="icon icon-key-round" :class="$style.keyIcon" aria-hidden="true"></i>
                    </UTooltip>
                    <span v-if="isPrimary(objectDetail.item, item)" class="sr-only">主键</span>
                  </div>
                </td>
                <td :class="$style.mono">{{ item.type }}</td>
                <td>
                  <i v-if="item.required" class="icon icon-check" :class="$style.okIcon" aria-hidden="true"></i>
                  <span class="sr-only">{{ item.required ? '必填' : '选填' }}</span>
                </td>
                <td :class="item.source === 'computed' ? $style.computed : $style.muted">{{ item.source === 'computed' ? 'computed' : 'stored' }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">关系 <span>· {{ objectDetail.links.length }}</span></h4>
          <p v-if="!objectDetail.links.length" :class="$style.empty">无</p>
          <ul v-else :class="$style.list">
            <li v-for="entry in objectDetail.links" :key="entry.link.id">
              <button type="button" :class="$style.listButton" @click="emit('select', { kind: 'relation', id: entry.link.id })">
                <span :class="$style.ellipsis">{{ entry.link.display_name || entry.link.name }}</span>
                <span :class="$style.aside">{{ entry.outgoing ? '→' : '←' }} {{ objectName(entry.other) }}</span>
              </button>
            </li>
          </ul>
        </section>

        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">动作 <span>· {{ objectDetail.actions.length }}</span></h4>
          <p v-if="!objectDetail.actions.length" :class="$style.empty">暂无执行动作</p>
          <ul v-else :class="$style.list">
            <li v-for="item in objectDetail.actions" :key="item.id">
              <button type="button" :class="$style.listButton" @click="emit('select', { kind: 'action', id: item.id, parentObjectId: item.object_type_id })">
                <span :class="$style.ellipsis">{{ item.display_name || item.name }}</span>
                <UTooltip v-if="item.requires_approval" text="需审批">
                  <i class="icon icon-user-check" :class="$style.warnIcon" aria-hidden="true"></i>
                </UTooltip>
                <span v-if="item.requires_approval" class="sr-only">需审批</span>
              </button>
            </li>
          </ul>
        </section>

        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">依赖的函数 <span>· {{ objectDetail.functions.length }}</span></h4>
          <p v-if="!objectDetail.functions.length" :class="$style.empty">无</p>
          <ul v-else :class="$style.list">
            <li v-for="fn in objectDetail.functions" :key="fn.id">
              <button type="button" :class="$style.listButton" @click="emit('chooseFunction', fn.id)">
                <span :class="$style.ellipsis">{{ fn.display_name || fn.name }}</span>
                <span :class="[$style.aside, $style.mono]">{{ fn.name }}</span>
              </button>
            </li>
          </ul>
        </section>

        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">依赖的哨兵 <span>· {{ objectDetail.sentinels.length }}</span></h4>
          <p v-if="!objectDetail.sentinels.length" :class="$style.empty">无</p>
          <ul v-else :class="$style.list">
            <li v-for="entry in objectDetail.sentinels" :key="entry.sentinel.id">
              <button type="button" :class="$style.listButton" @click="emit('chooseSentinel', entry.sentinel.id)">
                <UTooltip :text="entry.state.label">
                  <span :class="[$style.dot, $style[`dot-${entry.state.tone}`]]" aria-hidden="true"></span>
                </UTooltip>
                <span class="sr-only">{{ entry.state.label }}</span>
                <span :class="$style.ellipsis">{{ entry.sentinel.display_name || entry.sentinel.name }}</span>
              </button>
            </li>
          </ul>
        </section>
      </template>

      <!-- 关系 -->
      <template v-else-if="relation">
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>类型</dt>
            <dd>实体关系</dd>
          </div>
          <div :class="$style.row">
            <dt>描述</dt>
            <dd>{{ relation.description || '—' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>方向</dt>
            <dd :class="$style.ends">
              <button type="button" :class="$style.link" @click="emit('select', { kind: 'object', id: relation.source_object_type_id })">{{ objectName(relation.source_object_type_id) }}</button>
              <i class="icon icon-arrow-right" aria-hidden="true"></i>
              <button type="button" :class="$style.link" @click="emit('select', { kind: 'object', id: relation.target_object_type_id })">{{ objectName(relation.target_object_type_id) }}</button>
            </dd>
          </div>
          <div :class="$style.row">
            <dt>基数</dt>
            <dd><span :class="$style.pill">{{ relation.cardinality || '—' }}</span></dd>
          </div>
          <div :class="$style.row">
            <dt>源角色</dt>
            <dd>{{ relation.source_role || '—' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>目标角色</dt>
            <dd>{{ relation.target_role || '—' }}</dd>
          </div>
        </dl>
        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">关系属性 <span>· {{ relation.properties?.length ?? 0 }}</span></h4>
          <p v-if="!relation.properties?.length" :class="$style.empty">无</p>
          <table v-else :class="$style.table">
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">类型</th>
                <th scope="col">必填</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in relation.properties" :key="item.id || item.name">
                <td><div :class="$style.nameCell"><span :class="$style.ellipsis" :title="item.name">{{ item.display_name || item.name }}</span></div></td>
                <td :class="$style.mono">{{ item.type }}</td>
                <td>
                  <i v-if="item.required" class="icon icon-check" :class="$style.okIcon" aria-hidden="true"></i>
                  <span class="sr-only">{{ item.required ? '必填' : '选填' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>

      <!-- 属性 -->
      <template v-else-if="property && object">
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>类型</dt>
            <dd>实体属性</dd>
          </div>
          <div :class="$style.row">
            <dt>所属对象</dt>
            <dd><button type="button" :class="$style.link" @click="emit('select', { kind: 'object', id: object.id })">{{ object.display_name || object.name }}</button></dd>
          </div>
          <div :class="$style.row">
            <dt>数据类型</dt>
            <dd><span :class="[$style.pill, $style.pillThink]">{{ property.type || 'unknown' }}</span></dd>
          </div>
          <div :class="$style.row">
            <dt>是否必填</dt>
            <dd>{{ property.required ? '是' : '否' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>来源</dt>
            <dd>{{ property.source === 'computed' ? '函数派生' : '存储字段' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>计算函数</dt>
            <dd>
              <button v-if="property.function_id" type="button" :class="$style.link" @click="emit('chooseFunction', property.function_id)">{{ functionName(property.function_id) }}</button>
              <template v-else>—</template>
            </dd>
          </div>
          <div :class="$style.row">
            <dt>描述</dt>
            <dd>{{ property.description || '—' }}</dd>
          </div>
          <div v-if="dataBindingText(property)" :class="$style.row">
            <dt>数据字段</dt>
            <dd :class="$style.mono">{{ dataBindingText(property) }}</dd>
          </div>
        </dl>
      </template>

      <!-- 动作 -->
      <template v-else-if="action">
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>类型</dt>
            <dd>执行动作</dd>
          </div>
          <div :class="$style.row">
            <dt>所属对象</dt>
            <dd><button type="button" :class="$style.link" @click="emit('select', { kind: 'object', id: action.object_type_id })">{{ objectName(action.object_type_id) }}</button></dd>
          </div>
          <div :class="$style.row">
            <dt>描述</dt>
            <dd>{{ action.description || '—' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>人工审批</dt>
            <dd>{{ action.requires_approval ? '需要' : '不需要' }}</dd>
          </div>
          <div :class="$style.row">
            <dt>校验函数</dt>
            <dd>
              <button v-if="action.validation_function_id" type="button" :class="$style.link" @click="emit('chooseFunction', action.validation_function_id)">{{ functionName(action.validation_function_id) }}</button>
              <template v-else>—</template>
            </dd>
          </div>
        </dl>
        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">参数 <span>· {{ action.parameters.length }}</span></h4>
          <p v-if="!action.parameters.length" :class="$style.empty">无</p>
          <table v-else :class="$style.table">
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">类型</th>
                <th scope="col">必填</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in action.parameters" :key="item.id">
                <td><div :class="$style.nameCell"><span :class="$style.ellipsis" :title="item.name">{{ item.display_name || item.name }}</span></div></td>
                <td :class="$style.mono">{{ item.type }}</td>
                <td>
                  <i v-if="item.required" class="icon icon-check" :class="$style.okIcon" aria-hidden="true"></i>
                  <span class="sr-only">{{ item.required ? '必填' : '选填' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <section :class="$style.section">
          <h4 :class="$style.sectionTitle">规则 <span>· {{ action.rules.length }}</span></h4>
          <p v-if="!action.rules.length" :class="$style.empty">无</p>
          <ul v-else :class="$style.list">
            <li v-for="rule in [...action.rules].sort((a, b) => a.order - b.order)" :key="rule.id" :class="[$style.listItem, { [$style.disabled]: !rule.enabled }]">
              <span :class="$style.ellipsis">{{ rule.name }}</span>
              <span :class="$style.aside">{{ RULE_TYPE[rule.type] ?? rule.type }}{{ rule.enabled ? '' : ' · 停用' }}</span>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </aside>
</template>

<style module src="./index.module.css"></style>
