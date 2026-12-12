<script setup lang="ts">
import { computed, ref } from 'vue'
import { useToast } from '@nuxt/ui/composables'
import * as workspaceApi from '@/http/ontology/workspace'
import { safeDownloadName } from '../../../../types'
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
  ontologyId: number
  ontologyName: string
  workspace: StructureWorkspace
  sentinel: StructureSentinel
}>()

const emit = defineEmits<{ close: [] }>()

const toast = useToast()
const exporting = ref(false)

const label = computed(() => props.sentinel.display_name || props.sentinel.name)
const state = computed(() => sentinelState(props.sentinel))
const actions = computed(() => sentinelActionSummaries(props.workspace, props.sentinel))
const conditionRows = computed(() => conditionRowsLabel(props.sentinel))
const linkName = (linkTypeId: string) => {
  const link = props.workspace.linkTypes.find((item) => item.id === linkTypeId)
  return link ? link.display_name || link.name : linkTypeId
}

async function onExport() {
  if (exporting.value) return
  exporting.value = true
  try {
    const result = await workspaceApi.exportSentinelSkill(props.ontologyId, props.sentinel.id)
    const url = URL.createObjectURL(result.blob)
    const anchor = document.createElement('a')
    anchor.href = url
    // 下载名照参考：{本体名}-{哨兵显示名}.zip
    anchor.download = `${safeDownloadName(`${props.ontologyName || '本体'}-${label.value}`)}.zip`
    anchor.click()
    URL.revokeObjectURL(url)
    toast.add({ title: '哨兵 Skill 已下载', color: 'success', icon: 'i-lucide-circle-check' })
  } catch {
    toast.add({ title: '哨兵 Skill 导出失败', description: '下载未完成，请重试', color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <aside :class="$style.panel" :aria-label="`哨兵 ${label} 执行逻辑`">
    <header :class="$style.head">
      <span :class="[$style.headIcon, 'icon icon-shield-check']" aria-hidden="true"></span>
      <div :class="$style.headText">
        <h3 :class="$style.title" :title="label">{{ label }}</h3>
        <p :class="$style.technical">{{ sentinel.name }} · {{ sentinelOriginLabel(sentinel) }}</p>
      </div>
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" square aria-label="关闭详情" @click="emit('close')" />
    </header>

    <div :class="$style.scroll">
      <dl :class="$style.rows">
        <div :class="$style.row">
          <dt>类型</dt>
          <dd>哨兵规则</dd>
        </div>
        <div :class="$style.row">
          <dt>状态</dt>
          <dd :class="$style.ends">
            <span :class="[$style.dot, $style[`dot-${state.tone}`]]" aria-hidden="true"></span>
            {{ state.label }}
          </dd>
        </div>
        <div :class="$style.row">
          <dt>说明</dt>
          <dd>{{ sentinel.description || '—' }}</dd>
        </div>
      </dl>

      <section :class="$style.section">
        <h4 :class="$style.sectionTitle">绑定范围</h4>
        <p v-if="!sentinel.bindings.length && !sentinel.links.length" :class="$style.empty">无绑定</p>
        <ul v-else :class="$style.list">
          <li v-for="binding in sentinel.bindings" :key="`${binding.alias}:${binding.object_type_id}`" :class="$style.listItem">
            <div :class="$style.stack">
              <span>
                <span :class="$style.mono">{{ binding.alias }}</span>
                → {{ objectDisplayName(workspace, binding.object_type_id) }}
              </span>
              <span v-if="binding.filter" :class="$style.subline">过滤 {{ binding.filter }}</span>
            </div>
          </li>
          <li v-if="!sentinel.bindings.length" :class="[$style.listItem, $style.disabled]">无绑定</li>
          <li v-for="link in sentinel.links" :key="`${link.from}:${link.link_type_id}:${link.to}`" :class="$style.listItem">
            <span>
              <span :class="$style.mono">{{ link.from }}</span>
              —[{{ linkName(link.link_type_id) }}]→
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
            <dd>{{ sentinelTriggerModeLabel(sentinel.trigger_mode) }}</dd>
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
        <p v-else :class="$style.empty">无条件表达式（对所有绑定实例生效）</p>
        <dl :class="$style.rows">
          <div :class="$style.row">
            <dt>条件组合</dt>
            <dd>{{ sentinel.condition_logic || 'and' }}</dd>
          </div>
          <div v-if="conditionRows !== null" :class="$style.row">
            <dt>条件行</dt>
            <dd>{{ conditionRows }}</dd>
          </div>
          <div :class="$style.row">
            <dt>主别名</dt>
            <dd :class="sentinel.primary_alias ? $style.mono : undefined">{{ sentinel.primary_alias || '—' }}</dd>
          </div>
        </dl>
      </section>

      <section :class="$style.section">
        <h4 :class="$style.sectionTitle">处置动作 <span>· {{ actions.length }}</span></h4>
        <p v-if="!actions.length" :class="$style.empty">无处置动作（命中仅记录触发日志）</p>
        <ul v-else :class="$style.list">
          <li v-for="item in actions" :key="item.id" :class="[$style.actionItem, { [$style.actionUnavailable]: !item.available }]">
            <div :class="$style.actionHead">
              <span :class="$style.ellipsis">{{ item.label }}</span>
              <span :class="$style.actionNote">{{ item.available ? (item.requiresApproval ? '需人工审批' : '无需审批') : '当前发布快照中不可用' }}</span>
            </div>
            <p v-if="item.parameterNames.length" :class="$style.subline">参数绑定：{{ item.parameterNames.join('、') }}</p>
          </li>
        </ul>
      </section>
    </div>

    <footer :class="$style.foot">
      <UButton icon="i-lucide-download" :label="exporting ? '正在导出…' : '导出 Skill'" block :loading="exporting" @click="onExport" />
    </footer>
  </aside>
</template>

<style module src="../element-panel/index.module.css"></style>
