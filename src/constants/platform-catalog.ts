import { GOVERNANCE_SECTIONS } from './governance'
import type {
  PlatformModule,
  PlatformModuleKey,
  ResourcePage,
  ResourceRow,
} from '../interfaces/platform/model'

const buildRows: Record<string, ResourceRow[]> = {
  agents: [
    { id: 'AGT-0014', name: '设备诊断 Agent', status: 'nominal', values: ['Qwen3-32B', '可靠性 Team', '99.1%', '2 min ago'], description: '分析设备信号与工单，输出可审核的维修建议。', tags: ['5 Skills', '3 MCP', 'v2.4.1'], owner: '设备工程部' },
    { id: 'AGT-0021', name: '质量根因 Agent', status: 'nominal', values: ['GPT-5 Enterprise', '质量管控 Team', '97.8%', '8 min ago'], description: '关联视觉、工艺与来料数据定位缺陷根因。', tags: ['7 Skills', '4 MCP', 'v1.8.0'], owner: '质量工程部' },
    { id: 'AGT-0032', name: '排程约束 Agent', status: 'warning', values: ['Qwen3-32B', '智能排程 Team', '94.2%', '36 min ago'], description: '计算订单、物料和设备约束并生成排产方案。', tags: ['4 Skills', '2 MCP', 'DRAFT'], owner: '计划运营部' },
  ],
  // Teams 已对接后端 Team 定义接口（routes/platform-resource/teams），不再使用模拟行。
  teams: [],
  models: [
    { id: 'MODEL-Q3F', name: 'Qwen3-32B-Factory', status: 'nominal', values: ['私有集群', '128K', '612 ms', 'PRIMARY'], description: '制造业中文任务主模型，数据保留在华东私有集群。', tags: ['CN-EAST', '¥0.018/1K', 'Priority 1'], owner: 'AI 平台组' },
    { id: 'MODEL-GPT5', name: 'GPT-5 Enterprise', status: 'nominal', values: ['OpenAI', '256K', '1.2 s', 'FALLBACK'], description: '复杂规划与治理审查回退模型。', tags: ['AP-SG', '¥0.092/1K', 'Priority 2'], owner: 'AI 平台组' },
    { id: 'MODEL-DSR1', name: 'DeepSeek-R1-70B', status: 'warning', values: ['GPU Pool B', '64K', '2.8 s', 'DEGRADED'], description: '复杂推理备用模型，当前 GPU 队列拥塞。', tags: ['CN-EAST', '¥0.031/1K', 'Priority 3'], owner: '基础设施组' },
  ],
  skills: [
    { id: 'SKILL-0034', name: 'visual-inspection', status: 'nominal', values: ['v3.1.2', '内部仓库', '7 Agents', 'PASSED'], description: '处理视觉质检图像与检测批次上下文。', tags: ['2 Dependencies', 'READ IMAGE', 'SIGNED'], owner: '质量工程部' },
    { id: 'SKILL-0012', name: 'work-order-query', status: 'nominal', values: ['v2.6.0', '组织共享', '11 Agents', 'PASSED'], description: '查询维修工单、故障记录和备件消耗。', tags: ['MES READ', 'CMMS READ', 'SIGNED'], owner: '设备工程部' },
    { id: 'SKILL-0041', name: 'schedule-optimizer', status: 'warning', values: ['v0.8.4', '开发分支', '2 Agents', 'PENDING'], description: '运行多约束排产优化并返回可解释方案。', tags: ['4 Dependencies', 'EXECUTE', 'REVIEW'], owner: '计划运营部' },
  ],
  // MCP Servers 已对接后端接口（routes/platform-resource/mcp），不再使用模拟行。
  mcp: [],
}

