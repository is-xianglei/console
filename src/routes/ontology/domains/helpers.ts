import type { OntologyDomain } from '@/interfaces/ontology/model'

/** 与后端 OntologyDomainCreateRequest 的长度上限一致。 */
export const DOMAIN_NAME_MAX = 64
export const DOMAIN_DESCRIPTION_MAX = 500

export const DOMAIN_PAGE_SIZE = 20

function timeOf(iso: string): number {
  const at = Date.parse(iso)
  return Number.isFinite(at) ? at : 0
}

/** 按名称筛选（不区分大小写），按更新时间倒序；不改动传入的数组。 */
export function filterDomains(domains: OntologyDomain[], keyword: string): OntologyDomain[] {
  const query = keyword.trim().toLocaleLowerCase('zh-CN')
  return domains
    .filter((item) => !query || item.name.toLocaleLowerCase('zh-CN').includes(query))
    .sort((a, b) => timeOf(b.updated_at) - timeOf(a.updated_at))
}

/** 名称必填：去掉首尾空白后为空就报错，通过返回空串。 */
export function domainNameIssue(name: string): string {
  return name.trim() ? '' : '请输入领域名称'
}

/** 成功提示：标题写动作结果，描述写领域名。 */
export function successNotice(action: 'create' | 'update' | 'delete', name?: string): { title: string; description?: string } {
  const title = action === 'create' ? '已创建领域' : action === 'update' ? '已更新领域' : '已删除领域'
  const trimmed = name?.trim()
  return trimmed ? { title, description: `领域「${trimmed}」` } : { title }
}

/** 删除被拒（409 domain_in_use）的消息里带着完整领域名，提示里改称「该领域」，免得长名称把提示撑成多行。 */
export function deleteFailureText(message: string, name?: string): string {
  if (!name) return message
  const prefix = `领域「${name}」`
  return message.startsWith(prefix) ? `该领域${message.slice(prefix.length)}` : message
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}
