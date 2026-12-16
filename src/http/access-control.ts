import type { AccessData } from '@/interfaces/access-control'

export const previewSubjects = [
  { id: 'person-li', name: '李明', kind: '人员', context: '质量工程部' },
  { id: 'person-chen', name: '陈浩', kind: '人员', context: '设备工程部' },
  { id: 'person-wang', name: '王琳', kind: '人员', context: '安全治理组' },
  { id: 'group-platform', name: 'AI 平台组', kind: '群组', context: '数字化平台部' },
  { id: 'group-quality', name: '质量工程组', kind: '群组', context: '质量工程部' },
  { id: 'group-vendor', name: '外协群组', kind: '群组', context: '数字化平台部' },
] as const

export function makeAccessPreview(now = Date.now()): AccessData {
  function hoursFromNow(hours: number) {
    return new Date(now + hours * 3_600_000).toISOString()
  }

  return {
    roles: [
      { kind: 'roles', id: 'ROLE-0003', name: 'Agent 配置管理员', description: '维护 Agent 及其连接资源的配置。', origin: 'custom', status: 'enabled', scope: 'workspace', grants: ['agents:read', 'agents:write', 'agents:manage', 'datasets:read'], subjectIds: ['group-platform'], updatedAt: hoursFromNow(-2), history: [] },
      { kind: 'roles', id: 'ROLE-0007', name: '治理审批人', description: '查看应用和组织目录，审批访问申请。', origin: 'system', status: 'enabled', scope: 'organization', grants: ['apps:read', 'organization:read', 'organization:manage'], subjectIds: ['person-wang'], updatedAt: hoursFromNow(-23), history: [] },
      { kind: 'roles', id: 'ROLE-0009', name: '应用开发者', description: '在沙箱开发、测试应用，生产发布按策略审批。', origin: 'custom', status: 'enabled', scope: 'workspace', grants: ['apps:read', 'apps:write', 'datasets:read'], subjectIds: ['person-li', 'group-quality'], updatedAt: hoursFromNow(-52), history: [] },
      { kind: 'roles', id: 'ROLE-0011', name: '设备工程师', description: '读取产线设备与运行数据。', origin: 'custom', status: 'enabled', scope: 'workspace', grants: ['devices:read', 'datasets:read'], subjectIds: ['person-chen'], updatedAt: hoursFromNow(-70), history: [] },
      { kind: 'roles', id: 'ROLE-0012', name: '外协开发者', description: '访问开发沙箱内的示例应用。', origin: 'custom', status: 'enabled', scope: 'workspace', grants: ['apps:read'], subjectIds: ['group-vendor'], updatedAt: hoursFromNow(-78), history: [] },
      { kind: 'roles', id: 'ROLE-0013', name: '目录观察员', description: '曾用于目录迁移检查。', origin: 'custom', status: 'disabled', scope: 'workspace', grants: ['organization:read'], subjectIds: [], updatedAt: hoursFromNow(-145), history: [] },
    ],
    permissions: [
      { kind: 'permissions', id: 'ACL-0017', name: '质量域应用发布策略', description: '允许治理审批人在生产环境发布应用。', status: 'enabled', effect: 'allow', roleId: 'ROLE-0007', resource: 'apps', actions: ['publish'], environment: 'production', updatedAt: hoursFromNow(-3), history: [] },
      { kind: 'permissions', id: 'ACL-0023', name: '设备数据写入限制', description: '常规访问禁止写入生产设备。临时写入走单独的访问申请。', status: 'enabled', effect: 'deny', roleId: '', resource: 'devices', actions: ['write'], environment: 'production', updatedAt: hoursFromNow(-25), history: [] },
      { kind: 'permissions', id: 'ACL-0031', name: '外协沙箱访问', description: '为外协开发者开放开发沙箱的示例数据读取。', status: 'draft', effect: 'allow', roleId: 'ROLE-0012', resource: 'datasets', actions: ['read'], environment: 'development', updatedAt: hoursFromNow(-61), history: [] },
    ],
    requests: [
      { kind: 'requests', id: 'REQ-2041', name: '质量应用发布', description: '为质量缺陷分析应用发布 1.3 版本，需要临时生产权限。', status: 'pending', requesterId: 'person-li', roleId: 'ROLE-0009', roleName: '应用开发者', resource: 'apps', target: '质量工作区', action: 'publish', environment: 'production', durationHours: 720, approvals: 0, requestedAt: hoursFromNow(-1), updatedAt: hoursFromNow(-1), expiresAt: null, history: [{ label: '提交申请', actor: '李明', at: hoursFromNow(-1), note: '' }] },
      { kind: 'requests', id: 'REQ-2038', name: '设备写入权限', description: '执行泵组参数校准，需要受控写入窗口。', status: 'pending', requesterId: 'person-chen', roleId: 'ROLE-0011', roleName: '设备工程师', resource: 'devices', target: '产线 A', action: 'write', environment: 'production', durationHours: 8, approvals: 1, requestedAt: hoursFromNow(-4), updatedAt: hoursFromNow(-2), expiresAt: null, history: [{ label: '初审通过', actor: '王琳', at: hoursFromNow(-2), note: '确认设备变更窗口。' }, { label: '提交申请', actor: '陈浩', at: hoursFromNow(-4), note: '' }] },
      { kind: 'requests', id: 'REQ-2021', name: '沙箱测试续期', description: '续期脱敏数据与应用测试环境访问。', status: 'approved', requesterId: 'person-li', roleId: 'ROLE-0012', roleName: '外协开发者', resource: 'datasets', target: '沙箱示例数据集', action: 'read', environment: 'development', durationHours: 336, approvals: 1, requestedAt: hoursFromNow(-40), updatedAt: hoursFromNow(-36), expiresAt: hoursFromNow(300), history: [{ label: '已批准', actor: '王琳', at: hoursFromNow(-36), note: '仅限开发环境的示例数据。' }, { label: '提交申请', actor: '李明', at: hoursFromNow(-40), note: '' }] },
    ],
  }
}