const organizationRows: Record<string, ResourceRow[]> = {
  departments: [
    { id: 'DEPT-001', name: '华东制造中心', status: 'nominal', values: ['一级部门', '142 人', '8 群组', '张建国'], description: '负责华东区域生产、设备、质量与计划运营。', tags: ['3 工作区', 'PRODUCTION', 'ACTIVE'], owner: '集团制造部' },
    { id: 'DEPT-014', name: '质量工程部', status: 'nominal', values: ['二级部门', '38 人', '5 群组', '王琳'], description: '管理质量标准、视觉质检和根因分析能力。', tags: ['6 Apps', '12 Agents', 'ACTIVE'], owner: '华东制造中心' },
    { id: 'DEPT-019', name: '设备工程部', status: 'warning', values: ['二级部门', '26 人', '4 群组', '陈浩'], description: '负责设备可靠性、检维修与备件策略。', tags: ['4 Apps', '9 Agents', 'SYNCING'], owner: '华东制造中心' },
  ],
  groups: [
    { id: 'GROUP-008', name: '质量平台治理组', status: 'nominal', values: ['动态群组', '12 人', '7 角色', 'SCIM'], description: '承担质量应用审核、风险事件认领和策略维护。', tags: ['AUTO SYNC', '2 Owners', 'ACTIVE'], owner: '质量工程部' },
    { id: 'GROUP-012', name: '设备可靠性专家组', status: 'nominal', values: ['静态群组', '8 人', '5 角色', '手动'], description: '审查设备诊断结论和高风险维修建议。', tags: ['2 Approvers', 'ON CALL', 'ACTIVE'], owner: '设备工程部' },
    { id: 'GROUP-021', name: '外协开发者', status: 'warning', values: ['规则群组', '17 人', '2 角色', 'HRIS'], description: '限定时间访问应用开发沙箱与测试数据。', tags: ['EXPIRES', 'SANDBOX', 'REVIEW'], owner: '数字化平台部' },
  ],
  people: [
    { id: 'USR-0286', name: '王琳', status: 'nominal', values: ['质量平台主管', '质量工程部', '5 角色', '刚刚'], description: '质量平台业务负责人和高风险审批人。', tags: ['MFA', 'SSO', 'OWNER'], owner: '质量工程部' },
    { id: 'USR-0198', name: '陈浩', status: 'nominal', values: ['设备可靠性工程师', '设备工程部', '3 角色', '12 min ago'], description: '设备诊断 Agent 与 CMMS 连接负责人。', tags: ['MFA', 'SSO', 'ON CALL'], owner: '设备工程部' },
    { id: 'USR-0312', name: '李明', status: 'warning', values: ['应用开发者', '数字化平台部', '2 角色', '2 h ago'], description: '正在申请质量应用发布权限。', tags: ['MFA PENDING', 'CONTRACTOR', 'REVIEW'], owner: '数字化平台部' },
  ],
  roles: [
    { id: 'ROLE-0003', name: 'Agent 配置管理员', status: 'nominal', values: ['工作区角色', '24 人', '18 权限', '2 h ago'], description: '管理 Agent、Team、Model、Skill 与 MCP 配置。', tags: ['CUSTOM', 'SCOPED', 'v5'], owner: 'AI 平台组' },
    { id: 'ROLE-0007', name: '治理审批人', status: 'nominal', values: ['组织角色', '8 人', '11 权限', '昨天'], description: '审批高风险操作、应用发布和跨域访问。', tags: ['SYSTEM', 'MFA REQUIRED', 'v3'], owner: '安全治理组' },
    { id: 'ROLE-0009', name: '应用开发者', status: 'warning', values: ['工作区角色', '46 人', '9 权限', '3 d ago'], description: '开发、测试并提交自研制造业应用。', tags: ['CUSTOM', 'SANDBOX', 'DRAFT'], owner: '数字化平台部' },
  ],
  permissions: [
    { id: 'ACL-0017', name: '质量域应用发布策略', status: 'nominal', values: ['质量工作区', '角色 + 属性', '17 grants', 'ENFORCED'], description: '仅质量平台主管可批准生产环境应用发布。', tags: ['ABAC', 'RBAC', 'Priority 10'], owner: '质量治理组' },
    { id: 'ACL-0023', name: '设备数据写入限制', status: 'nominal', values: ['生产工作区', '双人审批', '9 grants', 'ENFORCED'], description: '设备参数写入要求值班工程师和安全负责人共同批准。', tags: ['MFA', '2 APPROVERS', 'Priority 5'], owner: '安全治理组' },
    { id: 'ACL-0031', name: '外协沙箱访问', status: 'warning', values: ['开发沙箱', '到期回收', '12 grants', 'REVIEW'], description: '外协人员仅可访问脱敏数据，最长授权 30 天。', tags: ['EXPIRING', 'MASKED', 'Priority 30'], owner: '数字化平台部' },
  ],
  requests: [
    { id: 'REQ-2041', name: '李明申请质量应用发布权限', status: 'warning', values: ['应用开发者', '质量工作区', '30 天', '待审批'], description: '为质量缺陷分析应用发布 1.3 版本，需要临时生产权限。', tags: ['2 APPROVERS', 'MFA READY', '14:18'], owner: '质量平台治理组' },
    { id: 'REQ-2038', name: '陈浩申请设备写入权限', status: 'warning', values: ['设备工程师', '产线 A', '8 小时', '待二审'], description: '执行泵组参数校准，需要受控写入窗口。', tags: ['1/2 APPROVED', 'CHANGE-881', '13:42'], owner: '安全治理组' },
    { id: 'REQ-2021', name: '外协开发者沙箱续期', status: 'nominal', values: ['外协群组', '开发沙箱', '14 天', '已批准'], description: '续期脱敏数据与应用测试环境访问。', tags: ['APPROVED', 'EXPIRES', 'YESTERDAY'], owner: '数字化平台部' },
  ],
}

