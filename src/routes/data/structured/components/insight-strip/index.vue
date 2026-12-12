<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useDataAssetsVersion } from '@/hooks/useDataAssets'
import * as datasetsApi from '@/http/data-integration/datasets'
import { errorText } from '../../field-contract'
import { computeLakeInsights, type LakeInsight } from '../../lake-model'

/**
 * 资产湖总览：5 张 KPI，只用接口返回的真实数据，任一接口失败就提示并可重试，不补造指标。
 * 挂载时请求一次；收到「数据资产变更」广播后回到加载态重新请求。
 */
defineOptions({ name: 'LakeInsightStrip' })

const dataAssetsVersion = useDataAssetsVersion()
const loading = ref(true)
const error = ref('')
const metrics = ref<LakeInsight[] | null>(null)
let requestId = 0

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const [curated, overview] = await Promise.all([datasetsApi.listCurated(), datasetsApi.getDatasetsOverview()])
    if (current !== requestId) return
    metrics.value = computeLakeInsights(curated, overview.items)
  } catch (caught) {
    if (current !== requestId) return
    metrics.value = null
    error.value = errorText(caught, '总览数据加载失败')
  } finally {
    if (current === requestId) loading.value = false
  }
}

void load()
watch(dataAssetsVersion, () => { void load() })

onBeforeUnmount(() => {
  requestId += 1
})
</script>

<template>
  <div v-if="loading" :class="$style.grid" aria-label="总览加载中" aria-busy="true">
    <USkeleton v-for="index in 5" :key="index" :class="$style.skeleton" />
  </div>

  <UAlert
    v-else-if="error || !metrics"
    :class="$style.alert"
    color="error"
    variant="subtle"
    icon="i-lucide-triangle-alert"
    :title="error || '总览数据不可用'"
    :actions="[{ label: '重试', color: 'neutral', variant: 'outline', onClick: load }]"
  />

  <dl v-else :class="$style.grid" aria-label="数据资产总览">
    <div v-for="metric in metrics" :key="metric.key" :class="$style.card">
      <dt :class="$style.label">{{ metric.label }}</dt>
      <dd :class="$style.value">{{ metric.value }}</dd>
      <dd v-if="metric.note" :class="$style.note" :title="metric.note">{{ metric.note }}</dd>
    </div>
  </dl>
</template>

<style module>
/* 2 列 / 3 列 / 5 列，随宽度变化 */
.grid {
  display: grid;
  flex-shrink: 0;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-sm);
  margin: 0;
}

.skeleton {
  height: 78px;
  border-radius: var(--radius-lg);
}

.alert {
  flex-shrink: 0;
}

.card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  padding: 12px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

.label {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.card dd {
  margin: 0;
}

.value {
  color: var(--text-primary);
  font-size: var(--fs-xl);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 1.3;
}

.note {
  overflow: hidden;
  color: var(--text-dim);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1279px) {
  .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@media (max-width: 639px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
