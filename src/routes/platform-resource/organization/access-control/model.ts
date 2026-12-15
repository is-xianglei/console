import { previewSubjects } from '@/http/access-control'
import type {
  AccessCommand, AccessData, AccessEvent, AccessPolicy, AccessRecord, AccessRequest, AccessRole, AccessSection,
  RequestStatus, ReviewDecision, SimulationInput,
} from '@/interfaces/access-control'
import { actions, effects, environments, origins, resources, scopes, statusLabels, type AccessStatus } from './catalog'

const HOUR = 3_600_000
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function formatAccessTime(at: string) {
  return dateFormat.format(new Date(at))
}

export function formatAccessDuration(hours: number) {
  return hours >= 24 && hours % 24 === 0 ? `${hours / 24} 天` : `${hours} 小时`
}

export function subjectName(id: string) {
  return previewSubjects.find(subject => subject.id === id)?.name ?? '未知申请人'
}

export function roleName(data: AccessData, roleId: string) {
  if (!roleId) return '所有角色'
  return data.roles.find(role => role.id === roleId)?.name ?? '已移除角色'
}

export function requestStatus(request: AccessRequest, now: number): RequestStatus {
  if (request.status === 'approved' && request.expiresAt && Date.parse(request.expiresAt) <= now) return 'expired'
  return request.status
}

export function requiredReviews(request: Pick<AccessRequest, 'environment' | 'action'>) {
  return request.environment === 'production' && request.action !== 'read' ? 2 : 1
}

export function recordStatus(record: AccessRecord, now: number): AccessStatus {
  return record.kind === 'requests' ? requestStatus(record, now) : record.status
}

export function statusLabel(record: AccessRecord, now: number) {
  if (record.kind === 'requests' && record.status === 'pending' && record.approvals > 0) return '待复审'
  return statusLabels[recordStatus(record, now)]
}

export const columnLabels = {
  roles: ['类型 / 作用域', '绑定主体', '权限项'],
  permissions: ['效果', '角色 / 资源', '适用环境'],
  requests: ['申请角色', '资源 / 操作', '有效期'],
} satisfies Record<AccessSection, [string, string, string]>

export function recordColumns(record: AccessRecord, data: AccessData): [string, string, string] {
  switch (record.kind) {
    case 'roles':
      return [`${origins[record.origin]} · ${scopes[record.scope]}`, `${record.subjectIds.length} 个`, `${record.grants.length} 项`]
    case 'permissions':
      return [effects[record.effect], `${roleName(data, record.roleId)} · ${resources[record.resource]}`, record.environment === 'any' ? '所有环境' : environments[record.environment]]
    case 'requests':
      return [record.roleName, `${record.target} · ${actions[record.action]}`, formatAccessDuration(record.durationHours)]
  }
}

