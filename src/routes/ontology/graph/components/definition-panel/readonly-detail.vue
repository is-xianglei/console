<script setup lang="ts">
import { computed, useCssModule } from 'vue'
import type { LinkType, ObjectType, OntologyAction, OntologyFunction, OntologyProperty } from '@/interfaces/ontology/model'
import { propertyLineage, type DefinitionElement, type DefinitionKind } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import ObjectRelated from './object-related.vue'
import TypeBadge from '../type-badge/index.vue'

defineOptions({ name: 'OntologyReadonlyDetail' })

/**
 * 只读详情（照参考 ReadonlyDefinitionPanel）：非草稿阶段打开定义时分区展示，不再沿用整体置灰的编辑表单。
 * 对象另保留我们的「关联」区（关系、动作、函数可跳转，哨兵只读）。
 */
const props = defineProps<{ store: GraphWorkspaceStore; kind: DefinitionKind; element: DefinitionElement }>()
const styles = useCssModule()

const CARDINALITY_TEXT: Record<string, string> = {
  'one-to-one': '一对一 (1:1)',
  'one-to-many': '一对多 (1:N)',
  'many-to-one': '多对一 (N:1)',
  'many-to-many': '多对多 (N:N)',
}
const FUNCTION_TYPE_TEXT: Record<string, string> = {
  object: '对象函数',
  object_set: '对象集合函数',
  action_validation: '动作校验函数',
}

const structure = computed(() => props.store.structure.value)
const object = computed(() => (props.kind === 'object' ? (props.element as ObjectType) : null))
const link = computed(() => (props.kind === 'link' ? (props.element as LinkType) : null))
const action = computed(() => (props.kind === 'action' ? (props.element as OntologyAction) : null))
const fn = computed(() => (props.kind === 'function' ? (props.element as OntologyFunction) : null))

function objectName(id?: string): string {
  return structure.value.objectTypes.find((item) => item.id === id)?.display_name || '未绑定'
}

function actionName(id?: string): string {
  return structure.value.actions.find((item) => item.id === id)?.display_name || '未绑定'
}

/** 数据来源只列映射里真有的列，按属性名推断的不显示（照参考只读详情）。 */
const lineage = computed(() => (object.value ? propertyLineage(structure.value.mappings, object.value, structure.value.objectTypes, props.store.datasetNames.value) : {}))

function sourceText(property: OntologyProperty): string {
  const item = lineage.value[property.name]
  if (!item || item.inferred) return ''
  return `${item.dataset || '数据集'} / ${item.column}`
}

const primaryLabel = computed(() => {
  const current = object.value
  if (!current) return ''
  return current.properties.find((item) => item.name === current.primary_key)?.display_name || current.primary_key
})
const relatedActions = computed(() =>
  object.value ? structure.value.actions.filter((item) => item.object_type_id === object.value?.id).map((item) => item.display_name || item.name) : [],
)
const validationName = computed(() => {
  const id = action.value?.validation_function_id
  if (!id) return '无'
  return structure.value.functions.find((item) => item.id === id)?.display_name || id
})
const functionTarget = computed(() => {
  const current = fn.value
  if (!current) return ''
  return current.target_object_type_id ? objectName(current.target_object_type_id) : actionName(current.target_action_id)
})
const cacheText = computed(() => {
  const current = fn.value
  if (!current) return ''
  return current.cache_strategy === 'ttl' ? `TTL ${current.cache_ttl || 0} 秒` : current.cache_strategy || 'none'
})
</script>

