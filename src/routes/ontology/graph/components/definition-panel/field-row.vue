<script setup lang="ts">
import { useCssModule } from 'vue'

defineOptions({ name: 'OntologyFieldRow' })

withDefaults(defineProps<{ label: string; required?: boolean }>(), { required: false })

const styles = useCssModule()
</script>

<template>
  <label :class="styles.field">
    <span :class="styles.fieldLabel">
      {{ label }}<span v-if="required" :class="styles.required" aria-hidden="true">*</span>
    </span>
    <slot />
  </label>
</template>

<style module src="./panel.module.css"></style>
