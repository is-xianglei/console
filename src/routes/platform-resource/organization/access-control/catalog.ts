import type { AccessAction, AccessEnvironment, AccessSection, RequestStatus, ResourceKind, RoleScope } from '@/interfaces/access-control'

export const accessSections = {
  roles: {
    title: '角色', icon: 'i-lucide-badge-check', action: '创建角色',
    description: '配置角色的资源权限，绑定人员或群组。',
    search: '搜索角色名称、编号或成员',
  },
  permissions: {
    title: '权限策略', icon: 'i-lucide-key-round', action: '创建权限策略',
    description: '按角色、资源和环境配置访问规则，模拟授权结果。',
    search: '搜索策略名称、编号或资源',
  },
  requests: {
    title: '访问申请', icon: 'i-lucide-inbox', action: '代提申请',
    description: '处理临时访问申请，跟踪审批进度和授权有效期。',
    search: '搜索申请、申请人或资源',
  },
} satisfies Record<AccessSection, { title: string; icon: string; action: string; description: string; search: string }>

export function isAccessSection(key: string): key is AccessSection {
  return Object.hasOwn(accessSections, key)
}

export const resources = {
  agents: 'Agent 配置', apps: '应用', datasets: '数据集', devices: '产线设备', organization: '组织目录',
} satisfies Record<ResourceKind, string>

export const actions = {
  read: '读取', write: '写入', publish: '发布', manage: '管理',
} satisfies Record<AccessAction, string>

export const environments = { development: '开发沙箱', production: '生产环境' } satisfies Record<AccessEnvironment, string>
export const scopes = { workspace: '工作区', organization: '组织' } satisfies Record<RoleScope, string>
export const effects = { allow: '允许', deny: '拒绝' } as const
export const origins = { system: '内置角色', custom: '自定义角色' } as const

export const statusLabels = {
  enabled: '已启用', disabled: '已停用', draft: '草稿', pending: '待审批',
  approved: '已批准', rejected: '已驳回', revoked: '已撤销', expired: '已到期',
} as const

export type AccessStatus = keyof typeof statusLabels
export const statusColors = {
  enabled: 'success', disabled: 'neutral', draft: 'neutral', pending: 'warning',
  approved: 'success', rejected: 'error', revoked: 'neutral', expired: 'neutral',
} as const

export const statusesBySection = {
  roles: ['enabled', 'disabled'],
  permissions: ['enabled', 'draft', 'disabled'],
  requests: ['pending', 'approved', 'rejected', 'revoked', 'expired'],
} satisfies { roles: AccessStatus[]; permissions: AccessStatus[]; requests: RequestStatus[] }

export const reviewLabels = { approve: '批准', reject: '驳回', revoke: '撤销授权' } as const

export function selectItems<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }))
}

export interface RecordAction {
  key: string
  label: string
  icon: string
  color?: 'error'
  run: () => void
}
