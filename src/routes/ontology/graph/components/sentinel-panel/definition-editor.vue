<script setup lang="ts">
import { computed } from 'vue'
import type { LinkType, ObjectType, OntologyAction, OntologyProperty, SentinelBinding, SentinelConditionRow, SentinelLink } from '@/interfaces/ontology/model'
import { compileSentinelCondition, isSentinelNumericType, SENTINEL_OPERATOR_LABELS, sentinelOperatorsForType } from '../../sentinel-compiler'
import {
  createEmptySentinelConditionRow,
  directedLinkChoices,
  linksBetween,
  nextSentinelAlias,
  sentinelRelationHints,
  sentinelSubjectLabel,
  syncPatternStages,
  type SentinelAggregate,
  type SentinelDraft,
  type SentinelPatternDraft,
} from '../../sentinel-draft'
import ActionBindings from './action-bindings.vue'

defineOptions({ name: 'OntologySentinelDefinitionEditor' })

const props = defineProps<{
  draft: SentinelDraft
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  actions: OntologyAction[]
  objectTypeName: (id: string) => string
  propertiesOf: (objectTypeId: string) => OntologyProperty[]
}>()
const emit = defineEmits<{ 'update:draft': [draft: SentinelDraft]; save: []; cancel: [] }>()

const AGGREGATE_FUNCTION_ITEMS = [
  { label: '次数', value: 'count' },
  { label: '平均值', value: 'avg' },
  { label: '求和', value: 'sum' },
  { label: '最小值', value: 'min' },
  { label: '最大值', value: 'max' },
]
const AGGREGATE_COMPARISON_ITEMS = [
  { label: '≥ 达到', value: 'gte' },
  { label: '> 严格超过', value: 'gt' },
  { label: '≤ 降至', value: 'lte' },
  { label: '< 低于', value: 'lt' },
]
const TRIGGER_MODE_ITEMS = [
  { label: '仅在"刚满足"时触发一次（推荐，避免重复）', value: 'on_enter' },
  { label: '满足时触发 + 条件消除时也触发（用于收尾）', value: 'on_enter_leave' },
  { label: '每次都对所有满足的对象执行（电平/批量）', value: 'run_on_all' },
  { label: '事件模式（CEP）：按阶段序列/时间窗/聚合匹配事件', value: 'on_pattern' },
]
const LOGIC_ITEMS = [
  { label: '以下全部', value: 'and' },
  { label: '以下任一', value: 'or' },
]

const patternMode = computed(() => props.draft.triggerMode === 'on_pattern')
const objectItems = computed(() => props.objectTypes.map((item) => ({ label: item.display_name || item.name, value: item.id })))

const update = (patch: Partial<SentinelDraft>) => emit('update:draft', { ...props.draft, ...patch })
const updatePattern = (patch: Partial<SentinelPatternDraft>) => update({ pattern: { ...props.draft.pattern, ...patch } })
const updateAggregate = (patch: Partial<SentinelAggregate>) => {
  if (props.draft.pattern.aggregate) updatePattern({ aggregate: { ...props.draft.pattern.aggregate, ...patch } })
}

const subjectLabel = (alias: string) => sentinelSubjectLabel(alias, props.draft.bindings, props.objectTypeName)
const subjectItems = computed(() => props.draft.bindings.map((binding) => ({ label: subjectLabel(binding.alias), value: binding.alias })))

const propertiesOfAlias = (alias?: string) => props.propertiesOf(props.draft.bindings.find((binding) => binding.alias === alias)?.object_type_id ?? '')
const propertyItems = (alias?: string) => propertiesOfAlias(alias).map((property) => ({ label: property.display_name || property.name, value: property.name }))
const propertyType = (alias: string, propertyName?: string) => propertiesOfAlias(alias).find((property) => property.name === propertyName)?.type

// ---------- 监听对象 ----------

function setBinding(index: number, patch: Partial<SentinelBinding>) {
  const previous = props.draft.bindings[index]
  const bindings = props.draft.bindings.map((binding, bindingIndex) => (bindingIndex === index ? { ...binding, ...patch } : binding))
  const typeChanged = patch.object_type_id !== undefined && patch.object_type_id !== previous?.object_type_id
  update({
    bindings,
    // 旧关系的端点类型已经失效，必须按新类型重新选择
    links: typeChanged && previous ? props.draft.links.filter((link) => link.from !== previous.alias && link.to !== previous.alias) : props.draft.links,
    // 事件模式：阶段与监听对象镜像；显式修改事件条件时覆写对应阶段
    pattern: patternMode.value
      ? syncPatternStages(bindings, props.draft.pattern, patch.filter !== undefined && previous ? { alias: previous.alias, filter: patch.filter ?? null } : undefined)
      : props.draft.pattern,
  })
}

