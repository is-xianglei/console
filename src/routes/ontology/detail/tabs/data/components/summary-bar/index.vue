<script setup lang="ts">
import { computed } from 'vue'
import type { InstanceCatalog, OntologyOverview } from '@/interfaces/ontology/model'
import { buildSourceSlices, catalogInstanceTotals } from '../../instance-browser'
import { formatNumber } from '../../instance-format'

defineOptions({ name: 'InstanceSummaryBar' })

const props = defineProps<{
  catalog: InstanceCatalog
  /** 总览接口失败时为 null：只显示总数，不显示来源。 */
  overview: OntologyOverview | null
}>()

const totals = computed(() => catalogInstanceTotals(props.catalog))
const sources = computed(() => buildSourceSlices(props.overview?.data.instances_by_source))
</script>

<template>
  <div :class="$style.bar">
    <span>对象实例 <b :class="$style.value">{{ formatNumber(totals.objects) }}</b></span>
    <span>关系实例 <b :class="$style.value">{{ formatNumber(totals.links) }}</b></span>
    <span v-if="sources.length" :class="$style.sources">
      <span :class="$style.dim">来源</span>
      <UBadge
        v-for="item in sources"
        :key="item.key"
        :label="`${item.label} ${formatNumber(item.count)}`"
        color="neutral"
        variant="outline"
        size="sm"
      />
    </span>
    <span :class="$style.projection">当前发布 {{ catalog.release.version }} 的当前态投影</span>
  </div>
</template>

<style module>
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs) var(--space-md);
  padding: var(--space-sm) var(--space-md);
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.value {
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.sources {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.dim {
  color: var(--text-dim);
}

.projection {
  margin-left: auto;
  color: var(--text-dim);
  font-size: var(--fs-xs);
}
</style>
