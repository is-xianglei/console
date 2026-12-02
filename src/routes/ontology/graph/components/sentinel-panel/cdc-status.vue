<script setup lang="ts">
import { computed } from 'vue'
import type { SentinelCdcStatus } from '@/interfaces/ontology/model'
import { cdcCountsLine, cdcHeadline, cdcLatestError } from '../../sentinel-cdc'

defineOptions({ name: 'OntologySentinelCdcStatus' })

const props = defineProps<{ status: SentinelCdcStatus }>()

const headline = computed(() => cdcHeadline(props.status))
const latestError = computed(() => cdcLatestError(props.status))
</script>

<template>
  <UAlert role="status" :color="headline.tone" variant="subtle" :title="headline.title">
    <template #description>
      <span :class="$style.cdcLine">{{ cdcCountsLine(status) }}</span>
      <span v-if="latestError" :class="$style.cdcLine">最近错误：{{ latestError }}</span>
    </template>
  </UAlert>
</template>

<style module src="./index.module.css"></style>