const page = (
  key: string,
  module: PlatformModuleKey,
  title: string,
  group: string,
  icon: string,
  action: string,
  description: string,
  stats: Array<[string, string]>,
  columns: string[],
  rows: ResourceRow[],
  mode: ResourcePage['mode'],
  featureTitle: string,
  featureHint: string,
  showStats = true,
): ResourcePage => ({ key, module, title, group, icon, action, description, stats, showStats, columns, rows, mode, featureTitle, featureHint })

export const PLATFORM_MODULES: Record<PlatformModuleKey, PlatformModule> = {
  build: { key: 'build', title: '构建资源', caption: 'BUILD RESOURCES', sections: [{ label: '智能体编排', items: [{ key: 'agents', label: 'Agents', icon: 'bot' }, { key: 'teams', label: 'Teams', icon: 'network' }, { key: 'workflows', label: 'Workflows', icon: 'workflow' }] }, { label: '能力与连接', items: [{ key: 'models', label: 'Models', icon: 'cpu' }, { key: 'skills', label: 'Skills', icon: 'wrench', route: '/skills' }, { key: 'mcp', label: 'MCP Servers', icon: 'server-cog' }] }] },
  governance: { key: 'governance', title: '治理控制台', caption: 'GOVERNANCE', sections: GOVERNANCE_SECTIONS },
  ontology: { key: 'ontology', title: '本体模型', caption: 'ONTOLOGY', sections: [{ label: '本体', items: [{ key: 'ontologies', label: '本体管理', icon: 'network', route: '/ontology/ontologies' }, { key: 'network', label: '本体网络', icon: 'share-2', route: '/ontology/network' }, { key: 'domains', label: '领域管理', icon: 'tags', route: '/ontology/domains' }] }] },
  // 数据集成：顺序照参考（数据流水线、数据任务池、数据资产湖）
  data: { key: 'data', title: '数据集成', caption: 'DATA INTEGRATION', sections: [{ label: '数据', items: [{ key: 'pipelines', label: '数据流水线', icon: 'git-branch', route: '/data/pipelines' }, { key: 'tasks', label: '数据任务池', icon: 'repeat', route: '/data/pipelines/sync-tasks' }, { key: 'structured', label: '数据资产湖', icon: 'table-2', route: '/data/structured' }] }] },
  organization: { key: 'organization', title: '组织与权限', caption: 'ORGANIZATION', sections: [{ label: '组织目录', items: [{ key: 'departments', label: '部门', icon: 'building-2', count: '14' }, { key: 'groups', label: '群组', icon: 'users-round', count: '21' }, { key: 'people', label: '人员', icon: 'user-round', count: '286' }] }, { label: '访问控制', items: [{ key: 'roles', label: '角色', icon: 'badge-check', count: '9' }, { key: 'permissions', label: '权限策略', icon: 'key-round', count: '17' }, { key: 'requests', label: '访问申请', icon: 'inbox', count: '6' }] }] },
}

