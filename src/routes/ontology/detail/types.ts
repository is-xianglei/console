import type { LocationQuery } from 'vue-router'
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

/**
 * 滚动模型分两档（照参考 OntologyDetailPage）：
 * - 总览、结构固定视口，内容区内部滚动；
 * - 其余标签自然文档流，整页滚动，头部吸顶。
 */
export const VIEWPORT_TABS: ReadonlySet<OntologyTabKey> = new Set(['overview', 'design'])

export function isOntologyTab(value: unknown): value is OntologyTabKey {
  return typeof value === 'string' && ONTOLOGY_TABS.some((tab) => tab.key === value)
}

/**
 * 外部入口用 ?tab=versions（可带 &version=）打开历史版本弹窗，例如图谱页的「返回版本演进」。
 * 返回要定位的版本和去掉这两个参数后的 query；不是这种地址时返回 null。
 */
export function takeVersionsLink(query: LocationQuery): { focusVersionId: number | null; rest: LocationQuery } | null {
  if (query.tab !== 'versions') return null
  const rest = { ...query }
  delete rest.tab
  delete rest.version
  const id = typeof query.version === 'string' ? Number(query.version) : Number.NaN
  return { focusVersionId: Number.isInteger(id) && id > 0 ? id : null, rest }
}

/** 头部版本徽标：同参考，依次取当前发布版本、本体版本号，都没有时显示 v0。 */
export function headerVersionLabel(ontology: Pick<OntologyDetail, 'current_release_version' | 'version'>): string {
  return ontology.current_release_version || ontology.version || 'v0'
}

/** 文件名里去掉控制字符，把 \ / : * ? " < > | 换成下划线；清理后为空时用 ontology（同参考 safeDownloadName）。 */
export function safeDownloadName(value: string): string {
  const printable = [...value.trim()].filter((character) => character.charCodeAt(0) >= 32).join('')
  return printable.replace(/[\\/:*?"<>|]/g, '_') || 'ontology'
}

/** 导出文件名：`本体名_版本号.json`，没有版本号时用 draft（同参考 exportOntology）。 */
export function exportFileName(name: string, version: string | null | undefined): string {
  return `${safeDownloadName(name)}_${safeDownloadName(version || 'draft')}.json`
}

/** 每个标签组件的统一契约。标签之间跳转（带 type/element 等参数）直接改路由 query。 */
export interface OntologyTabProps {
  ontology: OntologyDetail
}

export interface OntologyTabEmits {
  /** 打开历史版本弹窗（治理推演「去草稿调整」、实例数据未发布空态等入口） */
  openVersions: [versionId?: number]
  /** 本体元数据或待审批数可能变了，外壳重新拉取 */
  refresh: []
  /** 治理推演每次拉到待审批列表都上报条数，标签角标随轮询更新（同参考共用一个查询） */
  pendingCount: [count: number]
}
