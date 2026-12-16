import { DEFAULT_GOVERNANCE_RESOURCE, isGovernanceResource } from '@/constants/governance'
import { createRouter, createWebHistory } from 'vue-router'
import { AppShell } from '@/components'
import { useAuthStore } from '@/stores/auth'
import AppsLoader from './apps/Loader.vue'
import MarketDetailLoader from './apps/detail/Loader.vue'
import { resolveMarketSection } from './apps/sections'
import ChatLoader from './chat/Loader.vue'
import FileAssetDownloadLoader from './data/file-asset-download/Loader.vue'
import ManualShareLoader from './data/manual-share/Loader.vue'
import DataPipelinesLoader from './data/pipelines/Loader.vue'
import DataPipelineScriptLoader from './data/pipelines/script/Loader.vue'
import DataPipelineStewardLoader from './data/pipelines/steward/Loader.vue'
import DataPipelineTasksLoader from './data/pipelines/sync-tasks/Loader.vue'
import DataStructuredLoader from './data/structured/Loader.vue'
import LoginLoader from './login/Loader.vue'
import McpOAuthCallbackLoader from './mcp-oauth-callback/Loader.vue'
import MemoriesLoader from './memories/Loader.vue'
import MemoryCreateLoader from './memories/create/Loader.vue'
import MemoryDetailLoader from './memories/detail/Loader.vue'
import MemoryEditLoader from './memories/edit/Loader.vue'
import OntologyDetailLoader from './ontology/detail/Loader.vue'
import OntologyDomainsLoader from './ontology/domains/Loader.vue'
import OntologyExploreLoader from './ontology/explore/Loader.vue'
import OntologyGraphLoader from './ontology/graph/Loader.vue'
import OntologyListLoader from './ontology/list/Loader.vue'
import OntologyMappingLoader from './ontology/mapping/Loader.vue'
import OntologyNetworkLoader from './ontology/network/Loader.vue'
import PlatformResourceLoader from './platform-resource/Loader.vue'
import GovernanceLoader from './platform-resource/governance/Loader.vue'
import AgentCreateLoader from './platform-resource/agents/create/Loader.vue'
import AgentDetailLoader from './platform-resource/agents/detail/Loader.vue'
import AgentEditLoader from './platform-resource/agents/edit/Loader.vue'
import McpCreateLoader from './platform-resource/mcp/create/Loader.vue'
import McpDetailLoader from './platform-resource/mcp/detail/Loader.vue'
import McpEditLoader from './platform-resource/mcp/edit/Loader.vue'
import DepartmentDetailLoader from './platform-resource/organization/departments/detail/Loader.vue'
import GroupDetailLoader from './platform-resource/organization/groups/detail/Loader.vue'
import PersonDetailLoader from './platform-resource/organization/people/detail/Loader.vue'
import TeamCreateLoader from './platform-resource/teams/create/Loader.vue'
import TeamDetailLoader from './platform-resource/teams/detail/Loader.vue'
import TeamEditLoader from './platform-resource/teams/edit/Loader.vue'
import WorkflowCreateLoader from './platform-resource/workflows/create/Loader.vue'
import WorkflowDetailLoader from './platform-resource/workflows/detail/Loader.vue'
import WorkflowEditLoader from './platform-resource/workflows/edit/Loader.vue'
import RegisterLoader from './register/Loader.vue'
import SettingsLoader from './settings/Loader.vue'
import { legacyProfileSection, resolveSettingsSection } from './settings/sections'
import SkillCreateLoader from './skills/create/Loader.vue'
import SkillDetailLoader from './skills/detail/Loader.vue'
import SkillEditLoader from './skills/edit/Loader.vue'
import SkillsLoader from './skills/Loader.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginLoader,
      meta: { requiresAuth: false },
    },
    {
      path: '/register',
      name: 'register',
      component: RegisterLoader,
      meta: { requiresAuth: false },
    },
    {
      // 本体图谱编辑器与映射工作台是全屏画布页，不套外壳（没有活动栏和模块栏）
      path: '/ontology/ontologies/:id/graph',
      name: 'ontology-graph',
      component: OntologyGraphLoader,
      meta: { requiresAuth: true },
    },
    {
      path: '/ontology/ontologies/:id/mapping',
      name: 'ontology-mapping',
      component: OntologyMappingLoader,
      meta: { requiresAuth: true },
    },
    {
      // 业务澄清 / 在线配置工作台：全屏，不套外壳，入口在版本演进的草稿行
      path: '/ontology/explore',
      name: 'ontology-explore',
      component: OntologyExploreLoader,
      meta: { requiresAuth: true },
    },
    {
      // 流水线附件登录下载页：要求登录（未登录先去登录页，登录后经 ?redirect= 回来），不套外壳。
      // 地址由附件卡「登录地址」复制，形如 {origin}{BASE_URL}file-assets/{id}/download
      path: '/file-assets/:assetId/download',
      name: 'file-asset-download',
      component: FileAssetDownloadLoader,
      meta: { requiresAuth: true },
    },
    {
      // 人工数据集公开分享页：免登录，不套外壳
      path: '/share/manual/:token',
      name: 'manual-dataset-share',
      component: ManualShareLoader,
      meta: { requiresAuth: false },
    },
    {
      path: '/',
      component: AppShell,
      meta: { requiresAuth: true },
      redirect: '/chat',
      children: [
        {
          path: 'chat/:sessionId?',
          name: 'chat',
          component: ChatLoader,
          meta: { requiresAuth: true },
        },
        {
          // 应用市场：发现 / 已安装 / 版本更新 / 我的上架 / 审核队列；无权访问的模块由下方守卫重定向到「发现」
          path: 'apps/:section?',
          name: 'apps',
          component: AppsLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'apps/listings/:id(\\d+)',
          name: 'market-detail',
          component: MarketDetailLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'skills',
          name: 'skills',
          component: SkillsLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'skills/new',
          name: 'skill-create',
          component: SkillCreateLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'skills/:id(\\d+)',
          name: 'skill-detail',
          component: SkillDetailLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'skills/:id(\\d+)/edit',
          name: 'skill-edit',
          component: SkillEditLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'memories',
          name: 'memories',
          component: MemoriesLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'memories/create',
          name: 'memory-create',
          component: MemoryCreateLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'memories/:id(\\d+)',
          name: 'memory-detail',
          component: MemoryDetailLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'memories/:id(\\d+)/edit',
          name: 'memory-edit',
          component: MemoryEditLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'platform/governance/:resource?',
          name: 'governance',
          component: GovernanceLoader,
          meta: { requiresAuth: true, platform: true, module: 'governance' },
        },
        {
          path: 'platform/:module(build|organization)/:resource?',
          name: 'platform-resource',
          component: PlatformResourceLoader,
          meta: { requiresAuth: true },
        },
        {
          path: 'platform/build/agents/create',
          name: 'agent-create',
          component: AgentCreateLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/agents/:id(\\d+)',
          name: 'agent-detail',
          component: AgentDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/agents/:id(\\d+)/edit',
          name: 'agent-edit',
          component: AgentEditLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/mcp/create',
          name: 'mcp-create',
          component: McpCreateLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/mcp/:id(\\d+)',
          name: 'mcp-detail',
          component: McpDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/mcp/:id(\\d+)/edit',
          name: 'mcp-edit',
          component: McpEditLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          // OAuth 授权服务器回跳地址（后端 AGENTOS_PUBLIC_BASE_URL + /mcp/oauth/callback）
          path: 'mcp/oauth/callback',
          name: 'mcp-oauth-callback',
          component: McpOAuthCallbackLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/workflows/create',
          name: 'workflow-create',
          component: WorkflowCreateLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/workflows/:id(\\d+)',
          name: 'workflow-detail',
          component: WorkflowDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/workflows/:id(\\d+)/edit',
          name: 'workflow-edit',
          component: WorkflowEditLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/teams/create',
          name: 'team-create',
          component: TeamCreateLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/teams/:id(\\d+)',
          name: 'team-detail',
          component: TeamDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/build/teams/:id(\\d+)/edit',
          name: 'team-edit',
          component: TeamEditLoader,
          meta: { requiresAuth: true, platform: true, module: 'build' },
        },
        {
          path: 'platform/organization/departments/:id(\\d+)',
          name: 'department-detail',
          component: DepartmentDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'organization' },
        },
        {
          path: 'platform/organization/groups/:id(\\d+)',
          name: 'group-detail',
          component: GroupDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'organization' },
        },
        {
          path: 'platform/organization/people/:id(\\d+)',
          name: 'person-detail',
          component: PersonDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'organization' },
        },
        {
          path: 'ontology',
          redirect: '/ontology/ontologies',
        },
        {
          // /new 深链（同参考 /ontologies/new）：同一个列表页，进入后自动打开新建弹窗，关掉或建好后回到列表地址。
          // 用别名而不是另起一条路由：路由名不变，页面不重挂载；静态段优先于 :id，不会被当成详情。
          path: 'ontology/ontologies',
          alias: 'ontology/ontologies/new',
          name: 'ontology-list',
          component: OntologyListLoader,
          meta: { requiresAuth: true, platform: true, module: 'ontology' },
        },
        {
          // ?tab= overview（缺省）| design | data-mapping | data | governance；?tab=versions 打开历史版本弹窗
          path: 'ontology/ontologies/:id',
          name: 'ontology-detail',
          component: OntologyDetailLoader,
          meta: { requiresAuth: true, platform: true, module: 'ontology' },
        },
        {
          path: 'ontology/network',
          name: 'ontology-network',
          component: OntologyNetworkLoader,
          meta: { requiresAuth: true, platform: true, module: 'ontology' },
        },
        {
          path: 'ontology/domains',
          name: 'ontology-domains',
          component: OntologyDomainsLoader,
          meta: { requiresAuth: true, platform: true, module: 'ontology' },
        },
        {
          // 照参考：数据集成的首页是数据流水线
          path: 'data',
          redirect: '/data/pipelines',
        },
        {
          // ?search= 只在进入时作为搜索初值（资产湖「来源流水线」按流水线 ID 跳过来）
          path: 'data/pipelines',
          name: 'data-pipelines',
          component: DataPipelinesLoader,
          meta: { requiresAuth: true, platform: true, module: 'data' },
        },
        {
          // ?pipeline= 打开新建并预选流水线（读一次后删掉）；?pipeline_id= 流水线筛选初值；?task_id=&run_id= 深链打开执行记录
          path: 'data/pipelines/sync-tasks',
          name: 'data-pipeline-tasks',
          component: DataPipelineTasksLoader,
          meta: { requiresAuth: true, platform: true, module: 'data' },
        },
        {
          // 数据管家：侧栏按 /data/pipelines 前缀高亮「数据流水线」；?record=<流水线 ID> 预选并展开右侧对应流水线
          path: 'data/pipelines/steward',
          name: 'data-pipeline-steward',
          component: DataPipelineStewardLoader,
          meta: { requiresAuth: true, platform: true, module: 'data' },
        },
        {
          path: 'data/pipelines/script/:pipelineId',
          name: 'data-pipeline-script',
          component: DataPipelineScriptLoader,
          meta: { requiresAuth: true, platform: true, module: 'data' },
        },
        {
          // ?tab= curated（缺省）| raw；?dataset= 深链到某个数据集
          path: 'data/structured',
          name: 'data-structured',
          component: DataStructuredLoader,
          meta: { requiresAuth: true, platform: true, module: 'data' },
        },
        {
          // 缺省、未知或当前角色不可见的模块由下方守卫统一重定向到个人信息
          path: 'settings/:section?',
          name: 'settings',
          component: SettingsLoader,
          meta: { requiresAuth: true },
        },
        {
          // 旧个人资料页：?tab= 映射到对应设置模块
          path: 'profile',
          redirect: (to) => ({ name: 'settings', params: { section: legacyProfileSection(to.query.tab) }, query: {} }),
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

/** 校验回调跳转地址:仅接受站内相对路径,拒绝 `//` 开头与回调到登录/注册页。 */
export function safeRedirect(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null
  if (/^\/(login|register)(?:[/?#]|$)/.test(value)) return null
  return value
}

// 路由守卫必须等待本地登录态恢复完成，避免刷新受保护页面时误判未登录。
router.beforeEach(async (to) => {
  const authStore = useAuthStore()
  await authStore.initialize()

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return {
      name: 'login',
      query: { redirect: to.fullPath },
      replace: true,
    }
  }

  if ((to.name === 'login' || to.name === 'register') && authStore.isAuthenticated) {
    return safeRedirect(to.query.redirect) ?? { name: 'chat' }
  }

  const codes = authStore.currentWorkspace?.permission_codes ?? []
  const platformReview = to.name === 'apps' && to.params.section === 'review' && authStore.isPlatformAdmin
  if (to.meta.requiresAuth && to.name !== 'settings' && !platformReview &&
    (!codes.length || (to.name === 'chat' && !codes.includes('session.read')))) {
    return { name: 'settings', params: { section: 'workspaces' }, replace: true }
  }

  if (to.name === 'governance' && !isGovernanceResource(to.params.resource)) {
    return { name: 'governance', params: { resource: DEFAULT_GOVERNANCE_RESOURCE }, query: to.query, hash: to.hash }
  }

  // 设置模块可见性依赖当前工作区权限，模块间切换不会重新进入路由，放在全局守卫里校验
  if (to.name === 'settings') {
    const section = resolveSettingsSection(to.params.section, authStore.currentWorkspace?.permission_codes).key
    if (to.params.section !== section) return { name: 'settings', params: { section }, query: to.query, hash: to.hash, replace: true }
  }

  // 市场模块可见性：「我的上架」看当前工作区权限，「审核队列」只对平台管理员开放。
  // 重定向不写 replace，沿用原导航的 push / replace：守卫里显式 replace 会顶掉来源页的历史记录，
  // 从带分页参数的列表点「应用市场」后就退不回原来的页码。
  if (to.name === 'apps') {
    const section = resolveMarketSection(to.params.section, {
      role: authStore.currentWorkspace?.permission_codes,
      isPlatformAdmin: authStore.isPlatformAdmin,
    }).key
    if (to.params.section !== section) return { name: 'apps', params: { section }, query: to.query, hash: to.hash }
  }

  return true
})

export default router

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
  }
}
