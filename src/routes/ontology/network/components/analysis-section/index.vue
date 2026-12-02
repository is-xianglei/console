<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TabsItem } from '@nuxt/ui'
import { useChartTheme } from '@/components'
import { analysisColors } from '../../network-graph-option'
import {
  DIRECTION_OPTIONS,
  IMPACT_DEPTH_OPTIONS,
  groupImpacts,
  impactTargetText,
  pathLabels,
  stringifyValue,
  type ImpactClass,
  type NetworkMode,
} from '../../network-view'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkAnalysisSection' })

/** 每组先列这么多条，其余收起，避免长列表把统计挤出视野。 */
const GROUP_PREVIEW = 8

const explorer = useNetworkExplorer()
const {
  mode,
  level,
  direction,
  analysisLoading,
  allInstanceOptions,
  targetOptions,
  pathSourceId,
  pathTargetId,
  pathResult,
  pathIndex,
  impactInstance,
  impactProperty,
  proposedValue,
  impactDepth,
  impactResult,
  selectedDetail,
} = explorer
const theme = useChartTheme()

const modeItems: TabsItem[] = [
  { label: '浏览', value: 'browse', icon: 'i-lucide-circle-dot-dashed' },
  { label: '路径', value: 'path', icon: 'i-lucide-route' },
  { label: '推演', value: 'impact', icon: 'i-lucide-sliders-horizontal' },
]

const colors = computed(() => analysisColors(theme.value))
const markerStyle = (key: ImpactClass) => {
  const color = key === 'changed' ? colors.value.change : key === 'direct' ? colors.value.direct : colors.value.indirect
  return key === 'indirect' ? { borderColor: color } : { background: color, borderColor: color }
}

const noInstances = computed(() => level.value === 1 && allInstanceOptions.value.length === 0)

const paths = computed(() => {
  const result = pathResult.value
  if (!result) return []
  return result.paths.map((path, index) => ({ index, hops: path.hops, chain: pathLabels(result, index).join(' → ') }))
})

// 同参考：推演对象就是画布当前选中的实例，这里只读展示。
const impactTarget = computed(() => (impactInstance.value ? impactTargetText(impactInstance.value) : ''))
const impactDetail = computed(() => (impactInstance.value ? selectedDetail.detail.value : null))
const propertyItems = computed(() =>
  (impactDetail.value?.object_type.properties ?? []).map((item) => ({ label: item.display_name || item.name, value: item.name })))
const impactGroups = computed(() => (impactResult.value ? groupImpacts(impactResult.value) : []))
const changeText = computed(() => {
  const change = impactResult.value?.change
  if (!change) return ''
  return `${change.property_label}：${stringifyValue(change.current_value)} → ${stringifyValue(change.proposed_value)}`
})

const expanded = ref(new Set<ImpactClass>())
watch(impactResult, () => { expanded.value = new Set() })

function visibleItems(key: ImpactClass, items: ReturnType<typeof groupImpacts>[number]['items']) {
  return expanded.value.has(key) ? items : items.slice(0, GROUP_PREVIEW)
}

function expand(key: ImpactClass) {
  expanded.value = new Set([...expanded.value, key])
}

function setMode(value: string | number) {
  mode.value = String(value) as NetworkMode
}
</script>