export const RESOURCE_PAGES: Record<string, ResourcePage> = {
  agents: page('agents', 'build', 'Agents', '智能体编排', 'bot', '创建 Agent', '配置模型、Team、Skills、MCP、护栏与运行配额，并管理发布版本。', [['12', '全部'], ['9', '在线'], ['2', '草稿'], ['98.7%', '成功率']], ['基础模型', '所属 Team', '成功率', '最近运行'], buildRows.agents, 'orchestration', 'Agent 运行编排', '拖动节点规划能力链，配置变更将进入草稿。'),
  teams: page('teams', 'build', 'Teams', '智能体编排', 'network', '创建 Team', '可复用的队友名单：新建会话时选 Team，主 Agent 担任 lead 给成员分派任务。', [['0', '全部'], ['0', '已启用'], ['0', '已停用'], ['0', '成员失效']], ['成员', '状态', '更新时间', ''], buildRows.teams, 'orchestration', 'Team 名单', 'Team 数据由后端接口实时管理。', false),
  workflows: page('workflows', 'build', 'Workflows', '智能体编排', 'workflow', '创建 Workflow', '把多个 Agent 组合成顺序、并行或智能路由的 Workflow，会话绑定后由后端编排执行。', [['0', '全部'], ['0', '已启用'], ['0', '已停用'], ['0', '成员失效']], ['编排模式', '成员数', '状态', '更新时间'], [], 'orchestration', 'Workflow 预览', 'Workflow 数据由后端接口实时管理。'),
  models: page('models', 'build', 'Models', '能力与连接', 'cpu', '添加模型', '管理模型提供方、路由顺序、健康状态、延迟、成本与数据驻留策略。', [['8', '模型'], ['7', '健康'], ['1', '降级中'], ['842 ms', 'P95 延迟']], ['提供方', '上下文', 'P95 延迟', '路由'], buildRows.models, 'connection', '模型路由测试', '输入制造任务，预览模型选择和回退路径。'),
  skills: page('skills', 'build', 'Skills', '能力与连接', 'wrench', '创建 Skill', '管理 Skill 版本、来源、依赖、权限、安全校验以及 Agent 引用关系。', [['34', 'Skills'], ['29', '启用'], ['3', '待校验'], ['0', '高危']], ['版本', '来源', '引用数', '校验'], buildRows.skills, 'connection', '依赖与权限检查', 'Skill 实际上传与详情继续由真实 Skill 页面管理。'),
  mcp: page('mcp', 'build', 'MCP Servers', '能力与连接', 'server-cog', '连接 MCP', '配置 Transport、认证、工具授权、资源目录、超时重试与健康检查。', [['11', 'Servers'], ['10', '已连接'], ['1', '异常'], ['42 ms', 'P95 延迟']], ['Transport', 'Tools', 'P95 延迟', '认证'], buildRows.mcp, 'connection', '连接健康检查', '测试握手、鉴权、工具发现与资源读取。'),
  departments: page('departments', 'organization', '部门', '组织目录', 'building-2', '新建部门', '维护组织层级、部门负责人、工作区归属和同步来源。', [['14', '部门'], ['286', '人员'], ['6', '工作区'], ['100%', '目录同步']], ['层级', '成员', '群组', '负责人'], organizationRows.departments, 'directory', '组织层级', '检查父子部门、负责人和工作区继承关系。'),
  groups: page('groups', 'organization', '群组', '组织目录', 'users-round', '新建群组', '管理静态、动态和规则群组，以及角色、应用和审批责任绑定。', [['21', '群组'], ['186', '成员'], ['8', '动态群组'], ['3', '待同步']], ['类型', '成员', '角色', '来源'], organizationRows.groups, 'directory', '动态成员规则', '配置部门、岗位、区域和雇佣状态条件。'),
  people: page('people', 'organization', '人员', '组织目录', 'user-round', '邀请人员', '查看人员身份、所属部门与群组、角色、MFA 和最近活动。', [['286', '人员'], ['274', '已激活'], ['12', '待邀请'], ['98%', 'MFA 覆盖']], ['岗位', '部门', '角色', '最近活动'], organizationRows.people, 'directory', '身份与归属', '检查人员组织关系、认证状态和临时授权。'),
  roles: page('roles', 'organization', '角色', '访问控制', 'badge-check', '创建角色', '配置角色权限矩阵、作用域、成员绑定和职责分离约束。', [['9', '角色'], ['6', '自定义'], ['78', '绑定'], ['0', '职责冲突']], ['作用域', '成员', '权限', '更新'], organizationRows.roles, 'access', '权限矩阵', '切换资源操作并预览继承后的有效权限。'),
  permissions: page('permissions', 'organization', '权限策略', '访问控制', 'key-round', '创建权限策略', '组合 RBAC 与属性规则，约束资源、环境、时段和审批条件。', [['17', '策略'], ['14', '生效'], ['3', '草稿'], ['128', '24H 决策']], ['作用域', '规则', '授权数', '状态'], organizationRows.permissions, 'access', '权限决策模拟器', '输入主体、资源和操作，验证最终授权决策。'),
  requests: page('requests', 'organization', '访问申请', '访问控制', 'inbox', '代提申请', '审批临时角色、资源访问和生产操作权限，自动执行到期回收。', [['6', '待审批'], ['2', '高风险'], ['14 min', '平均处理'], ['0', '逾期']], ['申请角色', '资源', '期限', '状态'], organizationRows.requests, 'access', '审批上下文', '核对业务理由、风险、职责冲突和到期时间。'),
}

export function getDefaultResource(module: PlatformModuleKey): string {
  return PLATFORM_MODULES[module].sections[0].items[0].key
}
