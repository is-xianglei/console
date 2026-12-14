/** 会话关联的应用标识。 */
export type SessionAppId = string

export type AppRuntimeStatus = 'nominal' | 'warning'

export interface RuntimeAsset {
  name: string
  score: number
  reading: string
  status: AppRuntimeStatus
}

export interface RuntimeMeasure {
  label: string
  value: string
}

/** 制造应用运行工作台数据。 */
export interface WorkbenchApp {
  id: string
  name: string
  icon: string
  status: AppRuntimeStatus
  team: string
  subject: string
  unit: string
  location: string
  score: number
  tabs: string[]
  readingLabel: string
  detail: string
  reviewLabel: string
  assets: RuntimeAsset[]
  measures: RuntimeMeasure[]
  events: string[]
}

/** 当前浏览器中的应用配置，绑定创建时选定的发布版本。 */
export interface CustomWorkbenchApp {
  id: string
  name: string
  ontologyId: number
  ontologyName: string
  releaseId: number
  releaseVersion: string
  lifecycle?: WorkbenchAppLifecycle
}

export interface AppDraftSnapshot {
  revision: number
  summaryVersion: '1.3.0' | '1.2.0' | null
  summarySource: 'orders' | 'at-risk'
}

export interface AppVersion {
  number: string
  snapshot: AppDraftSnapshot
}

export interface WorkbenchAppLifecycle {
  draft: AppDraftSnapshot | null
  versions: AppVersion[]
  current: string | null
}

export interface AppPreviewSelection {
  path: string
  label: string
  version: string
  orderId?: string
}
