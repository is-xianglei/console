<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { RouterLoading } from '@/components'
import { useAuthStore } from '@/stores/auth'
import {
  getVisibleMarketSections,
  MARKET_RESOURCES,
  resolveMarketResource,
  resolveMarketSection,
  type MarketAccess,
  type MarketResourceKey,
  type MarketSection,
} from './sections'

defineOptions({ name: 'AppsPage' })

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const access = computed<MarketAccess>(() => ({
  role: authStore.currentWorkspace?.permission_codes,
  isPlatformAdmin: authStore.isPlatformAdmin,
}))
const sections = computed(() => getVisibleMarketSections(access.value))
const activeResource = computed(() => resolveMarketResource(route.query.kind))
// 离开市场时旧页面还在淡出，保持当前模块不变，避免内容闪回「发现」。
const active = computed<MarketSection>((previous) => {
  if (route.name !== 'apps' && previous) return previous
  return resolveMarketSection(route.params.section, access.value)
})
const menuItems = computed<NavigationMenuItem[]>(() => sections.value.map((section) => ({
  label: section.label,
  icon: section.icon,
  to: {
    name: 'apps',
    params: { section: section.key },
    query: { kind: activeResource.value.key },
  },
  active: section.key === active.value.key,
})))

function selectResource(key: MarketResourceKey) {
  const resource = MARKET_RESOURCES.find((item) => item.key === key)
  if (!resource?.available || resource.key === activeResource.value.key) return
  void router.push({
    name: 'apps',
    params: { section: active.value.key === 'review' ? 'discover' : active.value.key },
    query: { kind: resource.key },
  })
}

// 兼容旧的 kind=all、未知类型和暂未开放类型地址，统一落到 Agent 并清理旧筛选参数。
watch(
  () => route.query.kind,
  (kind) => {
    const rawKind = Array.isArray(kind) ? kind[0] : kind
    if (route.name !== 'apps' || rawKind == null || rawKind === activeResource.value.key) return
    void router.replace({ query: { kind: activeResource.value.key } })
  },
  { immediate: true },
)

// 停留期间切换工作区导致当前模块不可见（如「我的上架」），回落到「发现」。
watch(access, () => {
  if (route.name === 'apps' && route.params.section !== active.value.key) {
    void router.replace({ name: 'apps', params: { section: active.value.key }, query: { kind: activeResource.value.key } })
  }
})
</script>

<template>
  <main :class="$style.market">
    <div :class="$style.shell">
      <nav :class="$style.nav" aria-label="应用市场资源类型">
        <div :class="$style.navTitle">资源类型</div>
        <div :class="$style.resourceList">
          <button
            v-for="resource in MARKET_RESOURCES"
            :key="resource.key"
            type="button"
            :class="[$style.resourceItem, { [$style.resourceItemActive]: resource.key === activeResource.key }]"
            :disabled="!resource.available"
            :aria-current="resource.key === activeResource.key ? 'page' : undefined"
            @click="selectResource(resource.key)"
          >
            <span :class="$style.resourceIcon"><UIcon :name="resource.icon" /></span>
            <span :class="$style.resourceCopy">
              <strong>{{ resource.label }}</strong>
              <small>{{ resource.available ? resource.description : '即将上线' }}</small>
            </span>
            <UIcon v-if="!resource.available" name="i-lucide-lock-keyhole" :class="$style.resourceLock" />
          </button>
        </div>
        <div :class="$style.navDivider" />
        <div :class="$style.navTitle">市场管理</div>
        <UNavigationMenu
          orientation="vertical"
          :items="menuItems"
          :ui="{ root: $style.menu, list: $style.menuList, link: $style.menuLink, linkLeadingIcon: $style.menuIcon }"
        />
      </nav>
      <section :class="$style.page" :aria-labelledby="`market-${active.key}`">
        <div :class="$style.pageHeader">
          <div>
            <span :class="$style.eyebrow">{{ active.key === 'review' ? '全市场管理' : `${activeResource.label}市场` }}</span>
            <h2 :id="`market-${active.key}`" :class="$style.title">{{ active.label }}</h2>
            <p :class="$style.description">{{ active.key === 'review' ? '审核所有 Agent 和 Skill 的版本，统一处理上架与下架事项。' : `${activeResource.description}，在这里发现、安装并管理团队可用的资源。` }}</p>
          </div>
          <UBadge :label="active.key === 'review' ? '全市场' : '按资源类型管理'" color="neutral" variant="soft" />
        </div>
        <div :key="`${activeResource.key}-${active.key}`" :class="$style.module">
          <Suspense>
            <component :is="active.component" />
            <template #fallback><RouterLoading /></template>
          </Suspense>
        </div>
      </section>
    </div>
  </main>
</template>

<style module src="./index.module.css"></style>
