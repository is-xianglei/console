<script setup lang="ts">
import { computed, ref } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import * as workspaceApi from '@/http/ontology/workspace'
import { objectDisplayName, type StructureSentinel, type StructureWorkspace } from '../../structure-graph'
import {
  conditionRowsLabel,
  sentinelActionSummaries,
  sentinelOriginLabel,
  sentinelPatternSummary,
  sentinelState,
  sentinelTriggerModeLabel,
  sentinelTriggerSummary,
} from '../../sentinel-detail'

defineOptions({ name: 'OntologyStructureSentinelPanel' })

const props = defineProps<{
  ontologyId: string
  workspace: StructureWorkspace
  sentinel: StructureSentinel
}>()

const emit = defineEmits<{ close: [] }>()

const toast = useToast()
const exporting = ref(false)

const label = computed(() => props.sentinel.displayName || props.sentinel.name)
const state = computed(() => sentinelState(props.sentinel))
const actions = computed(() => sentinelActionSummaries(props.workspace, props.sentinel))
const conditionRows = computed(() => conditionRowsLabel(props.sentinel))
const linkName = (linkTypeId: string) => {
  const link = props.workspace.linkTypes.find((item) => item.id === linkTypeId)
  return link ? link.displayName || link.name : linkTypeId
}

async function onExport() {
  if (exporting.value) return
  exporting.value = true
  try {
    const result = await workspaceApi.exportSentinelSkill(props.ontologyId, props.sentinel.id)
    const url = URL.createObjectURL(new Blob([result.content], { type: 'text/markdown;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = result.fileName
    anchor.click()
    URL.revokeObjectURL(url)
    toast.add({ title: '哨兵 Skill 已下载', color: 'success', icon: 'i-lucide-circle-check' })
  } catch (error) {
    toast.add({ title: '哨兵 Skill 导出失败', description: error instanceof Error ? error.message : undefined, color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <aside :class="$style.panel" :aria-label="`哨兵 ${label} 详情`">
    <header :class="$style.head">
      <span :class="[$style.headIcon, 'icon icon-shield-check']" aria-hidden="true"></span>
      <div :class="$style.headText">
        <h3 :class="$style.title" :title="label">{{ label }}</h3>
        <p :class="$style.technical">{{ sentinel.name }}</p>
      </div>
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭详情" @click="emit('close')" />
    </header>

    <div :class="$style.scroll">
      <p v-if="sentinel.description" :class="$style.description">{{ sentinel.description }}</p>
      <dl :class="$style.rows">
        <div :class="$style.row">
          <dt>状态</dt>
          <dd :class="$style.ends">
            <span :class="[$style.dot, $style[`dot-${state.tone}`]]" aria-hidden="true"></span>
            {{ state.label }}
          </dd>
        </div>
        <div :class="$style.row">
          <dt>来源</dt>
          <dd>{{ sentinelOriginLabel(sentinel) }}</dd>
        </div>
      </dl>

      <section :class="$style.section">
        <h4 :class="$style.sectionTitle">绑定范围</h4>
        <p v-if="!sentinel.bindings.length" :class="$style.empty">无</p>
        <ul v-else :class="$style.list">
          <li v-for="binding in sentinel.bindings" :key="`${binding.alias}:${binding.objectTypeId}`" :class="$style.listItem">
            <div :class="$style.stack">
              <span>
                <span :class="$style.mono">{{ binding.alias }}</span>
                → {{ objectDisplayName(workspace, binding.objectTypeId) }}
              </span>
              <span v-if="binding.filter" :class="$style.subline">{{ binding.filter }}</span>
            </div>
          </li>
          <li v-for="link in sentinel.links" :key="`${link.from}:${link.linkTypeId}:${link.to}`" :class="$style.listItem">
            <span>
              <span :class="$style.mono">{{ link.from }}</span>
              —{{ linkName(link.linkTypeId) }}→
              <span :class="$style.mono">{{ link.to }}</span>
            </span>
          </li>
        </ul>
      </section>

      <section :class="$style.section">
        <h4 :class="$style.sectionTitle">触发时机</h4>
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>触发方式</dt>
            <dd>{{ sentinelTriggerSummary(sentinel).join(' · ') }}</dd>
          </div>
          <div :class="$style.row">
            <dt>触发语义</dt>
            <dd>{{ sentinelTriggerModeLabel(sentinel.triggerMode) }}</dd>
          </div>
          <div v-if="sentinel.pattern" :class="$style.row">
            <dt>事件模式</dt>
            <dd :class="$style.mono">{{ sentinelPatternSummary(sentinel.pattern) }}</dd>
          </div>
        </dl>
      </section>

      <section :class="$style.section">
        <h4 :class="$style.sectionTitle">判定条件</h4>
        <pre v-if="sentinel.condition" :class="$style.code">{{ sentinel.condition }}</pre>
        <p v-else :class="$style.empty">无条件表达式，对所有绑定实例生效</p>
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>条件组合</dt>
            <dd>{{ sentinel.conditionLogic === 'or' ? '任一满足（or）' : '全部满足（and）' }}</dd>
          </div>
          <div v-if="conditionRows !== null" :class="$style.row">
            <dt>条件行</dt>
            <dd>{{ conditionRows }}</dd>
          </div>
          <div v-if="sentinel.primaryAlias" :class="$style.row">
            <dt>主别名</dt>
            <dd :class="$style.mono">{{ sentinel.primaryAlias }}</dd>
          </div>
        </dl>
      </section>

      <section :class="$style.section">
        <h4 :class="$style.sectionTitle">处置动作 <span>{{ actions.length }}</span></h4>
        <p v-if="!actions.length" :class="$style.empty">命中仅记录，不执行动作</p>
        <ul v-else :class="$style.list">
          <li v-for="item in actions" :key="item.id" :class="$style.listItem">
            <div :class="$style.stack">
              <span :class="$style.ellipsis">{{ item.label }}</span>
              <span v-if="item.parameterNames.length" :class="$style.subline">{{ item.parameterNames.join('、') }}</span>
            </div>
            <UTooltip v-if="!item.available" text="当前发布中不存在该动作">
              <i class="icon icon-circle-alert" :class="$style.warnIcon" aria-hidden="true"></i>
            </UTooltip>
            <span v-if="!item.available" class="sr-only">当前发布中不存在该动作</span>
            <UTooltip v-else-if="item.requiresApproval" text="需审批">
              <i class="icon icon-user-check" :class="$style.warnIcon" aria-hidden="true"></i>
            </UTooltip>
            <span v-if="item.available && item.requiresApproval" class="sr-only">需审批</span>
          </li>
        </ul>
      </section>
    </div>

    <footer :class="$style.foot">
      <UButton icon="i-lucide-download" label="导出 Skill" block :loading="exporting" @click="onExport" />
    </footer>
  </aside>
</template>

<style module src="../element-panel/index.module.css"></style>
