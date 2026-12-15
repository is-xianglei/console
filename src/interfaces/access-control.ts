export type AccessSection = 'roles' | 'permissions' | 'requests'
export type ResourceKind = 'agents' | 'apps' | 'datasets' | 'devices' | 'organization'
export type AccessAction = 'read' | 'write' | 'publish' | 'manage'
export type AccessEnvironment = 'development' | 'production'
export type RoleScope = 'workspace' | 'organization'
export type RequestState = 'pending' | 'approved' | 'rejected' | 'revoked'
export type RequestStatus = RequestState | 'expired'
export type ReviewDecision = 'approve' | 'reject' | 'revoke'
export type Grant = `${ResourceKind}:${AccessAction}`

export interface AccessEvent {
  label: string
  actor: string
  at: string
  note: string
}

interface AccessRecordBase {
  id: string
  name: string
  description: string
  updatedAt: string
  history: AccessEvent[]
}

export interface AccessRole extends AccessRecordBase {
  kind: 'roles'
  origin: 'system' | 'custom'
  status: 'enabled' | 'disabled'
  scope: RoleScope
  grants: Grant[]
  subjectIds: string[]
}

export interface AccessPolicy extends AccessRecordBase {
  kind: 'permissions'
  status: 'draft' | 'enabled' | 'disabled'
  effect: 'allow' | 'deny'
  roleId: string
  resource: ResourceKind
  actions: AccessAction[]
  environment: AccessEnvironment | 'any'
}

export interface AccessRequest extends AccessRecordBase {
  kind: 'requests'
  status: RequestState
  requesterId: string
  roleId: string
  roleName: string
  resource: ResourceKind
  target: string
  action: AccessAction
  environment: AccessEnvironment
  durationHours: number
  approvals: number
  requestedAt: string
  expiresAt: string | null
}

export type AccessRecord = AccessRole | AccessPolicy | AccessRequest

export interface AccessData {
  roles: AccessRole[]
  permissions: AccessPolicy[]
  requests: AccessRequest[]
}

export interface SimulationInput {
  roleId: string
  resource: ResourceKind
  action: AccessAction
  environment: AccessEnvironment
}

export type AccessCommand =
  | { type: 'save'; mode: 'create' | 'edit'; record: AccessRecord }
  | { type: 'set-role-status'; id: string; status: AccessRole['status'] }
  | { type: 'set-policy-status'; id: string; status: 'enabled' | 'disabled' }
  | { type: 'delete'; kind: 'roles' | 'permissions'; id: string }
  | { type: 'review'; id: string; decision: ReviewDecision; note: string }
