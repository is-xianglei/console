import { describe, expect, it } from 'vitest'
import type { OntologyDomain } from '@/interfaces/ontology/model'
import { deleteFailureText, domainNameIssue, filterDomains, successNotice } from './helpers'

function domain(id: number, name: string, updatedAt: string, description = ''): OntologyDomain {
  return { id, name, description, ontology_count: 0, created_by: '', created_at: updatedAt, updated_at: updatedAt }
}

describe('filterDomains', () => {
  const domains = [
    domain(1, '制造', '2026-01-01T00:00:00Z', '工厂设备'),
    domain(2, '能源', '2026-03-01T00:00:00Z', '新能源场站'),
    domain(3, 'Energy', '2026-02-01T00:00:00Z'),
  ]

  it('按更新时间倒序', () => {
    expect(filterDomains(domains, '').map((item) => item.id)).toEqual([2, 3, 1])
  })

  it('只按名称匹配，不区分大小写', () => {
    expect(filterDomains(domains, ' energy ').map((item) => item.id)).toEqual([3])
    expect(filterDomains(domains, '场站')).toEqual([])
  })

  it('不改动传入的数组', () => {
    filterDomains(domains, '')
    expect(domains.map((item) => item.id)).toEqual([1, 2, 3])
  })
})

describe('domainNameIssue', () => {
  it('去掉空白后为空时报错', () => {
    expect(domainNameIssue('  ')).toBe('请输入领域名称')
    expect(domainNameIssue(' 光伏 ')).toBe('')
  })
})

describe('successNotice', () => {
  it('标题写动作，描述写领域名', () => {
    expect(successNotice('create', ' 光伏 ')).toEqual({ title: '已创建领域', description: '领域「光伏」' })
    expect(successNotice('update', '光伏').title).toBe('已更新领域')
    expect(successNotice('delete')).toEqual({ title: '已删除领域' })
  })
})

describe('deleteFailureText', () => {
  it('把消息开头的完整领域名换成「该领域」', () => {
    expect(deleteFailureText('领域「能源」仍被 2 个本体使用，请先调整这些本体的领域', '能源')).toBe('该领域仍被 2 个本体使用，请先调整这些本体的领域')
    expect(deleteFailureText('领域不存在或已删除', '能源')).toBe('领域不存在或已删除')
  })
})