function removeBinding(alias: string) {
  const bindings = props.draft.bindings.filter((binding) => binding.alias !== alias)
  update({
    bindings,
    links: props.draft.links.filter((link) => link.from !== alias && link.to !== alias),
    primaryAlias: props.draft.primaryAlias === alias ? (bindings[0]?.alias ?? '') : props.draft.primaryAlias,
    pattern: patternMode.value ? syncPatternStages(bindings, props.draft.pattern) : props.draft.pattern,
  })
}

function addBinding() {
  const bindings = [...props.draft.bindings, { alias: nextSentinelAlias(props.draft.bindings), object_type_id: '', filter: null }]
  update(patternMode.value ? { bindings, pattern: syncPatternStages(bindings, props.draft.pattern) } : { bindings })
}

function stageWithin(alias: string): string {
  const within = props.draft.pattern.stages.find((stage) => stage.alias === alias)?.within
  return within === null || within === undefined ? '' : String(within)
}

function setStageWithin(alias: string, raw: string) {
  const parsed = raw === '' ? null : Number(raw)
  updatePattern({ stages: props.draft.pattern.stages.map((stage) => (stage.alias === alias ? { ...stage, within: parsed } : stage)) })
}

// ---------- 对象关联 ----------

const encodeLink = (link: SentinelLink) => JSON.stringify({ from: link.from, link_type_id: link.link_type_id, to: link.to })

const relationHints = computed(() => sentinelRelationHints(props.draft.bindings, props.draft.links, props.linkTypes, props.objectTypeName))

const relationPairs = computed(() =>
  props.draft.bindings.flatMap((left, leftIndex) =>
    props.draft.bindings.slice(leftIndex + 1).flatMap((right) => {
      const choices = directedLinkChoices(left, right, props.linkTypes)
      if (choices.length === 0) return []
      const configured = linksBetween(props.draft.links, left.alias, right.alias)
      const value = configured.length === 1 ? encodeLink(configured[0]!) : configured.length > 1 ? '__multiple__' : '__none__'
      const items = [
        ...(configured.length > 1 ? [{ label: `当前保留 ${configured.length} 条关系约束`, value: '__multiple__', disabled: true }] : []),
        { label: '不使用关系（按全组合匹配）', value: '__none__' },
        ...choices.map((choice) => ({ label: `${choice.link.from} —${choice.displayName}→ ${choice.link.to}`, value: encodeLink(choice.link) })),
      ]
      return [{ key: `${left.alias}:${right.alias}`, left: left.alias, right: right.alias, value, items }]
    }),
  ),
)

function setPairLink(leftAlias: string, rightAlias: string, encoded: string) {
  const remaining = props.draft.links.filter(
    (link) => !((link.from === leftAlias && link.to === rightAlias) || (link.from === rightAlias && link.to === leftAlias)),
  )
  if (encoded === '__none__' || encoded === '__multiple__') {
    update({ links: remaining })
    return
  }
  update({ links: [...remaining, JSON.parse(encoded) as SentinelLink] })
}

// ---------- 条件 ----------

function setConditionRow(index: number, patch: Partial<SentinelConditionRow>) {
  update({ condRows: props.draft.condRows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)) })
}

const operatorItems = (row: SentinelConditionRow) =>
  sentinelOperatorsForType(propertyType(row.left_alias, row.left_prop)).map((operator) => ({ label: SENTINEL_OPERATOR_LABELS[operator], value: operator }))

const compiledCondition = computed(() => compileSentinelCondition(props.draft.condRows, props.draft.condLogic))

function setTriggerMode(mode: SentinelDraft['triggerMode']) {
  update({
    triggerMode: mode,
    // 事件模式靠事件驱动推进、定时扫描兜底超时判定，两者都必须开启
    onChange: mode === 'on_pattern' ? true : props.draft.onChange,
    onSchedule: mode === 'on_pattern' ? true : props.draft.onSchedule,
    pattern: mode === 'on_pattern' ? syncPatternStages(props.draft.bindings, props.draft.pattern) : props.draft.pattern,
  })
}
</script>