export function filterAccessRecords(records: AccessRecord[], data: AccessData, search: string, filter: string, now: number) {
  const term = search.trim().toLowerCase()
  return records.filter((record) => {
    if (filter === 'custom' && (record.kind !== 'roles' || record.origin !== 'custom')) return false
    if (filter === 'high-risk') {
      if (record.kind !== 'requests' || record.status !== 'pending' || requiredReviews(record) < 2) return false
    } else if (filter !== 'all' && filter !== 'custom' && recordStatus(record, now) !== filter) {
      return false
    }
    if (!term) return true
    const extra = record.kind === 'roles' ? record.subjectIds.map(subjectName) : record.kind === 'requests' ? [subjectName(record.requesterId), resources[record.resource]] : []
    return [record.id, record.name, record.description, statusLabel(record, now), ...recordColumns(record, data), ...extra]
      .some(value => value.toLowerCase().includes(term))
  }).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

export function newAccessRecord(kind: AccessSection, id: string, at: string): AccessRecord {
  const base = { id, name: '', description: '', history: [], updatedAt: at }
  switch (kind) {
    case 'roles':
      return { ...base, kind, origin: 'custom', status: 'enabled', scope: 'workspace', grants: [], subjectIds: [] }
    case 'permissions':
      return { ...base, kind, status: 'draft', effect: 'allow', roleId: '', resource: 'apps', actions: ['read'], environment: 'any' }
    case 'requests':
      return { ...base, kind, status: 'pending', requesterId: '', roleId: '', roleName: '', resource: 'apps', target: '', action: 'read', environment: 'development', durationHours: 24, approvals: 0, requestedAt: at, expiresAt: null }
  }
}

export function simulateAccess(data: AccessData, input: SimulationInput) {
  const role = data.roles.find(item => item.id === input.roleId)
  const matched = data.permissions.filter(policy => policy.status === 'enabled'
    && (!policy.roleId || policy.roleId === input.roleId)
    && policy.resource === input.resource && policy.actions.includes(input.action)
    && (policy.environment === 'any' || policy.environment === input.environment))
  const denied = matched.find(policy => policy.effect === 'deny')
  const allowed = matched.find(policy => policy.effect === 'allow')
  if (!role || role.status !== 'enabled') return { allowed: false, reason: '所选角色不可用。', matched: [] }
  if (denied) return { allowed: false, reason: `命中拒绝策略「${denied.name}」。`, matched }
  if (allowed) return { allowed: true, reason: `命中允许策略「${allowed.name}」。`, matched }
  if (role.grants.includes(`${input.resource}:${input.action}`)) return { allowed: true, reason: `角色「${role.name}」的权限矩阵包含此操作。`, matched }
  return { allowed: false, reason: '没有匹配的授权策略或角色权限。', matched }
}

export function canEdit(record: AccessRecord) {
  if (record.kind === 'roles') return record.origin === 'custom'
  if (record.kind === 'requests') return record.status === 'pending' && record.approvals === 0
  return true
}

type UpdateResult = { data: AccessData } | { error: string }

function prependEvent<T extends AccessRecord>(record: T, event: AccessEvent): T {
  return { ...record, updatedAt: event.at, history: [event, ...record.history] }
}

function put<T extends AccessRecord>(records: T[], record: T) {
  return records.some(item => item.id === record.id) ? records.map(item => item.id === record.id ? record : item) : [record, ...records]
}

function saveRecord(data: AccessData, command: Extract<AccessCommand, { type: 'save' }>, event: AccessEvent): UpdateResult {
  const { record, mode } = command
  const items = data[record.kind]
  const previous = items.find(item => item.id === record.id)
  if (mode === 'edit' && (!previous || !canEdit(previous) || previous.updatedAt !== record.updatedAt)) {
    return { error: '记录已变化，请关闭表单后重新打开。' }
  }
  if (mode === 'create' && previous) return { error: '记录编号已占用，请重新打开表单。' }

  const name = record.name.trim()
  const description = record.description.trim()
  if (!name) return { error: '请输入名称。' }
  if (name.length > 80 || description.length > 500) return { error: '名称最多 80 字，说明最多 500 字。' }
  if (record.kind !== 'requests' && items.some(item => item.id !== record.id && item.name.toLowerCase() === name.toLowerCase())) {
    return { error: '名称已存在，请使用其他名称。' }
  }

  const saved = prependEvent({ ...record, name, description, history: previous?.history ?? [] }, {
    ...event, label: previous ? '更新配置' : record.kind === 'requests' ? '提交申请' : '创建记录',
  })
  if (saved.kind === 'roles') {
    if (saved.origin !== 'custom') return { error: '内置角色仅支持查看和复制。' }
    return { data: { ...data, roles: put(data.roles, { ...saved, grants: [...saved.grants], subjectIds: [...saved.subjectIds] }) } }
  }
  if (saved.kind === 'permissions') {
    if (saved.roleId && !data.roles.some(role => role.id === saved.roleId)) return { error: '策略关联的角色已移除。' }
    if (!saved.actions.length) return { error: '请至少选择一项操作。' }
    return { data: { ...data, permissions: put(data.permissions, { ...saved, actions: [...saved.actions], status: previous?.kind === 'permissions' ? previous.status : 'draft' }) } }
  }
  if (!previewSubjects.some(subject => subject.id === saved.requesterId && subject.kind === '人员')) return { error: '请选择申请人。' }
  const role = data.roles.find(item => item.id === saved.roleId && item.status === 'enabled')
  if (!role) return { error: '请选择已启用的角色。' }
  const target = saved.target.trim()
  if (!target || target.length > 100 || !description) return { error: '请输入资源名称（最多 100 字）和申请理由。' }
  if (!Number.isInteger(saved.durationHours) || saved.durationHours < 1 || saved.durationHours > 720) {
    return { error: '有效期须为 1 到 720 之间的整数小时。' }
  }
  const requestedAt = previous?.kind === 'requests' ? previous.requestedAt : event.at
  return { data: { ...data, requests: put(data.requests, { ...saved, target, roleName: role.name, status: 'pending', approvals: 0, expiresAt: null, requestedAt }) } }
}

function reviewRequest(data: AccessData, id: string, decision: ReviewDecision, note: string, event: AccessEvent, now: number): UpdateResult {
  const request = data.requests.find(item => item.id === id)
  if (!request || requestStatus(request, now) !== (decision === 'revoke' ? 'approved' : 'pending')) {
    return { error: '申请状态已变化，请刷新后查看详情。' }
  }
  const reason = note.trim()
  if (decision !== 'approve' && !reason) return { error: '请填写处理理由。' }
  if (reason.length > 500) return { error: '处理备注最多 500 字。' }
  if (decision === 'approve' && !data.roles.some(role => role.id === request.roleId && role.status === 'enabled')) {
    return { error: '申请角色已停用或移除，请先核对角色配置。' }
  }
  const approvals = request.approvals + (decision === 'approve' ? 1 : 0)
  const finalApproval = decision === 'approve' && approvals >= requiredReviews(request)
  const status = decision === 'revoke' ? 'revoked' : decision === 'reject' ? 'rejected' : finalApproval ? 'approved' : 'pending'
  const label = decision === 'approve' && !finalApproval ? '初审通过' : statusLabels[status]
  const expiresAt = finalApproval ? new Date(now + request.durationHours * HOUR).toISOString() : request.expiresAt
  const updated = prependEvent({ ...request, status, approvals, expiresAt } satisfies AccessRequest, { ...event, label, note: reason })
  return { data: { ...data, requests: put(data.requests, updated) } }
}

export function applyAccessCommand(data: AccessData, command: AccessCommand, actor: string, now: number): UpdateResult {
  const event = { label: '', actor, at: new Date(now).toISOString(), note: '' }
  switch (command.type) {
    case 'save': return saveRecord(data, command, event)
    case 'review': return reviewRequest(data, command.id, command.decision, command.note, event, now)
    case 'set-role-status': {
      const role = data.roles.find(item => item.id === command.id)
      if (!role || role.origin === 'system') return { error: '该角色不可变更状态。' }
      const next = prependEvent<AccessRole>({ ...role, status: command.status }, { ...event, label: statusLabels[command.status] })
      return { data: { ...data, roles: put(data.roles, next) } }
    }
    case 'set-policy-status': {
      const policy = data.permissions.find(item => item.id === command.id)
      if (!policy) return { error: '未找到该策略。' }
      if (command.status === 'enabled' && policy.roleId && !data.roles.some(role => role.id === policy.roleId && role.status === 'enabled')) {
        return { error: '请先启用策略关联的角色。' }
      }
      const next = prependEvent<AccessPolicy>({ ...policy, status: command.status }, { ...event, label: statusLabels[command.status] })
      return { data: { ...data, permissions: put(data.permissions, next) } }
    }
    case 'delete': {
      if (command.kind === 'permissions') return { data: { ...data, permissions: data.permissions.filter(item => item.id !== command.id) } }
      const role = data.roles.find(item => item.id === command.id)
      if (!role || role.origin === 'system') return { error: '该角色不可删除。' }
      const inUse = data.permissions.some(policy => policy.roleId === role.id) || data.requests.some(request => {
        const status = requestStatus(request, now)
        return request.roleId === role.id && (status === 'pending' || status === 'approved')
      })
      if (inUse) return { error: '该角色仍有关联策略或未结束的申请，请先处理这些关联记录。' }
      return { data: { ...data, roles: data.roles.filter(item => item.id !== command.id) } }
    }
  }
}
