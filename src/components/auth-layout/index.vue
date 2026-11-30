<script setup lang="ts">
/**
 * 登录 / 注册页的左右分栏：龙卷风画布铺满整页，形体落在左栏正中；右栏是一整条磨砂玻璃，
 * 龙卷风外沿和粒子在玻璃后面模糊可见，两栏是同一个场景。
 * 发光线条只在黑底上成立，所以整页固定深色（data-theme="dark"），不跟全局主题。
 * 窄屏只保留表单，品牌缩成表单上方的一行。
 */
import { useMediaQuery } from '@vueuse/core'
import { defineAsyncComponent } from 'vue'

defineOptions({ name: 'AuthLayout' })

// three.js 只有宽屏用得到，单独拆包，表单先出来；窄屏不挂载，省掉 WebGL 开销。
const Vortex = defineAsyncComponent(() => import('../vortex/index.vue'))
const wide = useMediaQuery('(min-width: 1024px)')
</script>

<template>
  <div :class="['dark', $style.root]" data-theme="dark">
    <!-- 右栏占 40%，镜头左移 20% 让龙卷风落在左栏正中，左栏里看到的和只铺左栏时一样。 -->
    <div :class="$style.backdrop">
      <Vortex v-if="wide" :offset-x="-20" :comet-options="{ color: '#2dd4bf' }" />
    </div>

    <aside :class="$style.brandPane">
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
        <div :class="[$style.brand, $style.compactBrand]">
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