<template>
  <div :class="$style.editor">
    <label :class="$style.field">
      <span :class="$style.label">哨兵名称</span>
      <UInput :model-value="draft.displayName" size="sm" placeholder="如：大额订单超信用额度" @update:model-value="(value) => update({ displayName: String(value) })" />
    </label>

    <section :class="$style.section">
      <div :class="$style.sectionHead">
        <span :class="$style.sectionTitle">监听对象</span>
        <UButton icon="i-lucide-plus" label="加阶段对象" size="xs" color="neutral" variant="ghost" @click="addBinding" />
      </div>
      <div v-for="(binding, index) in draft.bindings" :key="binding.alias" :class="$style.binding">
        <div :class="$style.row">
          <span :class="$style.word">代号</span>
          <span :class="$style.alias">{{ binding.alias }}</span>
          <span :class="$style.word">=</span>
          <USelect
            :model-value="binding.object_type_id || undefined"
            :items="objectItems"
            :class="$style.grow"
            size="sm"
            placeholder="选择对象类型…"
            @update:model-value="(value) => setBinding(index, { object_type_id: String(value) })"
          />
          <UButton
            v-if="draft.bindings.length > 1"
            icon="i-lucide-x"
            size="xs"
            color="neutral"
            variant="ghost"
            aria-label="移除对象"
            @click="removeBinding(binding.alias)"
          />
        </div>
        <div v-if="patternMode" :class="$style.stage">
          <span :class="$style.word">阶段 {{ index + 1 }} 事件条件</span>
          <UInput
            :model-value="binding.filter || ''"
            :class="[$style.grow, $style.mono]"
            size="sm"
            :placeholder="index === 0 ? `如 a.status == 'submitted'（空=该对象任意变更）` : `如 b.status == 'approved'（空=该对象任意变更）`"
            @update:model-value="(value) => setBinding(index, { filter: String(value) || null })"
          />
          <template v-if="index > 0">
            <span :class="$style.word">限时</span>
            <UInput
              :model-value="stageWithin(binding.alias)"
              type="number"
              :class="$style.wSm"
              size="sm"
              :placeholder="String(draft.pattern.within)"
              @update:model-value="(value) => setStageWithin(binding.alias, String(value ?? ''))"
            />
            <span :class="$style.word">秒</span>
          </template>
        </div>
      </div>
      <div :class="[$style.row, $style.divided]">
        <span :class="$style.word">动作目标对象</span>
        <USelect
          :model-value="draft.primaryAlias || undefined"
          :items="subjectItems"
          :class="$style.wLg"
          size="sm"
          @update:model-value="(value) => update({ primaryAlias: String(value) })"
        />
      </div>
    </section>

    <section v-if="relationHints && relationHints.length > 0" :class="$style.section">
      <span :class="$style.sectionTitle">对象关联</span>
      <div v-for="(hint, index) in relationHints" :key="index" :class="[$style.hint, hint.ambiguous && $style.hintWarn]">
        <UIcon :name="hint.ambiguous ? 'i-lucide-triangle-alert' : 'i-lucide-corner-down-right'" :class="$style.hintIcon" />
        <span>{{ hint.text }}</span>
      </div>
      <div v-for="pair in relationPairs" :key="pair.key" :class="$style.pair">
        <span>{{ subjectLabel(pair.left) }} ↔ {{ subjectLabel(pair.right) }}</span>
        <USelect :model-value="pair.value" :items="pair.items" size="sm" @update:model-value="(value) => setPairLink(pair.left, pair.right, String(value))" />
      </div>
    </section>

    <section v-if="patternMode" :class="$style.section">
      <span :class="$style.sectionTitle">事件模式</span>
      <div :class="$style.row">
        <span :class="$style.word">缺省限时</span>
        <UInput
          :model-value="String(draft.pattern.within)"
          type="number"
          :class="$style.wSm"
          size="sm"
          @update:model-value="(value) => updatePattern({ within: Number(value) || 3600 })"
        />
        <span :class="$style.word">秒</span>
        <UCheckbox
          :model-value="draft.pattern.absenceEnabled"
          label="缺失分支"
          size="sm"
          @update:model-value="(value) => updatePattern({ absenceEnabled: Boolean(value) })"
        />
      </div>
      <div :class="$style.divided">
        <span :class="$style.subTitle">窗口聚合</span>
        <div v-if="draft.pattern.aggregate" :class="$style.row">
          <USelect
            :model-value="draft.pattern.aggregate.function"
            :items="AGGREGATE_FUNCTION_ITEMS"
            :class="$style.wSm"
            size="sm"
            @update:model-value="(value) => updateAggregate({ function: value as SentinelAggregate['function'] })"
          />
          <USelect
            :model-value="draft.pattern.aggregate.comparison || 'gte'"
            :items="AGGREGATE_COMPARISON_ITEMS"
            :class="$style.wMd"
            size="sm"
            @update:model-value="(value) => updateAggregate({ comparison: value as SentinelAggregate['comparison'] })"
          />
          <UInput
            :model-value="String(draft.pattern.aggregate.threshold)"
            type="number"
            :class="$style.wSm"
            size="sm"
            @update:model-value="(value) => updateAggregate({ threshold: Number(value) })"
          />
          <span :class="$style.word">时触发；属性</span>
          <USelect
            :model-value="draft.pattern.aggregate.property || undefined"
            :items="propertyItems(draft.bindings[0]?.alias)"
            :class="$style.wMd"
            size="sm"
            placeholder="选择属性"
            @update:model-value="(value) => updateAggregate({ property: String(value) })"
          />
          <span :class="$style.word">窗口</span>
          <UInput
            :model-value="String(draft.pattern.aggregate.window)"
            type="number"
            :class="$style.wSm"
            size="sm"
            @update:model-value="(value) => updateAggregate({ window: Number(value) })"
          />
          <span :class="$style.word">秒</span>
          <UButton icon="i-lucide-x" label="移除聚合" size="xs" color="neutral" variant="ghost" @click="updatePattern({ aggregate: null })" />
        </div>
        <div v-else>
          <UButton
            icon="i-lucide-plus"
            label="启用窗口聚合"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="updatePattern({ aggregate: { property: '', function: 'count', window: 300, threshold: 3, comparison: 'gte' } })"
          />
        </div>
      </div>
      <div :class="$style.divided">
        <span :class="$style.subTitle">模式完成条件</span>
        <UTextarea
          :model-value="draft.pattern.condition"
          :class="$style.mono"
          :rows="2"
          size="sm"
          placeholder="如 a.amount > 1000（留空=不附加条件）"
          @update:model-value="(value) => updatePattern({ condition: String(value) })"
        />
      </div>
    </section>

    <section v-else :class="$style.section">
      <div :class="$style.sectionHead">
        <span :class="$style.sectionTitle">触发条件</span>
        <UCheckbox :model-value="draft.advanced" label="高级模式" size="sm" @update:model-value="(value) => update({ advanced: Boolean(value) })" />
      </div>

      <UTextarea
        v-if="draft.advanced"
        :model-value="draft.conditionRaw"
        :class="$style.mono"
        :rows="3"
        size="sm"
        placeholder="如 a.amount > b.credit_limit and a.status == 'submitted'"
        @update:model-value="(value) => update({ conditionRaw: String(value) })"
      />
      <template v-else>
        <div v-if="draft.condRows.length > 1" :class="$style.row">
          <span :class="$style.word">满足</span>
          <UTabs
            :model-value="draft.condLogic"
            :items="LOGIC_ITEMS"
            :content="false"
            size="xs"
            @update:model-value="(value) => update({ condLogic: value as SentinelDraft['condLogic'] })"
          />
          <span :class="$style.word">条件</span>
        </div>

        <p v-if="draft.condRows.length === 0" :class="$style.word">还没有条件</p>

        <div v-for="(row, index) in draft.condRows" :key="index" :class="$style.condRow">
          <div :class="$style.row">
            <span :class="$style.word">当</span>
            <USelect
              :model-value="row.left_alias || undefined"
              :items="subjectItems"
              :class="$style.wMd"
              size="sm"
              @update:model-value="(value) => setConditionRow(index, { left_alias: String(value), left_prop: '' })"
            />
            <span :class="$style.word">的</span>
            <USelect
              :model-value="row.left_prop || undefined"
              :items="propertyItems(row.left_alias)"
              :class="$style.wMd"
              size="sm"
              placeholder="选择属性"
              @update:model-value="(value) => setConditionRow(index, { left_prop: String(value), op: sentinelOperatorsForType(propertyType(row.left_alias, String(value)))[0]! })"
            />
            <USelect
              :model-value="row.op"
              :items="operatorItems(row)"
              :class="$style.wSm"
              size="sm"
              @update:model-value="(value) => setConditionRow(index, { op: value as SentinelConditionRow['op'] })"
            />
            <UInput
              v-if="row.right_kind === 'value'"
              :model-value="String(row.right_value ?? '')"
              :class="$style.wMd"
              size="sm"
              :placeholder="isSentinelNumericType(propertyType(row.left_alias, row.left_prop)) ? '如 1000' : '如 已提交'"
              @update:model-value="(value) => setConditionRow(index, { right_value: String(value) })"
            />
            <template v-else>
              <USelect
                :model-value="row.right_alias || undefined"
                :items="subjectItems"
                :class="$style.wMd"
                size="sm"
                placeholder="对象"
                @update:model-value="(value) => setConditionRow(index, { right_alias: String(value), right_prop: '' })"
              />
              <span :class="$style.word">的</span>
              <USelect
                :model-value="row.right_prop || undefined"
                :items="propertyItems(row.right_alias)"
                :class="$style.wMd"
                size="sm"
                placeholder="属性"
                @update:model-value="(value) => setConditionRow(index, { right_prop: String(value) })"
              />
            </template>
            <UButton
              icon="i-lucide-x"
              size="xs"
              color="neutral"
              variant="ghost"
              aria-label="删除条件"
              class="ml-auto"
              @click="update({ condRows: draft.condRows.filter((_, rowIndex) => rowIndex !== index) })"
            />
          </div>
          <div>
            <UButton
              icon="i-lucide-arrow-left-right"
              :label="row.right_kind === 'value' ? '改为对比另一个对象的属性' : '改为对比固定值'"
              size="xs"
              color="neutral"
              variant="link"
              @click="setConditionRow(index, { right_kind: row.right_kind === 'value' ? 'property' : 'value' })"
            />
          </div>
        </div>

        <div>
          <UButton
            icon="i-lucide-plus"
            label="添加条件"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="update({ condRows: [...draft.condRows, createEmptySentinelConditionRow(draft.bindings[0]?.alias || 'a')] })"
          />
        </div>

        <div v-if="draft.condRows.length > 0" :class="$style.preview">
          生成的规则：<code :class="$style.code">{{ compiledCondition || '（条件不完整）' }}</code>
        </div>
      </template>
    </section>

    <ActionBindings
      :draft="draft"
      :actions="actions"
      :properties-of="propertiesOf"
      :subject-label="subjectLabel"
      @update:draft="(next) => emit('update:draft', next)"
    />

    <section :class="$style.section">
      <span :class="$style.sectionTitle">触发时机</span>
      <div :class="$style.checks">
        <UCheckbox
          :model-value="patternMode || draft.onChange"
          :disabled="patternMode"
          label="数据变化时"
          size="sm"
          @update:model-value="(value) => update({ onChange: Boolean(value) })"
        >
          <template #label="{ label }">
            {{ label }}<span v-if="patternMode" :class="$style.lockReason">（模式必需）</span>
          </template>
        </UCheckbox>
        <UCheckbox
          :model-value="patternMode || draft.onSchedule"
          :disabled="patternMode"
          label="定期扫描"
          size="sm"
          @update:model-value="(value) => update({ onSchedule: Boolean(value) })"
        >
          <template #label="{ label }">
            {{ label }}<span v-if="patternMode" :class="$style.lockReason">（超时兜底必需）</span>
          </template>
        </UCheckbox>
        <span v-if="draft.onSchedule" :class="$style.row">
          <span :class="$style.word">每</span>
          <UInput
            :model-value="String(draft.scanIntervalSeconds)"
            type="number"
            :class="$style.wSm"
            size="sm"
            @update:model-value="(value) => update({ scanIntervalSeconds: Number(value) })"
          />
          <span :class="$style.word">秒</span>
        </span>
      </div>
      <div :class="$style.field">
        <span :class="$style.subTitle">触发方式</span>
        <USelect
          :model-value="draft.triggerMode"
          :items="TRIGGER_MODE_ITEMS"
          size="sm"
          @update:model-value="(value) => setTriggerMode(value as SentinelDraft['triggerMode'])"
        />
      </div>
      <UCheckbox :model-value="draft.muted" label="静默" size="sm" @update:model-value="(value) => update({ muted: Boolean(value) })" />
    </section>

    <div :class="$style.footer">
      <UButton :label="draft.id ? '保存' : '创建'" :disabled="!draft.displayName.trim()" block :class="$style.grow" @click="emit('save')" />
      <UButton label="取消" color="neutral" variant="outline" @click="emit('cancel')" />
    </div>
  </div>
</template>

<style module src="./index.module.css"></style>
