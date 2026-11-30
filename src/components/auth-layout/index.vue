<script setup lang="ts">
/**
 * 登录 / 注册页的左右分栏：左侧黑底品牌栏（粒子龙卷风），右侧表单。
 * 窄屏只保留表单，品牌缩成表单上方的一行。
 */
import { useMediaQuery } from '@vueuse/core'
import { defineAsyncComponent } from 'vue'

defineOptions({ name: 'AuthLayout' })

// three.js 只有宽屏品牌栏用得到，单独拆包，表单先出来；窄屏不挂载，省掉 WebGL 开销。
const Vortex = defineAsyncComponent(() => import('../vortex/index.vue'))
const wide = useMediaQuery('(min-width: 1024px)')
</script>

<template>
  <div :class="$style.root">
    <aside :class="$style.brandPane">
      <Vortex v-if="wide" :class="$style.vortex" :comet-options="{ color: '#2dd4bf' }" />
      <div :class="$style.brandBlock">
        <div :class="$style.brand">
          <svg :class="$style.hex" viewBox="0 0 20 22" fill="none" aria-hidden="true">
            <path d="M10 0L19.66 5.5V16.5L10 22L0.34 16.5V5.5L10 0Z" fill="currentColor" />
          </svg>
          <span>Hyperreal</span>
        </div>
        <p :class="$style.tagline">制造业 Agent 平台</p>
      </div>
    </aside>

    <main :class="$style.formPane">
      <div :class="$style.formInner">
        <div :class="$style.compactBrand">
          <svg :class="$style.hex" viewBox="0 0 20 22" fill="none" aria-hidden="true">
            <path d="M10 0L19.66 5.5V16.5L10 22L0.34 16.5V5.5L10 0Z" fill="currentColor" />
          </svg>
          <span>Hyperreal</span>
        </div>
        <slot />
      </div>
    </main>
  </div>
</template>

<style module src="./index.module.css"></style>