<template>
  <template v-if="object">
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">基本定义</span>
      <div :class="styles.roBox">
        <div :class="styles.roRow"><span :class="styles.roLabel">描述</span><span :class="styles.roValue">{{ object.description || '暂无描述' }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">主键</span><span :class="styles.roValue">{{ primaryLabel || '—' }}</span></div>
        <div :class="styles.roRow">
          <span :class="styles.roLabel">关联动作</span><span :class="styles.roValue">{{ relatedActions.length ? relatedActions.join('、') : '无' }}</span>
        </div>
      </div>
    </section>
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">属性 · {{ object.properties.length }}</span>
      <div :class="styles.roBox">
        <p v-if="object.properties.length === 0" :class="styles.roEmpty">暂无属性</p>
        <div v-for="property in object.properties" :key="property.id" :class="styles.roItem">
          <div :class="styles.roItemHead">
            <span :class="styles.roItemTitle">
              <span :class="styles.roItemName">{{ property.display_name || property.name }}</span>
              <UBadge v-if="property.name === object.primary_key" label="主键" color="warning" variant="subtle" size="sm" />
              <UBadge v-if="property.required" label="必填" color="error" variant="subtle" size="sm" />
              <UBadge v-if="property.source === 'computed'" label="计算属性" color="info" variant="subtle" size="sm" />
            </span>
            <TypeBadge :type="property.type" />
          </div>
          <span :class="styles.roMono">{{ property.name }}</span>
          <p v-if="property.description" :class="styles.roNote">{{ property.description }}</p>
          <p v-if="sourceText(property)" :class="styles.roNote">数据来源：{{ sourceText(property) }}</p>
        </div>
      </div>
    </section>
    <ObjectRelated :store="store" :object-type-id="object.id" />
  </template>

  <template v-else-if="link">
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">关系定义</span>
      <div :class="styles.roBox">
        <div :class="styles.roRow"><span :class="styles.roLabel">描述</span><span :class="styles.roValue">{{ link.description || '暂无描述' }}</span></div>
        <div :class="styles.roRow">
          <span :class="styles.roLabel">连接对象</span>
          <span :class="styles.roValue">{{ objectName(link.source_object_type_id) }} → {{ objectName(link.target_object_type_id) }}</span>
        </div>
        <div :class="styles.roRow">
          <span :class="styles.roLabel">关系基数</span><span :class="styles.roValue">{{ CARDINALITY_TEXT[link.cardinality] || link.cardinality }}</span>
        </div>
        <div :class="styles.roRow">
          <span :class="styles.roLabel">源 / 目标角色</span><span :class="styles.roValue">{{ link.source_role || '—' }} / {{ link.target_role || '—' }}</span>
        </div>
      </div>
    </section>
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">关系属性 · {{ link.properties?.length ?? 0 }}</span>
      <div :class="styles.roBox">
        <p v-if="!link.properties?.length" :class="styles.roEmpty">暂无属性</p>
        <div v-for="property in link.properties ?? []" :key="property.id" :class="styles.roItem">
          <div :class="styles.roItemHead">
            <span :class="styles.roItemTitle">
              <span :class="styles.roItemName">{{ property.display_name || property.name }}</span>
              <UBadge v-if="property.required" label="必填" color="error" variant="subtle" size="sm" />
            </span>
            <TypeBadge :type="property.type" />
          </div>
          <span :class="styles.roMono">{{ property.name }}</span>
          <p v-if="property.description" :class="styles.roNote">{{ property.description }}</p>
        </div>
      </div>
    </section>
  </template>

  <template v-else-if="action">
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">动作定义</span>
      <div :class="styles.roBox">
        <div :class="styles.roRow"><span :class="styles.roLabel">描述</span><span :class="styles.roValue">{{ action.description || '暂无描述' }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">作用对象</span><span :class="styles.roValue">{{ objectName(action.object_type_id) }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">人工审批</span><span :class="styles.roValue">{{ action.requires_approval ? '需要' : '不需要' }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">校验函数</span><span :class="styles.roValue">{{ validationName }}</span></div>
      </div>
    </section>
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">输入参数 · {{ action.parameters.length }}</span>
      <div :class="styles.roBox">
        <p v-if="action.parameters.length === 0" :class="styles.roEmpty">无需参数</p>
        <div v-for="parameter in action.parameters" :key="parameter.id" :class="styles.roItem">
          <div :class="styles.roItemHead">
            <span :class="styles.roItemName">
              {{ parameter.display_name || parameter.name }}<span v-if="parameter.required" :class="styles.required">*</span>
            </span>
            <TypeBadge :type="parameter.type" />
          </div>
          <span :class="styles.roMono">{{ parameter.name }}</span>
        </div>
      </div>
    </section>
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">执行规则 · {{ action.rules.length }}</span>
      <div :class="styles.roBox">
        <p v-if="action.rules.length === 0" :class="styles.roEmpty">暂无执行规则</p>
        <div v-for="rule in [...action.rules].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))" :key="rule.id" :class="styles.roItem">
          <div :class="styles.roItemHead">
            <span :class="styles.roItemName">{{ rule.name }}</span>
            <span :class="rule.enabled ? styles.roOn : styles.roOff">{{ rule.enabled ? '已启用' : '未启用' }}</span>
          </div>
          <span :class="styles.roMono">{{ rule.type }}</span>
          <p v-if="rule.description" :class="styles.roNote">{{ rule.description }}</p>
        </div>
      </div>
    </section>
  </template>

  <template v-else-if="fn">
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">函数定义</span>
      <div :class="styles.roBox">
        <div :class="styles.roRow"><span :class="styles.roLabel">描述</span><span :class="styles.roValue">{{ fn.description || '暂无描述' }}</span></div>
        <div :class="styles.roRow">
          <span :class="styles.roLabel">函数类型</span><span :class="styles.roValue">{{ FUNCTION_TYPE_TEXT[fn.function_type] || fn.function_type }}</span>
        </div>
        <div :class="styles.roRow"><span :class="styles.roLabel">绑定目标</span><span :class="styles.roValue">{{ functionTarget }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">语言 / 返回</span><span :class="styles.roValue">{{ fn.language }} / {{ fn.return_type }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">缓存策略</span><span :class="styles.roValue">{{ cacheText }}</span></div>
        <div :class="styles.roRow"><span :class="styles.roLabel">状态</span><span :class="styles.roValue">{{ fn.enabled ? '已启用' : '已停用' }}</span></div>
      </div>
    </section>
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">输入参数 · {{ fn.parameters.length }}</span>
      <div :class="styles.roBox">
        <p v-if="fn.parameters.length === 0" :class="styles.roEmpty">无需参数</p>
        <div v-for="parameter in fn.parameters" :key="parameter.id" :class="styles.roItem">
          <div :class="styles.roItemHead">
            <span :class="styles.roItemName">
              {{ parameter.display_name || parameter.name }}<span v-if="parameter.required" :class="styles.required">*</span>
            </span>
            <TypeBadge :type="parameter.type" />
          </div>
          <span :class="styles.roMono">{{ parameter.name }}</span>
        </div>
      </div>
    </section>
    <section :class="styles.roSection">
      <span :class="styles.sectionTitle">函数体</span>
      <div :class="styles.roBox">
        <pre :class="styles.roPre">{{ fn.body || '暂无函数体' }}</pre>
      </div>
    </section>
  </template>
</template>

<style module src="./panel.module.css"></style>
