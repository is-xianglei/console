<script setup lang="ts">
import { computed } from 'vue'
import { kindLabel, type DefinitionKind, type ElementRef } from '../../model'
import type { GraphWorkspaceStore } from '../../store'
import { buildCards, FUNCTION_TYPE_META } from './cards'
import TypeBadge from '../type-badge/index.vue'

defineOptions({ name: 'OntologyElementDrawer' })

const props = defineProps<{
  workspace: GraphWorkspaceStore
  kind: DefinitionKind | null
}>()
const emit = defineEmits<{
  close: []
  select: [ref: ElementRef]
  requestDelete: [ref: ElementRef]
  run: [actionId: string]
  test: [functionId: string]
}>()

const open = computed({
  get: () => props.kind !== null,
  set: (value: boolean) => {
    if (!value) emit('close')
  },
})

const editable = computed(() => props.workspace.editable.value)

const cards = computed(() => (props.kind ? buildCards(props.workspace.structure.value, props.kind) : []))
const label = computed(() => (props.kind ? kindLabel(props.kind) : ''))

function functionMeta(type: keyof typeof FUNCTION_TYPE_META) {
  return FUNCTION_TYPE_META[type] ?? FUNCTION_TYPE_META.object
}
</script>

<template>
  <USlideover v-model:open="open" :title="kind ? `${label}列表` : ''" :description="kind ? `共 ${cards.length} 个${label}` : ''" side="right">
    <template #body>
      <UEmpty v-if="cards.length === 0" icon="i-lucide-inbox" :title="`暂无${label}`" variant="naked" />
      <div v-else :class="$style.list">
        <article v-for="card in cards" :key="card.id" :class="$style.card">
          <div :class="$style.head">
            <span
              v-if="card.kind === 'object'"
              :class="$style.icon"
              :style="{ background: `color-mix(in srgb, ${card.color ?? 'var(--ui-primary)'} 16%, transparent)`, color: card.color ?? 'var(--ui-primary)' }"
            >
              <UIcon :name="card.icon" />
            </span>
            <span :class="$style.titles">
              <span :class="$style.titleRow">
                <UBadge
                  v-if="card.kind === 'function'"
                  :icon="functionMeta(card.functionType).icon"
                  :label="functionMeta(card.functionType).label"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                />
                <span :class="$style.title" :title="card.title">{{ card.title }}</span>
              </span>
              <span :class="$style.name">{{ card.name }}</span>
            </span>
            <span :class="$style.ops">
              <!-- 执行、测试各阶段都可点（照参考 ActionList / FunctionList），非当前发布由运行态面板只读展示 -->
              <UTooltip v-if="card.kind === 'function'" text="测试函数">
                <UButton
                  icon="i-lucide-play"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  square
                  aria-label="测试函数"
                  @click="emit('test', card.id)"
                />
              </UTooltip>
              <UTooltip :text="editable ? `编辑${label}` : `查看${label}详情`">
                <UButton
                  :icon="editable ? 'i-lucide-pencil' : 'i-lucide-eye'"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  square
                  :aria-label="editable ? `编辑${label}` : `查看${label}详情`"
                  @click="emit('select', { kind: card.kind, id: card.id })"
                />
              </UTooltip>
              <UTooltip v-if="card.kind === 'action'" text="执行动作">
                <UButton
                  icon="i-lucide-play"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  square
                  aria-label="执行动作"
                  @click="emit('run', card.id)"
                />
              </UTooltip>
              <UTooltip v-if="editable" :text="`删除${label}`">
                <UButton
                  icon="i-lucide-trash-2"
                  color="error"
                  variant="ghost"
                  size="xs"
                  square
                  :aria-label="`删除${label}`"
                  @click="emit('requestDelete', { kind: card.kind, id: card.id })"
                />
              </UTooltip>
            </span>
          </div>

          <p v-if="card.description" :class="$style.description">{{ card.description }}</p>

          <!-- 对象：主键、属性数、前 8 个属性 -->
          <template v-if="card.kind === 'object'">
            <div :class="$style.tags">
              <span :class="$style.tagLabel">主键</span>
              <UBadge :label="card.primaryKey || '—'" color="primary" variant="subtle" size="sm" :class="$style.mono" />
              <UBadge :label="`${card.propertyCount} 个属性`" color="neutral" variant="subtle" size="sm" />
            </div>
            <div v-if="card.propertyCount > 0" :class="$style.section">
              <div :class="$style.sectionHead">属性列表 ({{ card.propertyCount }})</div>
              <div v-for="field in card.properties" :key="field.id" :class="$style.line">
                <span :class="$style.lineLabel">{{ field.label }}</span>
                <span :class="$style.lineType">{{ field.type }}</span>
                <span v-if="field.required" :class="$style.required">必填</span>
              </div>
              <div v-if="card.moreProperties > 0" :class="$style.more">…还有 {{ card.moreProperties }} 个属性</div>
            </div>
          </template>

          <!-- 关系：两端、基数、角色、关系属性 -->
          <template v-else-if="card.kind === 'link'">
            <div :class="$style.tags">
              <UBadge :label="card.source" color="neutral" variant="subtle" size="sm" />
              <span :class="$style.tagLabel">→</span>
              <UBadge :label="card.target" color="neutral" variant="subtle" size="sm" />
              <UBadge :label="card.cardinality" color="primary" variant="subtle" size="sm" />
            </div>
            <div v-if="card.sourceRole" :class="$style.role">
              <span :class="$style.tagLabel">源角色</span>
              <span>{{ card.sourceRole }}</span>
            </div>
            <div v-if="card.targetRole" :class="$style.role">
              <span :class="$style.tagLabel">目标角色</span>
              <span>{{ card.targetRole }}</span>
            </div>
            <div v-if="card.properties.length > 0" :class="$style.section">
              <div :class="$style.sectionHead">关系属性 ({{ card.properties.length }})</div>
              <div v-for="field in card.properties" :key="field.id" :class="$style.line">
                <span :class="$style.lineLabel">{{ field.label }}</span>
                <span :class="$style.lineType">{{ field.type }}</span>
                <span v-if="field.required" :class="$style.required">必填</span>
              </div>
            </div>
          </template>

          <!-- 动作：关联对象、参数、规则启停 -->
          <template v-else-if="card.kind === 'action'">
            <div :class="$style.tags">
              <span :class="$style.tagLabel">关联对象</span>
              <UBadge :label="card.objectLabel" color="neutral" variant="subtle" size="sm" />
            </div>
            <div v-if="card.parameters.length > 0" :class="$style.section">
              <div :class="$style.sectionHead">参数列表</div>
              <div v-for="field in card.parameters" :key="field.id" :class="[$style.line, $style.lineSpread]">
                <span :class="$style.lineLabel">
                  {{ field.label }}<span v-if="field.required" :class="$style.required">*</span>
                </span>
                <TypeBadge :type="field.type" />
              </div>
            </div>
            <div v-if="card.rules.length > 0" :class="$style.section">
              <div :class="$style.sectionHead">执行规则</div>
              <div v-for="rule in card.rules" :key="rule.id" :class="$style.line">
                <span :class="[$style.dot, { [$style.dotOff]: !rule.enabled }]" :aria-label="rule.enabled ? '启用' : '停用'" />
                <span :class="$style.lineLabel">{{ rule.name }}</span>
                <span :class="$style.lineType">({{ rule.type }})</span>
              </div>
            </div>
          </template>

          <!-- 函数：绑定、返回类型、前 3 个参数 -->
          <template v-else-if="card.kind === 'function'">
            <div :class="$style.tags">
              <span :class="$style.tagLabel">绑定</span>
              <UBadge :label="card.target" color="neutral" variant="subtle" size="sm" />
              <span :class="$style.tagLabel">→</span>
              <UBadge :label="card.returnType" color="primary" variant="subtle" size="sm" :class="$style.mono" />
            </div>
            <div v-if="card.parameters.length > 0" :class="$style.section">
              <div :class="$style.sectionHead">参数</div>
              <div v-for="field in card.parameters" :key="field.id" :class="[$style.line, $style.lineSpread]">
                <span :class="$style.lineLabel">
                  {{ field.label }}<span v-if="field.required" :class="$style.required">*</span>
                </span>
                <span :class="$style.lineType">{{ field.type }}</span>
              </div>
              <div v-if="card.moreParameters > 0" :class="$style.more">+{{ card.moreParameters }} 更多…</div>
            </div>
          </template>
        </article>
      </div>
    </template>
  </USlideover>
</template>

<style module src="./index.module.css"></style>
