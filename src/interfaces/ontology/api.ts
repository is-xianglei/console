// 本体模型模块的请求参数与载荷。字段一律 snake_case，平台资源 ID 为 number（见 model.ts 顶部说明）。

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

// ---------- 本体 ----------

/** GET /api/ontologies 的查询参数。 */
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

/** POST /ontology-domains：名称工作区内唯一，最长 64；说明最长 500。 */
export interface OntologyDomainPayload {
  name: string
  description?: string
}

export type OntologyDomainUpdatePayload = Partial<OntologyDomainPayload>

// ---------- 工作区 ----------

/** PUT /ontologies/{id}/versions/{vid}/workspace：整体回写结构，只有草稿可写。 */
export interface WorkspaceSavePayload {
  /** 加载时拿到的 revision；落后于服务端时返回 409。传 null 是强制覆盖，跳过比对（同参考）。 */
  base_revision: string | null
  object_types: ObjectType[]
  link_types: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  sentinels?: Sentinel[]
  mappings?: OntologyMapping[]
  link_mappings?: OntologyLinkMapping[]
}

/** PUT /ontologies/{id}/layout：只写画布布局，不改 revision；version_id 省略时写当前发布版。 */
export interface CanvasLayoutSavePayload {
  version_id?: number | null
  positions: CanvasLayout
}

// ---------- 版本 ----------

/** POST /ontologies/{id}/versions/{version_id}/drafts（从该版本分出草稿）。 */
export interface DraftCreatePayload {
  /** 自定义分支标签。 */
  version_label?: string
  /** 本次变化目标。 */
  description?: string
  /** 从历史发布恢复：草稿以当前发布作验证基线。 */
  recovery_mode?: 'current_release_trial'
  /** 恢复模式必填：确认过的当前发布 ID，与服务端不一致时 409 release_context_changed。 */
  expected_current_release_id?: number
}

/** POST /ontologies/{id}/versions/{vid}/promote。 */
export interface PromotePayload {
  trial_run_id: number
  impact_hash: string
  version_label?: string
}

// ---------- 总览 ----------

// runtime-summary 的 start / end 直接作为函数参数（YYYY-MM-DD）。

// ---------- 实例浏览 ----------

/** 实例过滤：属性名 → 允许的取值。键是用户定义的属性名，不做大小写转换；真实请求序列化为 JSON 字符串放进 filters 查询参数。 */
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

/** POST /ontologies/{id}/instances/adopt-legacy：比较并写，期望值不符时 409。 */
export interface AdoptLegacyPayload {
  expected_release_id: number
  expected_object_instances: number
  expected_link_instances: number
}

// ---------- 数据集 ----------

/** GET /datasets 的查询参数；不传 page 时由 http 层逐页取完全部。 */
export interface DatasetOverviewParams {
  page?: number
  /** 最大 200。 */
  page_size?: number
  /** upload / manual / sync / pipeline；省略为全部。 */
  source?: 'upload' | 'manual' | 'sync' | 'pipeline'
}

export interface DatasetPreviewParams {
  limit?: number
  offset?: number
}

// ---------- 映射 ----------

/** PUT /ontologies/{id}/versions/{vid}/workspace/mappings。 */
export interface MappingSavePayload {
  base_revision: string
  mappings: OntologyMapping[]
  link_mappings: OntologyLinkMapping[]
}

// ---------- 治理 ----------

export interface RecentFactsParams {
  limit?: number
  /** property | derived | link | object | decision | absence；省略为全部。 */
  kind?: string
  release_id?: number | null
}

/** POST /ontologies/{id}/action-logs/{log_id}/decision。 */
export interface DecidePayload {
  decision: 'approved' | 'rejected'
  reason?: string
  /** 当前发布 ID；与服务端不一致时 409 release_context_changed。 */
  release_id?: number | null
}

/** PATCH /ontologies/{id}/sentinels/{sentinel_id}/operational-state：只改给出的开关。 */
export interface SentinelStatePayload {
  enabled?: boolean
  muted?: boolean
  /** 当前发布 ID；不一致时 409 release_context_changed。 */
  expected_release_id: number
  /** 哨兵的 enable_generation；不一致时 409 sentinel_state_conflict。 */
  expected_generation: number
}

// ---------- 本体网络 ----------

/** GET /ontology-network/graph 的查询参数。 */
export interface NetworkGraphParams {
  ontology_ids: number[]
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
  source_instance_id: string
  target_instance_id: string
  direction?: NetworkDirection
  /** 默认 5。 */
  max_depth?: number
  /** 默认 3。 */
  max_paths?: number
  release_id?: number | null
}

/** POST /ontology-network/{oid}/impact。 */
export interface NetworkImpactPayload {
  instance_id: string
  property: string
  proposed_value: unknown
  direction?: NetworkDirection
  /** 默认 3。 */
  max_depth?: number
  release_id?: number | null
}

// ---------- 图谱编辑器 ----------

/** POST /ontologies/{id}/actions/{action_id}/run（action_id 由函数参数传入）。 */
export interface RunActionPayload {
  /** 目标实例 ID（动作 object_type_id 下的实例）。 */
  target_instance_id?: string
  parameters: Record<string, unknown>
  dry_run?: boolean
}

/** POST /ontologies/{id}/functions/{function_id}/test（function_id 由函数参数传入）。 */
export interface TestFunctionPayload {
  params?: Record<string, unknown>
  /** object 函数的目标实例；也可直接给 object_props。 */
  object_instance_id?: string
  object_props?: Record<string, unknown>
}

/** 自治等级只能在 L1（人审）与 L2（自动）之间切换；L0 由绑定哨兵全部静默决定。 */
export type SettableAutonomyLevel = Exclude<AutonomyLevel, 'L0'>

/** PUT /ontologies/{id}/actions/{action_id}/autonomy。 */
export interface SetAutonomyPayload {
  level: SettableAutonomyLevel
}
