/** 应用平台 API 返回的应用记录。 */
export interface ApplicationResponse {
  id: string
  workspace_id: number
  developer_user_id: number
  name: string
  description: string
  visibility: 'private' | 'workspace'
  ontology_id: number
  ontology_release_id: string
  ontology_release_version: string
  draft_revision_id: string | null
  current_version_id: string | null
  updated_at: string
}

export interface ApplicationPage {
  items: ApplicationResponse[]
  total: number
  page: number
  page_size: number
}

export type ApplicationBuildStatus = 'queued' | 'running' | 'succeeded' | 'failed'

export type ApplicationBuildPhase =
  | 'creating_sandbox'
  | 'initializing'
  | 'snapshotting_source'
  | 'installing_dependencies'
  | 'starting_dev_server'
  | 'checking'
  | 'building_frontend'
  | 'packaging'
  | 'uploading_preview'

export interface ApplicationBuildResponse {
  id: string
  revision_id: string | null
  input_hash: string
  status: ApplicationBuildStatus
  phase: ApplicationBuildPhase | null
  error_code: string | null
  error_message: string | null
  started_at: string | null
  finished_at: string | null
}

export interface ApplicationRuntimeResponse {
  application_id: string
  latest_build_id: string | null
  target_revision_id: string | null
  status: 'queued' | 'building' | 'candidate_ready' | 'ready' | 'failed'
  phase: ApplicationBuildPhase | null
  active_build_id: string | null
  candidate_build_id: string | null
  error_code: string | null
  error_message: string | null
  source_ready: boolean
  latest_build: ApplicationBuildResponse | null
}

export interface ApplicationPreviewUrlResponse {
  preview_url: string
  expires_at: string
}

export interface ApplicationBuildLogEvent {
  type: string
  phase?: ApplicationBuildPhase | null
  stream?: 'stdout' | 'stderr'
  text?: string
  status?: ApplicationBuildStatus
  error_code?: string
  error_message?: string
  [key: string]: unknown
}
