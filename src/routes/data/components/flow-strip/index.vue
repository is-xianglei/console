<script setup lang="ts">
import { computed } from 'vue'
import { resolveFlowNodes, type FlowNodeKey } from './flow-model'

/** 数据生产线流程条：节点之间用虚线箭头连接，当前页节点高亮，没有页面的节点显示「即将开放」。 */
defineOptions({ name: 'DataFlowStrip' })

const props = defineProps<{
  current: FlowNodeKey
}>()

const nodes = computed(() => resolveFlowNodes(props.current))
</script>

<template>
  <nav :class="$style.strip" aria-label="数据生产线">
    <template v-for="(node, index) in nodes" :key="node.key">
      <span v-if="index > 0" :class="$style.arrow" aria-hidden="true">
        <span :class="$style.dash" />
        <UIcon name="i-lucide-arrow-right" :class="$style.arrowIcon" />
      </span>

      <UButton
        v-if="node.state === 'current'"
        :icon="node.icon"
        :label="node.label"
        color="success"
        variant="soft"
        :class="$style.node"
        :data-state="node.state"
        aria-current="page"
        disabled
      >
        <template #trailing>
          <UBadge label="当前" color="success" variant="solid" size="xs" />
        </template>
      </UButton>

      <UTooltip v-else-if="node.state === 'unavailable'" :text="node.reason">
        <span :class="$style.wrap" tabindex="0" :aria-label="`${node.label}，${node.reason}`">
          <UButton
            :icon="node.icon"
            :label="node.label"
            color="neutral"
            variant="soft"
            :class="$style.node"
            :data-state="node.state"
            disabled
            tabindex="-1"
            aria-hidden="true"
          >
            <template #trailing>
              <UBadge label="即将开放" color="neutral" variant="subtle" size="xs" />
            </template>
          </UButton>
        </span>
      </UTooltip>

      <UButton
        v-else
        :to="node.route ?? undefined"
        :icon="node.icon"
        :label="node.label"
        color="primary"
        variant="soft"
        :class="$style.node"
        :data-state="node.state"
      />
    </template>
  </nav>
</template>

<style module>
/* 窄屏时整条横向滚动，节点不换行 */
.strip {
  display: flex;
  width: max-content;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  overflow-x: auto;
  scrollbar-width: thin;
}

.wrap {
  display: inline-flex;
  flex: none;
  border-radius: var(--radius-md);
  outline: none;
}

.wrap:focus-visible {
  box-shadow: 0 0 0 2px var(--ui-primary);
}

.node {
  flex: none;
  gap: 6px;
  white-space: nowrap;
  font-weight: 600;
}

/* 当前节点和不可用节点都不可点：当前节点不随禁用态变淡，不可用节点保持灰色 */
.node[data-state='current'] {
  opacity: 1;
  cursor: default;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-success) 45%, transparent);
}

.node[data-state='unavailable'] {
  opacity: 0.75;
  cursor: not-allowed;
}

.arrow {
  display: flex;
  width: clamp(10px, 1.1vw, 16px);
  flex: none;
  align-items: center;
  margin: 0 4px;
  color: var(--text-dim);
}

.dash {
  height: 0;
  flex: 1;
  border-top: 1px dashed var(--border-visible);
}

.arrowIcon {
  width: 12px;
  height: 12px;
  flex: none;
  margin-left: -4px;
}
</style>
