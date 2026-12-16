/** 创建工作区时允许的工作区类型。 */
export type WorkspaceType = 'personal' | 'team' | 'enterprise'

export interface WorkspaceRole {
  id: number
  code: string
  name: string
  is_system: boolean
}

export interface RoleDetail extends WorkspaceRole {
  workspace_id: number
  description: string
  permission_codes: string[]
}

export interface PermissionPoint {
  code: string
  name: string
  category: string
  delegable: boolean
}

/** 工作区信息。 */
export interface WorkspaceResponse {
  id: number
  name: string
  slug: string
  display_name: string
  logo_url?: string | null
  workspace_type: string
  suspended: boolean
  industry?: string | null
  company_size?: string | null
  billing_email?: string | null
  plan: string
  quotas?: Record<string, unknown>
  settings?: Record<string, unknown>
  roles?: WorkspaceRole[]
  permission_codes?: string[]
  created_at: string
  updated_at: string
}

/** 工作区成员关系。 */
export interface WorkspaceMemberResponse {
  id: number
  workspace_id: number
  user_id: number
  roles: WorkspaceRole[]
  department_id?: number | null
  job_title?: string | null
  invited_by?: number | null
  invited_at?: string | null
  joined_at?: string | null
  created_at: string
  updated_at: string
}

/** 带用户资料的工作区成员信息。 */
export interface WorkspaceMemberDetailResponse {
  id: number
  workspace_id: number
  user_id: number
  username: string
  email: string
  full_name?: string | null
  avatar_url?: string | null
  roles: WorkspaceRole[]
  department_id?: number | null
  job_title?: string | null
  invited_by?: number | null
  invited_at?: string | null
  joined_at?: string | null
  created_at: string
}
