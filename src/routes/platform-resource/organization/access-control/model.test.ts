import { describe, expect, it } from 'vitest'
import { makeAccessPreview } from '@/http/access-control'
import type { AccessCommand, AccessData, AccessPolicy, AccessRole, SimulationInput } from '@/interfaces/access-control'
import { applyAccessCommand, filterAccessRecords, requestStatus, simulateAccess } from './model'

const now = Date.UTC(2026, 11, 15, 4)
const preview = () => makeAccessPreview(now)
const apply = (data: AccessData, command: AccessCommand, at = now) => {
  const result = applyAccessCommand(data, command, '测试审批人', at)
  if ('error' in result) throw new Error(result.error)
  return result.data
}

const productionWrite: SimulationInput = { roleId: 'ROLE-0011', resource: 'devices', action: 'write', environment: 'production' }

describe('访问控制配置', () => {
  it('校验重名，并保护内置角色与仍有关联的自定义角色', () => {
    const data = preview()
    const role = data.roles[0]!
    const duplicate: AccessRole = { ...role, id: 'new-role', name: ` ${role.name} ` }
    expect(applyAccessCommand(data, { type: 'save', mode: 'create', record: duplicate }, '测试人', now)).toHaveProperty('error')
    expect(applyAccessCommand(data, { type: 'set-role-status', id: 'ROLE-0007', status: 'disabled' }, '测试人', now)).toHaveProperty('error')
    expect(applyAccessCommand(data, { type: 'delete', kind: 'roles', id: 'ROLE-0009' }, '测试人', now)).toHaveProperty('error')
    expect(apply(data, { type: 'delete', kind: 'roles', id: role.id }).roles.some(item => item.id === role.id)).toBe(false)
  })

  it('保存权限矩阵和主体绑定，并拒绝旧表单覆盖新状态', () => {
    const data = preview()
    const role = data.roles[0]!
    const edited: AccessRole = { ...role, grants: ['apps:read'], subjectIds: ['person-li'] }
    const saved = apply(data, { type: 'save', mode: 'edit', record: edited })
    expect(saved.roles[0]).toMatchObject({ grants: ['apps:read'], subjectIds: ['person-li'], history: [{ label: '更新配置' }] })
    expect(applyAccessCommand(saved, { type: 'save', mode: 'edit', record: edited }, '测试人', now + 1)).toHaveProperty('error')
    expect(filterAccessRecords(saved.roles, saved, '李明', 'custom', now).map(item => item.id)).toContain(role.id)
  })

  it('拒绝未选择操作的策略，并将新策略保存为草稿', () => {
    const data = preview()
    const record: AccessPolicy = { ...data.permissions[0]!, id: 'new-policy', name: '发布预览', actions: [] }
    expect(applyAccessCommand(data, { type: 'save', mode: 'create', record }, '测试人', now)).toHaveProperty('error')
    const saved = apply(data, { type: 'save', mode: 'create', record: { ...record, actions: ['publish'] } })
    expect(saved.permissions.find(item => item.id === record.id)?.status).toBe('draft')
    expect(apply(saved, { type: 'set-policy-status', id: record.id, status: 'enabled' }).permissions[0]?.status).toBe('enabled')
  })
})

describe('策略模拟', () => {
  it('拒绝策略优先于匹配的允许策略与角色权限', () => {
    const data = preview()
    const deny = data.permissions.find(policy => policy.id === 'ACL-0023')!
    data.permissions.push({ ...deny, id: 'allow-test', effect: 'allow', name: '测试允许' })
    data.roles.find(role => role.id === productionWrite.roleId)!.grants.push('devices:write')
    const result = simulateAccess(data, productionWrite)
    expect(result.allowed).toBe(false)
    expect(result.matched).toHaveLength(2)
    expect(result.reason).toContain(deny.name)
  })

  it('考虑生效状态、操作与环境，并在未命中策略时检查角色权限', () => {
    const data = preview()
    expect(simulateAccess(data, { ...productionWrite, action: 'read' }).allowed).toBe(true)
    expect(simulateAccess(data, { ...productionWrite, environment: 'development' }).matched).toEqual([])
    const input: SimulationInput = { roleId: 'ROLE-0012', resource: 'datasets', action: 'read', environment: 'development' }
    expect(simulateAccess(data, input).allowed).toBe(false)
    const enabled = apply(data, { type: 'set-policy-status', id: 'ACL-0031', status: 'enabled' })
    expect(simulateAccess(enabled, input).allowed).toBe(true)
    const disabled = apply(enabled, { type: 'set-role-status', id: input.roleId, status: 'disabled' })
    expect(simulateAccess(disabled, input).allowed).toBe(false)
  })
})

describe('访问申请审批', () => {
  it('生产写操作按两个阶段审批，并从最终批准时计算到期', () => {
    const command = { type: 'review', id: 'REQ-2041', decision: 'approve', note: '核对确认' } as const
    const initial = apply(preview(), command)
    const firstReview = initial.requests.find(item => item.id === command.id)!
    expect(firstReview).toMatchObject({ status: 'pending', approvals: 1, expiresAt: null })
    const approved = apply(initial, command, now + 60_000)
    const request = approved.requests.find(item => item.id === command.id)!
    expect(request).toMatchObject({ status: 'approved', approvals: 2 })
    expect(request.history[0]?.label).toBe('已批准')
    const expiry = now + 60_000 + request.durationHours * 3_600_000
    expect(request.expiresAt).toBe(new Date(expiry).toISOString())
    expect(requestStatus(request, expiry - 1)).toBe('approved')
    expect(requestStatus(request, expiry)).toBe('expired')
    expect(applyAccessCommand(approved, { ...command, decision: 'revoke' }, '测试人', expiry)).toHaveProperty('error')
  })

  it('驳回与撤销必须有理由，结束后的记录保留申请与审批历史', () => {
    const data = preview()
    const reject = { type: 'review', id: 'REQ-2041', decision: 'reject', note: ' ' } as const
    expect(applyAccessCommand(data, reject, '测试人', now)).toHaveProperty('error')
    const rejected = apply(data, { ...reject, note: '超出时间窗口' })
    expect(rejected.requests.find(item => item.id === reject.id)).toMatchObject({ status: 'rejected', history: [{ label: '已驳回', note: '超出时间窗口' }, { label: '提交申请' }] })
    const revoked = apply(rejected, { type: 'review', decision: 'revoke', id: 'REQ-2021', note: '测试结束' })
    expect(revoked.requests.find(item => item.id === 'REQ-2021')).toMatchObject({ status: 'revoked' })
  })
})
