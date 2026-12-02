<script setup lang="ts">
defineOptions({ name: 'OntologyTypeBadge' })

/** 类型徽标（照参考 type-badge）：显示原始类型名，按类型着色。 */
defineProps<{ type: string }>()
</script>

<template>
  <span :class="[$style.badge, $style[type] ?? $style.other]">{{ type }}</span>
</template>

<style module src="./index.module.css"></style>
