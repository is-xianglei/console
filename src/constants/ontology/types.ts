// 模拟世界的内部类型：只给 src/http/ontology 的 mock 实现使用，页面不要直接引用。

import type {
  ActionExecutionLog,
  BusinessModelSnapshot,
  CanvasLayout,
  CuratedDatasetStatus,
  DatasetFieldType,
  DatasetVersionItem,
  DynamicSentinel,
  InstanceFact,
  LinkInstance,
  LinkType,
  ObjectInstance,
  ObjectType,
  OntologyAction,
  OntologyDomain,
  OntologyFunction,
  OntologyLinkMapping,
  OntologyListItem,
  OntologyMapping,
  Pipeline,
  RuntimeStateConflict,
  Sentinel,
  SentinelFiring,
  VersionNode,
  VersionSemanticLayer,
} from '@/interfaces/ontology/model'

/** 一个版本的完整结构快照。 */
export interface MockSnapshot {
  objectTypes: ObjectType[]
  linkTypes: LinkType[]
  actions: OntologyAction[]
  functions: OntologyFunction[]
  sentinels: Sentinel[]
  mappings: OntologyMapping[]
  linkMappings: OntologyLinkMapping[]
}

export interface MockVersion {
  node: VersionNode
  snapshot: MockSnapshot
  canvasLayout: CanvasLayout
  semantic: VersionSemanticLayer | null
  /** 业务文档落后于结构（documentStale）。 */
  semanticStale: boolean
  /** 种子声明：store 初始化时以该时间为该版本跑一次试跑。 */
  seedTrialAt?: string
}

export interface MockRuntime {
  /** 当前发布的运行投影。 */
  instances: ObjectInstance[]
  links: LinkInstance[]
  facts: InstanceFact[]
  logs: ActionExecutionLog[]
  firings: SentinelFiring[]
  /** 未归属任何发布的历史实例（adopt-legacy 用）。 */
  legacyInstances: ObjectInstance[]
  legacyLinks: LinkInstance[]
  dynamicSentinels: DynamicSentinel[]
}

/** 本体元数据（四类计数在读取时按当前快照计算）。 */
export type MockOntologyInfo = Omit<OntologyListItem, 'entity_count' | 'relation_count' | 'action_count' | 'sentinel_count'>

export interface MockWorldModelService {
  serviceId: string
  name: string
  status: string
  objectTypeIds: string[]
}

export interface MockOntology {
  info: MockOntologyInfo
  versions: MockVersion[]
  runtime: MockRuntime
  businessModel: BusinessModelSnapshot | null
  /** 依赖本体对象类型的已发布推演服务（影响分析 worldModelImpact）。 */
  worldModelServices: MockWorldModelService[]
  /** 版本 ID → 试跑候选值与当前运行态的冲突。 */
  runtimeConflicts: Record<string, RuntimeStateConflict[]>
}

export interface MockDatasetColumn {
  name: string
  display_name: string
  type: DatasetFieldType
  nullable: boolean
}

export interface MockDataset {
  id: string
  name: string
  rawName: string
  /** curated=成品数据集（走审核）；manual=人工数据集；sync=同步落地的原始表。 */
  kind: 'curated' | 'manual' | 'sync'
  /** 仅成品数据集有审核状态。 */
  status: CuratedDatasetStatus | null
  /** 人工 / 原始表的落地方式。 */
  source: 'sync' | 'upload' | 'manual'
  qualityScore: number | null
  primaryKey: string
  pipelineId: string | null
  connectionName: string
  columns: MockDatasetColumn[]
  rows: Record<string, unknown>[]
  versions: DatasetVersionItem[]
  createdAt: string
  updatedAt: string
}

export interface MockOntologyWorld {
  now: string
  domains: OntologyDomain[]
  ontologies: MockOntology[]
  datasets: MockDataset[]
  pipelines: Pipeline[]
}
