// 本体模型模块的请求参数与载荷。命名、大小写与对应接口一致（见 model.ts 顶部说明）。

import type {
  AutonomyLevel,
  CanvasLayout,
  FilterValue,
  LinkType,
  ObjectType,
  OntologyAction,
  OntologyDetail,
  OntologyFunction,
  OntologyLinkMapping,
  OntologyMapping,
  Sentinel,
} from './model'

// ---------- v1 本体 ----------

/** GET /api/v1/ontologies 的查询参数。 */
export interface OntologyListParams {
  /** 名称关键字（模糊匹配）。 */
  name?: string
  domain?: string
  page?: number
  page_size?: number
}

export interface OntologyCreatePayload {
  name: string
  domain: string
  description?: string
  icon?: string
  build_mode?: string
}

export type OntologyUpdatePayload = Partial<Pick<OntologyDetail, 'name' | 'domain' | 'description' | 'icon' | 'status'>>

// ---------- v2 工作区 ----------

/** PUT /ontologies/{id}/versions/{vid}/workspace：整体回写结构，只有草稿可写。 */
export interface WorkspaceSavePayload {
  /** 加载时拿到的 revision；落后于服务端时返回 409。 */
  baseRevision: string
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  sentinels?: Sentinel[]
  mappings?: OntologyMapping[]
  linkMappings?: OntologyLinkMapping[]
}

/** PUT /ontologies/{id}/layout：只写画布布局，不改 revision；versionId 省略时写当前发布版。 */
export interface CanvasLayoutSavePayload {
  versionId?: string | null
  positions: CanvasLayout
}

// ---------- 版本 ----------

/** POST /ontologies/{id}/versions/{sourceVersionId}/drafts。 */
export interface DraftCreatePayload {
  /** 自定义分支标签。 */
  versionLabel?: string
  /** 本次变化目标。 */
  description?: string
}

/** POST /ontologies/{id}/versions/{vid}/promote。 */
export interface PromotePayload {
  trialRunId: string
  impactHash: string
  versionLabel?: string
}

// ---------- formal 总览 ----------

// runtime-summary 的 start / end 直接作为函数参数（YYYY-MM-DD）。

// ---------- 实例浏览 ----------

/** 实例过滤：属性名 → 允许的取值（真实请求序列化为 JSON 字符串放进 filters 参数）。 */
export type InstanceFilters = Record<string, FilterValue[]>

export interface ObjectListParams {
  object_type_id: string
  page?: number
  page_size?: number
  keyword?: string
  filters?: InstanceFilters
  /** 按数据出处过滤：pipeline | manual | import | action。 */
  source?: string
}

export interface LinkListParams {
  link_type_id: string
  page?: number
  page_size?: number
  keyword?: string
  filters?: InstanceFilters
}

export type InstanceStatsParams = { object_type_id: string } | { link_type_id: string }

export interface InstanceFactsParams {
  limit?: number
  offset?: number
  property_name?: string
}

/** POST /formal/ontologies/{id}/instance-browser/adopt-legacy：比较并写，期望值不符时 409。 */
export interface AdoptLegacyPayload {
  expectedReleaseId: string
  expectedObjectInstances: number
  expectedLinkInstances: number
}

// ---------- 数据集 ----------

export interface DatasetPreviewParams {
  limit?: number
  offset?: number
}

// ---------- 映射 ----------

/** PUT /ontologies/{id}/versions/{vid}/workspace/mappings。 */
export interface MappingSavePayload {
  baseRevision: string
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
}

// ---------- 治理 ----------

export interface RecentFactsParams {
  limit?: number
  /** property | derived | link | object | decision | absence；省略为全部。 */
  kind?: string
  release_id?: string | null
}

/** POST /formal/ontologies/{id}/action-logs/{logId}/decide。 */
export interface DecidePayload {
  decision: 'approved' | 'rejected'
  reason?: string
  /** 当前发布 ID；与服务端不一致时 409 release_context_changed。 */
  releaseId?: string | null
}

// ---------- 本体网络 ----------

/** GET /ontology-network/graph 的查询参数。 */
export interface NetworkGraphParams {
  ontology_ids: string[]
  /** 1=只看结构（对象类型+关系）；2=结构+实例。 */
  level: 1 | 2
  query?: string
  /** L2 每个对象类型最多取多少实例，默认 20。 */
  limit_per_type?: number
  /** 同名对象类型跨本体桥接，默认 true。 */
  bridge_same_name?: boolean
}

export type NetworkDirection = 'both' | 'outgoing' | 'incoming'

/** POST /ontology-network/{oid}/paths。 */
export interface NetworkPathPayload {
  sourceInstanceId: string
  targetInstanceId: string
  direction?: NetworkDirection
  /** 默认 5。 */
  maxDepth?: number
  /** 默认 3。 */
  maxPaths?: number
  releaseId?: string | null
}

/** POST /ontology-network/{oid}/impact。 */
export interface NetworkImpactPayload {
  instanceId: string
  property: string
  proposedValue: unknown
  direction?: NetworkDirection
  /** 默认 3。 */
  maxDepth?: number
  releaseId?: string | null
}

// ---------- 图谱编辑器 ----------

/** POST /formal/ontologies/{id}/run-action（actionId 由函数参数传入）。 */
export interface RunActionPayload {
  /** 目标实例 ID（动作 objectTypeId 下的实例）。 */
  targetInstanceId?: string
  parameters: Record<string, unknown>
  dryRun?: boolean
}

/** POST /formal/ontologies/{id}/test-function（functionId 由函数参数传入）。 */
export interface TestFunctionPayload {
  params?: Record<string, unknown>
  /** object 函数的目标实例；也可直接给 objectProps。 */
  objectInstanceId?: string
  objectProps?: Record<string, unknown>
}

/** 自治等级只能在 L1（人审）与 L2（自动）之间切换；L0 由绑定哨兵全部静默决定。 */
export type SettableAutonomyLevel = Exclude<AutonomyLevel, 'L0'>
