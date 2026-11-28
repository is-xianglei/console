import type { OntologyListItem } from '@/interfaces/ontology/model'

/** 每页本体条数。每页第一格固定是「新建本体」卡，加上它正好排满 3 列或 4 列的整行。 */
export const ONTOLOGY_PAGE_SIZES = [11, 23, 47]

export const ONTOLOGY_NAME_MAX = 200
export const ONTOLOGY_DESCRIPTION_MAX = 500

/** 与 OpenOntology 后端的导入上限一致，超出的文件在前端直接拦下，不必上传。 */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024

export const DEFAULT_ONTOLOGY_ICON = 'i-lucide-network'

export interface OntologyIconOption {
  value: string
  label: string
}

/** 图标候选：制造业场景常见的业务主题。label 用于 tooltip 和读屏。 */
export const ONTOLOGY_ICON_OPTIONS: OntologyIconOption[] = [
  { value: 'i-lucide-network', label: '通用' },
  { value: 'i-lucide-factory', label: '工厂' },
  { value: 'i-lucide-wrench', label: '设备运维' },
  { value: 'i-lucide-cog', label: '机械设备' },
  { value: 'i-lucide-shield-check', label: '质量' },
  { value: 'i-lucide-zap', label: '能源' },
  { value: 'i-lucide-calendar-clock', label: '生产排程' },
  { value: 'i-lucide-boxes', label: '物料' },
  { value: 'i-lucide-package', label: '产品' },
  { value: 'i-lucide-warehouse', label: '仓储' },
  { value: 'i-lucide-truck', label: '物流' },
  { value: 'i-lucide-cpu', label: '控制系统' },
  { value: 'i-lucide-gauge', label: '计量' },
  { value: 'i-lucide-flask-conical', label: '工艺' },
  { value: 'i-lucide-hard-hat', label: '安全生产' },
  { value: 'i-lucide-users', label: '人员班组' },
]

/** 导入包可能带 OpenOntology 的短名（factory），统一成 Nuxt UI 的 i-lucide-* 写法。 */
export function ontologyIcon(icon?: string | null): string {
  const value = icon?.trim()
  if (!value) return DEFAULT_ONTOLOGY_ICON
  return value.startsWith('i-') ? value : `i-lucide-${value}`
}

function timeOf(iso: string): number {
  const at = Date.parse(iso)
  return Number.isFinite(at) ? at : 0
}

/** 按更新时间倒序；接口分多页拉取时各页之间不保证整体有序，前端再排一次。 */
export function sortByUpdated(items: OntologyListItem[]): OntologyListItem[] {
  return [...items].sort((a, b) => timeOf(b.updated_at) - timeOf(a.updated_at))
}

/** 关键字匹配名称或描述（不区分大小写），领域精确匹配；保持传入顺序。 */
export function filterOntologies(items: OntologyListItem[], keyword: string, domain: string): OntologyListItem[] {
  const query = keyword.trim().toLocaleLowerCase('zh-CN')
  return items.filter((item) => {
    if (domain && item.domain !== domain) return false
    if (!query) return true
    return `${item.name}\n${item.description ?? ''}`.toLocaleLowerCase('zh-CN').includes(query)
  })
}

/** 选中文件的前置检查；通过返回 null，否则返回给用户看的原因。 */
export function checkImportFile(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith('.json')) return '请选择 JSON 格式的本体结构文件'
  if (file.size > IMPORT_MAX_BYTES) return '本体结构文件不能超过 20 MB'
  return null
}

export type ImportParseResult = { body: Record<string, unknown> } | { error: string }

/** 导入接口只接受对象根节点，数组或字面量在前端就拦下，错误更具体。 */
export function parseImportText(text: string): ImportParseResult {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { error: '文件不是有效的 JSON' }
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { error: '文件根节点必须是 JSON 对象' }
  return { body: body as Record<string, unknown> }
}

/** 422 ontology_import_validation_failed 的 details.errors：兼容字符串和 { message } 两种条目。 */
export function importErrorMessages(details: Record<string, unknown>): string[] {
  const raw = details.errors
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry: unknown) => {
      if (typeof entry === 'string') return entry
      if (typeof entry === 'object' && entry !== null && typeof (entry as { message?: unknown }).message === 'string') {
        return (entry as { message: string }).message
      }
      return ''
    })
    .filter((message) => message !== '')
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}
