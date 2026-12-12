import type { OntologyDomain, OntologyListItem } from '@/interfaces/ontology/model'

/** 每页本体条数。每页第一格固定是「新建本体」卡，加上它正好排满 3 列或 4 列的整行。 */
export const ONTOLOGY_PAGE_SIZES = [11, 23, 47]

/** 与后端 OntologyCreateRequest 的长度上限一致。 */
export const ONTOLOGY_NAME_MAX = 128
export const ONTOLOGY_DESCRIPTION_MAX = 500

/** 与 OpenOntology 后端的导入上限一致，超出的文件在前端直接拦下，不必上传。 */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024

export const DEFAULT_ONTOLOGY_ICON = 'i-lucide-network'

/** 图标配色，同参考 OntologyAvatar 每个图标自带的色调；具体色值在列表页样式里按亮/暗主题给出。 */
export type OntologyIconTone =
  | 'teal' | 'blue' | 'emerald' | 'orange' | 'rose' | 'amber' | 'violet'
  | 'indigo' | 'cyan' | 'yellow' | 'red' | 'sky' | 'purple' | 'lime'

export interface OntologyIconOption {
  value: string
  label: string
  tone: OntologyIconTone
}

/** 图标候选：照参考 OntologyAvatar 的 14 个通用行业图标，顺序、名称、色调一致。label 用于悬停提示和读屏。 */
export const ONTOLOGY_ICON_OPTIONS: OntologyIconOption[] = [
  { value: 'i-lucide-network', label: '通用本体', tone: 'teal' },
  { value: 'i-lucide-boxes', label: '产品知识', tone: 'blue' },
  { value: 'i-lucide-shopping-cart', label: '采购电商', tone: 'emerald' },
  { value: 'i-lucide-factory', label: '生产制造', tone: 'orange' },
  { value: 'i-lucide-heart-pulse', label: '医疗健康', tone: 'rose' },
  { value: 'i-lucide-landmark', label: '金融财务', tone: 'amber' },
  { value: 'i-lucide-scale', label: '法律合规', tone: 'violet' },
  { value: 'i-lucide-graduation-cap', label: '教育培训', tone: 'indigo' },
  { value: 'i-lucide-cpu', label: '科技研发', tone: 'cyan' },
  { value: 'i-lucide-zap', label: '能源动力', tone: 'yellow' },
  { value: 'i-lucide-shield-check', label: '风控安全', tone: 'red' },
  { value: 'i-lucide-users', label: '组织客户', tone: 'sky' },
  { value: 'i-lucide-database', label: '数据资产', tone: 'purple' },
  { value: 'i-lucide-building-2', label: '企业架构', tone: 'lime' },
]

/**
 * 早先候选里的制造业图标：已经存进本体的仍要能显示（用默认色调），只是不再出现在候选里。
 * 编辑这类本体时，表单把它作为「当前图标」排在候选最前面。
 */
const LEGACY_ICONS = [
  'i-lucide-wrench', 'i-lucide-cog', 'i-lucide-calendar-clock', 'i-lucide-package',
  'i-lucide-warehouse', 'i-lucide-truck', 'i-lucide-gauge', 'i-lucide-flask-conical', 'i-lucide-hard-hat',
]

const KNOWN_ICONS = new Set([...ONTOLOGY_ICON_OPTIONS.map((option) => option.value), ...LEGACY_ICONS])

/** 短名（factory，参考导出包的写法）统一成 Nuxt UI 的 i-lucide-* 写法；不认识的图标回退到 network，不拼出显示空白的图标名。 */
export function ontologyIcon(icon?: string | null): string {
  const value = icon?.trim()
  if (!value) return DEFAULT_ONTOLOGY_ICON
  const name = value.startsWith('i-') ? value : `i-lucide-${value}`
  return KNOWN_ICONS.has(name) ? name : DEFAULT_ONTOLOGY_ICON
}

/** 头像色调：候选里的图标用自己的色调，旧图标和兜底图标同参考的默认项（通用本体）。 */
export function ontologyIconTone(icon?: string | null): OntologyIconTone {
  const name = ontologyIcon(icon)
  return ONTOLOGY_ICON_OPTIONS.find((option) => option.value === name)?.tone ?? 'teal'
}

function timeOf(iso: string): number {
  const at = Date.parse(iso)
  return Number.isFinite(at) ? at : 0
}

/** 同参考 applyCardOrder 的默认序：按创建时间倒序；分多页拉取时前端再排一次。 */
export function sortByCreated(items: OntologyListItem[]): OntologyListItem[] {
  return [...items].sort((a, b) => timeOf(b.created_at) - timeOf(a.created_at))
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

/** 领域下拉按名称排序，中文按拼音；不改动传入的数组。 */
export function sortDomainsByName(domains: OntologyDomain[]): OntologyDomain[] {
  return [...domains].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

/** 导入失败的提示：标题和描述照参考 OntologyListPage.handleImportFile 的四种 toast。 */
export interface ImportNotice {
  title: string
  description: string
}

/** 选中文件的前置检查；通过返回 null，否则返回给用户看的提示。 */
export function checkImportFile(file: { name: string; size: number }): ImportNotice | null {
  if (!file.name.toLowerCase().endsWith('.json')) return { title: '无法导入本体', description: '请选择 JSON 格式的本体结构文件。' }
  if (file.size > IMPORT_MAX_BYTES) return { title: '文件超过大小限制', description: '本体结构文件不能超过 20 MB。' }
  return null
}

export type ImportParseResult = { body: Record<string, unknown> } | { error: ImportNotice }

/** 导入接口只接受对象根节点，数组或字面量在前端就拦下，错误更具体。 */
export function parseImportText(text: string): ImportParseResult {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { error: { title: '文件内容无法识别', description: '文件不是有效的 JSON，请重新选择本体结构导出文件。' } }
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { error: { title: '本体导入失败', description: '文件根节点必须是 JSON 对象' } }
  }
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

/** 新建深链（同参考 /ontologies/new）：路由里是列表页的别名，进入后自动打开新建弹窗。 */
export const ONTOLOGY_CREATE_PATH = '/ontology/ontologies/new'

/** 当前地址是不是新建深链；容忍末尾斜杠。 */
export function isCreatePath(path: string): boolean {
  return path.replace(/\/+$/, '') === ONTOLOGY_CREATE_PATH
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}
