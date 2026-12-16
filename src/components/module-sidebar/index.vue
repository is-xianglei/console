<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PLATFORM_MODULES } from '@/constants/platform-catalog'
import type { PlatformModuleKey } from '@/interfaces/platform/model'
import WorkspaceSelector from '../workspace-selector/index.vue'

defineOptions({ name: 'ModuleSidebar' })

const props = defineProps<{ module: PlatformModuleKey }>()
const route = useRoute()
const router = useRouter()
const config = computed(() => PLATFORM_MODULES[props.module])
// skills 列表、详情、新建、编辑都在 /skills 下，统一高亮 Skills 入口；本体、数据集成模块按路径前缀高亮。
const activeResource = computed(() => {
  if (route.path.startsWith('/skills')) return 'skills'
  if (route.path.startsWith('/ontology/network')) return 'network'
  if (route.path.startsWith('/ontology/domains')) return 'domains'
  if (route.path.startsWith('/ontology/ontologies')) return 'ontologies'
  if (route.path.startsWith('/data/pipelines/sync-tasks')) return 'tasks'
  if (route.path.startsWith('/data/pipelines')) return 'pipelines'
  if (route.path.startsWith('/data/structured')) return 'structured'
  return String(route.params.resource ?? '')
})

function openItem(key: string, routePath?: string) {
  router.push(routePath ?? `/platform/${props.module}/${key}`)
}
</script>

<template>
  <aside :class="['module-sidebar', $style['module-sidebar']]">
    <WorkspaceSelector />
    <header :class="$style['module-head']">
      <div :class="[$style['module-kicker'], 'mono']">{{ config.caption }}</div>
      <h2>{{ config.title }}</h2>
    </header>
    <div :class="$style['module-scroll']">
      <section v-for="section in config.sections" :key="section.label" :class="$style['nav-section']">
        <div :class="$style['nav-label']">{{ section.label }}</div>
        <UButton
          v-for="item in section.items"
          :key="item.key"
          color="neutral"
          variant="ghost"
          block
          :class="[$style['module-item'], { [$style.active]: activeResource === item.key }]"
          :aria-current="activeResource === item.key ? 'page' : undefined"
          @click="openItem(item.key, item.route)"
        >
          <i :class="`icon icon-${item.icon}`"></i>
          <span>{{ item.label }}</span>
          <span v-if="item.count" :class="[$style['item-count'], 'mono']">{{ item.count }}</span>
        </UButton>
      </section>
    </div>
    <footer v-if="module === 'governance'" :class="$style['module-foot']">
      <i class="icon icon-flask-conical" aria-hidden="true"></i>
      <span>示例数据 · 本地预览</span>
    </footer>
    <footer v-else :class="$style['module-foot']">
      <UChip as="span" standalone size="xs" :ui="{ base: 'dot nominal' }" />
      <span>配置目录已同步</span>
      <span class="mono">14:32</span>
    </footer>
  </aside>
</template>

<style module src="./index.module.css"></style>
