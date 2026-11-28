import type { OntologyDetail } from '@/interfaces/ontology/model'

/** 详情页标签。URL 用 ?tab=，overview 为缺省值（不写进地址）。 */
export type OntologyTabKey = 'overview' | 'design' | 'data-mapping' | 'data' | 'governance'

export const ONTOLOGY_TABS: { key: OntologyTabKey; label: string }[] = [
  { key: 'overview', label: '本体总览' },
  { key: 'design', label: '本体结构' },
  { key: 'data-mapping', label: '数据映射' },
  { key: 'data', label: '实例数据' },
  { key: 'governance', label: '治理推演' },
]

/** 结构标签是画布，需要撑满剩余高度、内部自己滚动；其余标签整页滚动。 */
export const FILL_TABS: ReadonlySet<OntologyTabKey> = new Set(['design'])

export function isOntologyTab(value: unknown): value is OntologyTabKey {
  return typeof value === 'string' && ONTOLOGY_TABS.some((tab) => tab.key === value)
}

/** 每个标签组件的统一契约。标签之间跳转（带 type/element 等参数）直接改路由 query。 */
export interface OntologyTabProps {
  ontology: OntologyDetail
}

export interface OntologyTabEmits {
  /** 打开历史版本弹窗（治理推演「去草稿调整」、实例数据未发布空态等入口） */
  openVersions: [versionId?: string]
  /** 本体元数据或待审批数可能变了，外壳重新拉取 */
  refresh: []
}
