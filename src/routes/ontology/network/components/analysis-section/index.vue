<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TabsItem } from '@nuxt/ui'
import { useChartTheme } from '@/components'
import { analysisColors } from '../../network-graph-option'
import { groupImpacts, pathLabels, stringifyValue, type ImpactClass, type NetworkMode } from '../../network-view'
import { useNetworkExplorer } from '../../use-network-explorer'

defineOptions({ name: 'OntologyNetworkAnalysisSection' })

/** 每组先列这么多条，其余收起，避免长列表把统计挤出视野。 */
const GROUP_PREVIEW = 8

const explorer = useNetworkExplorer()
const {
  mode,
  level,
  allInstanceOptions,
  targetOptions,
  pathSourceId,
  pathTargetId,
  pathResult,
  pathIndex,
  pathLoading,
  pathError,
  impactInstanceId,
  impactProperty,
  proposedValue,
  impactResult,
  impactLoading,
  impactError,
  impactDetail,
} = explorer
const theme = useChartTheme()

const modeItems: TabsItem[] = [
  { label: '浏览', value: 'browse', icon: 'i-lucide-mouse-pointer-2' },
  { label: '路径', value: 'path', icon: 'i-lucide-route' },
  { label: '推演', value: 'impact', icon: 'i-lucide-activity' },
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

const propertyItems = computed(() =>
  (impactDetail.detail.value?.objectType.properties ?? []).map((item) => ({ label: item.displayName || item.name, value: item.name })))
const impactGroups = computed(() => (impactResult.value ? groupImpacts(impactResult.value) : []))
const changeText = computed(() => {
  const change = impactResult.value?.change
  if (!change) return ''
  return `${change.propertyLabel}：${stringifyValue(change.currentValue)} → ${stringifyValue(change.proposedValue)}`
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
          <UFormField label="起点">
            <USelectMenu
              :model-value="pathSourceId"
              :items="allInstanceOptions"
              value-key="value"
              :filter-fields="['label', 'description']"
              :search-input="{ placeholder: '搜索实例' }"
              virtualize
              placeholder="选择实例"
              :class="$style.control"
              @update:model-value="explorer.setPathSource"
            >
              <template #empty>没有匹配的实例</template>
            </USelectMenu>
          </UFormField>
          <UFormField label="终点">
            <USelectMenu
              :model-value="pathTargetId"
              :items="targetOptions"
              value-key="value"
              :filter-fields="['label', 'description']"
              :search-input="{ placeholder: '搜索实例' }"
              virtualize
              placeholder="选择实例"
              :class="$style.control"
              @update:model-value="explorer.setPathTarget"
            >
              <template #empty>没有匹配的实例</template>
            </USelectMenu>
          </UFormField>
          <div :class="$style.buttons">
            <UButton icon="i-lucide-route" label="查找路径" :loading="pathLoading" :disabled="!pathSourceId || !pathTargetId" @click="explorer.runPath" />
            <UButton v-if="pathResult" color="neutral" variant="ghost" label="清除" @click="explorer.clearPath" />
          </div>
          <UAlert v-if="pathError" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="pathError" />
        </div>

        <div v-if="pathResult" :class="$style.results">
          <p v-if="!pathResult.found" :class="$style.resultHead">{{ pathResult.maxDepth }} 跳内没有找到路径</p>
          <template v-else>
            <p :class="$style.resultHead">找到 {{ pathResult.paths.length }} 条路径</p>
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
          </template>
        </div>
      </template>

      <template v-else>
        <div :class="$style.form">
          <UFormField label="实例">
            <USelectMenu
              :model-value="impactInstanceId"
              :items="allInstanceOptions"
              value-key="value"
              :filter-fields="['label', 'description']"
              :search-input="{ placeholder: '搜索实例' }"
              virtualize
              placeholder="选择实例"
              :class="$style.control"
              @update:model-value="explorer.setImpactInstance"
            >
              <template #empty>没有匹配的实例</template>
            </USelectMenu>
          </UFormField>
          <UFormField label="属性" :error="impactDetail.error.value ?? undefined">
            <USelect
              v-model="impactProperty"
              :items="propertyItems"
              :loading="impactDetail.loading.value"
              :disabled="!impactInstanceId || !propertyItems.length"
              placeholder="选择属性"
              :class="$style.control"
            />
          </UFormField>
          <UFormField label="拟变更值">
            <UInput v-model="proposedValue" :disabled="!impactProperty" placeholder="输入新值" :class="$style.control" @keydown.enter="explorer.runImpact" />
          </UFormField>
          <div :class="$style.buttons">
            <UButton icon="i-lucide-activity" label="模拟影响" :loading="impactLoading" :disabled="!impactProperty || !proposedValue.trim()" @click="explorer.runImpact" />
            <UButton v-if="impactResult" color="neutral" variant="ghost" label="清除" @click="explorer.clearImpact" />
          </div>
          <UAlert v-if="impactError" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="impactError" />
        </div>

        <div v-if="impactResult" :class="$style.results">
          <p :class="$style.resultHead">
            直接 {{ impactResult.summary.direct }} · 间接 {{ impactResult.summary.indirect }}<span v-if="impactResult.truncated"> · 已截断</span>
          </p>
          <p :class="$style.change">{{ changeText }}</p>
          <div v-for="group in impactGroups" :key="group.key" :class="$style.impactGroup">
            <p :class="$style.impactTitle">
              <span :class="[$style.marker, group.key === 'indirect' && $style.markerDashed]" :style="markerStyle(group.key)" aria-hidden="true"></span>
              {{ group.label }}<span :class="$style.hops">{{ group.items.length }}</span>
            </p>
            <ul :class="$style.impactList">
              <li v-for="item in visibleItems(group.key, group.items)" :key="item.nodeId">
                <UButton color="neutral" variant="ghost" block :class="$style.impactItem" @click="explorer.focusNode(item.nodeId)">
                  <span :class="$style.impactLabel">{{ item.label }}</span>
                  <span :class="$style.impactMeta">{{ item.objectType }}<template v-if="item.depth"> · {{ item.depth }} 跳</template></span>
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
          <p :class="$style.disclaimer">
            <UIcon name="i-lucide-info" :class="$style.disclaimerIcon" aria-hidden="true" />
            <span>{{ impactResult.disclaimer }}</span>
          </p>
        </div>
      </template>
    </UCard>
  </section>
</template>

<style module src="./index.module.css"></style>