<template>
  <section :class="$style.group" aria-label="分析">
    <UTabs :model-value="mode" :items="modeItems" :content="false" size="sm" aria-label="分析模式" :ui="{ list: 'w-full', trigger: 'grow' }" @update:model-value="setMode" />

    <UCard v-if="mode !== 'browse'" variant="outline" :ui="{ body: 'p-0 sm:p-0' }">
      <div v-if="noInstances" :class="$style.notice">
        <span>当前层级没有实例节点</span>
        <UButton color="neutral" variant="outline" label="切到 L2" @click="level = 2" />
      </div>

      <template v-else-if="mode === 'path'">
        <div :class="$style.form">
          <UFormField label="起点实例">
            <USelectMenu
              :model-value="pathSourceId"
              :items="allInstanceOptions"
              value-key="value"
              :filter-fields="['label']"
              :search-input="{ placeholder: '搜索实例' }"
              virtualize
              placeholder="选择起点"
              aria-label="选择起点"
              :class="$style.control"
              @update:model-value="explorer.setPathSource"
            >
              <template #empty>没有匹配的实例</template>
            </USelectMenu>
          </UFormField>
          <UFormField label="终点实例（与起点同本体）">
            <USelectMenu
              :model-value="pathTargetId"
              :items="targetOptions"
              value-key="value"
              :filter-fields="['label']"
              :search-input="{ placeholder: '搜索实例' }"
              virtualize
              placeholder="选择终点"
              aria-label="选择终点"
              :class="$style.control"
              @update:model-value="explorer.setPathTarget"
            >
              <template #empty>没有匹配的实例</template>
            </USelectMenu>
          </UFormField>
          <UFormField label="方向">
            <USelect v-model="direction" :items="DIRECTION_OPTIONS" aria-label="路径方向" :class="$style.control" />
          </UFormField>
          <div :class="$style.buttons">
            <UButton icon="i-lucide-route" label="查找路径" :loading="analysisLoading" @click="explorer.runPath" />
          </div>
        </div>

        <div v-if="pathResult?.found" :class="$style.results">
          <ul :class="$style.pathList">
            <li v-for="path in paths" :key="path.index">
              <UButton
                color="neutral"
                :variant="pathIndex === path.index ? 'soft' : 'ghost'"
                block
                :aria-pressed="pathIndex === path.index"
                :class="$style.pathItem"
                @click="pathIndex = path.index"
              >
                <span :class="$style.pathHead">
                  <span :class="$style.pathMarker" :style="pathIndex === path.index ? { background: colors.path } : undefined" aria-hidden="true"></span>
                  <span>路径 {{ path.index + 1 }}</span>
                  <span :class="$style.hops">{{ path.hops }} 跳</span>
                </span>
                <span :class="$style.chain" :title="path.chain">{{ path.chain }}</span>
              </UButton>
            </li>
          </ul>
        </div>
      </template>

      <template v-else>
        <div :class="$style.form">
          <UFormField label="拟议变更对象">
            <UInput :model-value="impactTarget" readonly variant="soft" placeholder="先在画布中选择一个实例" :class="$style.control" />
          </UFormField>
          <UFormField label="字段">
            <USelect
              v-model="impactProperty"
              :items="propertyItems"
              :loading="Boolean(impactInstance) && selectedDetail.loading.value"
              :disabled="!impactDetail"
              placeholder="选择字段"
              aria-label="选择影响字段"
              :class="$style.control"
            />
          </UFormField>
          <UFormField label="拟议新值">
            <UInput v-model="proposedValue" :disabled="!impactDetail" placeholder="仅模拟，不写入真实数据" :class="$style.control" @keydown.enter="explorer.runImpact" />
          </UFormField>
          <UFormField label="传播深度">
            <USelect v-model="impactDepth" :items="IMPACT_DEPTH_OPTIONS" aria-label="传播深度" :class="$style.control" />
          </UFormField>
          <div :class="$style.buttons">
            <UButton icon="i-lucide-shield-check" label="只读推演" :loading="analysisLoading" :disabled="!impactDetail" @click="explorer.runImpact" />
          </div>
        </div>

        <div v-if="impactResult" :class="$style.results">
          <p :class="$style.change">{{ changeText }}</p>
          <div v-for="group in impactGroups" :key="group.key" :class="$style.impactGroup">
            <p :class="$style.impactTitle">
              <span :class="[$style.marker, group.key === 'indirect' && $style.markerDashed]" :style="markerStyle(group.key)" aria-hidden="true"></span>
              {{ group.label }}<span :class="$style.hops">{{ group.items.length }}</span>
            </p>
            <ul :class="$style.impactList">
              <li v-for="item in visibleItems(group.key, group.items)" :key="item.node_id">
                <UButton color="neutral" variant="ghost" block :class="$style.impactItem" @click="explorer.focusNode(item.node_id)">
                  <span :class="$style.impactLabel">{{ item.label }}</span>
                  <span :class="$style.impactMeta">{{ item.object_type }}<template v-if="item.depth"> · {{ item.depth }} 跳</template></span>
                </UButton>
              </li>
            </ul>
            <UButton
              v-if="group.items.length > GROUP_PREVIEW && !expanded.has(group.key)"
              color="neutral"
              variant="link"
              :label="`显示全部 ${group.items.length} 条`"
              @click="expand(group.key)"
            />
          </div>
        </div>
      </template>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
